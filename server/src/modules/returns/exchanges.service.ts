import type { Prisma } from "../../../generated/prisma";
import { applyStockEvent } from "../../inventory";
import { nextDocNumber } from "../../lib/docNumber";
import { AppError, badRequest, notFound } from "../../lib/errors";
import { prisma, type Db } from "../../lib/prisma";
import type { ExchangeCreate, ExchangeItemInput, ExchangeUpdate } from "./returns.schema";
import { adjustSaleTotals, assertStillWithCustomer, loadSaleBalance } from "./saleBalance";

const exchangeDetail = {
  ExchangeItems: {
    include: {
      oldProduct: true,
      newProduct: true,
      exchangeItemSerials: { include: { OldProductSerials: true, NewProductSerials: true } },
    },
  },
  Customers: true,
  Sales: { select: { id: true, saleNo: true } },
} satisfies Prisma.ExchangesInclude;

type ExchangeRow = Prisma.ExchangesGetPayload<{ include: typeof exchangeDetail }>;

/**
 * API shape (field names unchanged). exchange_number / original_invoice are
 * the stored numbers and date is the exchange date; they used to be made up
 * from row ids and the original sale's due date.
 */
export function toExchangeDto(e: ExchangeRow) {
  const totalPaid = Number(e.totalPaid);
  const totalPayback = Number(e.totalPayback);
  return {
    id: e.id,
    exchange_number: e.exchangeNo,
    original_invoice: e.Sales?.saleNo ?? "",
    sales_id: e.sales_id,
    customer_id: e.customer_id,
    customer_name: e.Customers?.name || "N/A",
    customer_phone: e.Customers?.phone || "",
    customer_address: e.Customers?.address || "",
    date: e.createdAt.toISOString().split("T")[0],
    total_paid: totalPaid,
    total_payback: totalPayback,
    net_amount: totalPaid - totalPayback,
    /** How much this exchange changed the sale (null for exchanges made before this was recorded). */
    sale_amount_change: e.saleAmountAdjustment,
    sale_paid_change: e.salePaidAdjustment,
    reason: e.note,
    status: "completed",
    items: e.ExchangeItems.map((item) => ({
      id: item.id,
      old_product_id: item.oldProduct_id,
      old_product_name: item.oldProduct?.name || "Unknown Product",
      new_product_id: item.newProduct_id,
      new_product_name: item.newProduct?.name || "Unknown Product",
      quantity: item.quantity,
      unit_price: Number(item.unitPrice),
      note: item.note,
      old_serials: item.exchangeItemSerials.map((s) => s.OldProductSerials?.serial).filter(Boolean),
      new_serials: item.exchangeItemSerials.map((s) => s.NewProductSerials?.serial).filter(Boolean),
    })),
    created_at: e.createdAt.toISOString(),
    updated_at: e.updatedAt.toISOString(),
  };
}

async function loadExchange(db: Db, id: number) {
  const e = await db.exchanges.findUnique({ where: { id }, include: exchangeDetail });
  if (!e) throw notFound("Exchange not found");
  return e;
}

export async function listExchanges() {
  const rows = await prisma.exchanges.findMany({ include: exchangeDetail, orderBy: { id: "desc" } });
  return rows.map(toExchangeDto);
}

export async function getExchange(id: number) {
  return toExchangeDto(await loadExchange(prisma, id));
}

/** Older clients send serial ids; turn them into serial numbers. */
async function serialCodes(db: Db, codes: string[], ids: number[]) {
  if (codes.length || !ids.length) return codes;
  const rows = await db.productSerials.findMany({ where: { id: { in: ids } }, select: { id: true, serial: true } });
  if (rows.length !== ids.length) throw badRequest("Some selected serials no longer exist");
  return rows.map((r) => r.serial);
}

/**
 * Spec §6.8: the old goods come back (serials → Exchanged), the new goods go
 * out (serials → Sold). The original sale's total drops by the old goods'
 * value and its paid amount by the payback (clamped), status recomputed.
 */
export async function createExchange(input: ExchangeCreate, userId: number) {
  return prisma.$transaction(async (tx) => {
    const balance = await loadSaleBalance(tx, input.sales_id);
    const { sale } = balance;
    if (sale.customer_id && input.customer_id && input.customer_id !== sale.customer_id) {
      throw badRequest("The customer doesn't match the sale");
    }

    const created = await tx.exchanges.create({
      data: {
        exchangeNo: await nextDocNumber("exchanges", tx),
        sales_id: sale.id,
        customer_id: sale.customer_id ?? input.customer_id ?? null,
        user_id: userId,
        totalPaid: input.totalPaid,
        totalPayback: input.totalPayback,
        note: input.note || "No reason provided",
      },
    });

    let oldValue = 0;
    for (const item of input.items as ExchangeItemInput[]) {
      const newProduct = await tx.products.findUnique({ where: { id: item.new_product_id }, select: { id: true, name: true, status: true } });
      if (!newProduct) throw badRequest(`Product ${item.new_product_id} not found`);
      if (newProduct.status !== "Active") throw badRequest(`Product ${newProduct.name} is not active`);

      const oldGiven = await serialCodes(tx, item.old_serials, item.old_serial_ids);
      const newGiven = await serialCodes(tx, item.new_serials, item.new_serial_ids);
      const oldSerials = balance.take(item.old_product_id, item.quantity, oldGiven);
      await assertStillWithCustomer(tx, sale.id, sale.saleNo, oldSerials);
      oldValue += balance.products.get(item.old_product_id)!.unitPrice * item.quantity;

      const line = await tx.exchangesItems.create({
        data: {
          exchangeId: created.id,
          oldProduct_id: item.old_product_id,
          newProduct_id: newProduct.id,
          quantity: item.quantity,
          unitPrice: item.unit_price,
          note: item.note,
        },
      });

      const back = await applyStockEvent(tx, "exchangeIn", { productId: item.old_product_id, quantity: item.quantity, serials: oldSerials });
      const out = await applyStockEvent(tx, "exchangeOut", {
        productId: newProduct.id,
        quantity: item.quantity,
        serials: newGiven.length ? newGiven : undefined,
      });

      // Serial pairs are linked when both sides are serialized (the link needs both).
      if (back.serials.length && out.serials.length) {
        for (let i = 0; i < back.serials.length; i++) {
          await tx.exchangeItemSerials.create({
            data: {
              exchangeItem_id: line.id,
              serial_id_old: back.serials[i].id,
              serial_id_new: out.serials[i].id,
              exchangePrice: item.unit_price,
            },
          });
        }
      }
    }

    const change = await adjustSaleTotals(tx, sale, -oldValue, -input.totalPayback, true);
    await tx.exchanges.update({
      where: { id: created.id },
      data: { saleAmountAdjustment: change.amount, salePaidAdjustment: change.paid },
    });
    return toExchangeDto(await loadExchange(tx, created.id));
  });
}

/** Note and money fields only; no stock change. 0 is a valid amount. */
export async function updateExchange(id: number, input: ExchangeUpdate) {
  await prisma.$transaction(async (tx) => {
    const e = await tx.exchanges.findUnique({ where: { id } });
    if (!e) throw notFound("Exchange not found");

    let salePaidAdjustment = e.salePaidAdjustment;
    // Payback comes off the sale's paid amount (spec §6.8), so a change moves it too.
    // (Money paid for the new goods stays on the exchange, as at creation.)
    if (input.totalPayback !== undefined && input.totalPayback !== e.totalPayback && e.salePaidAdjustment !== null) {
      const sale = await tx.sales.findUnique({ where: { id: e.sales_id } });
      if (sale) {
        const change = await adjustSaleTotals(tx, sale, 0, -(input.totalPayback - e.totalPayback), true);
        salePaidAdjustment = e.salePaidAdjustment + change.paid;
      }
    }
    await tx.exchanges.update({
      where: { id },
      data: {
        ...(input.note !== undefined && input.note !== null ? { note: input.note || "No reason provided" } : {}),
        ...(input.totalPaid !== undefined ? { totalPaid: input.totalPaid } : {}),
        ...(input.totalPayback !== undefined ? { totalPayback: input.totalPayback } : {}),
        salePaidAdjustment,
      },
    });
  });
  return toExchangeDto(await loadExchange(prisma, id));
}

/**
 * Spec §10.6: delete puts stock back (old goods back to Sold with the
 * customer, new goods back to Available) and undoes the sale change.
 * Exchanges made before this was recorded keep the old behaviour (records only).
 */
export async function deleteExchange(id: number) {
  await prisma.$transaction(async (tx) => {
    const e = await tx.exchanges.findUnique({
      where: { id },
      include: {
        ExchangeItems: {
          include: {
            oldProduct: { select: { useIndividualSerials: true } },
            newProduct: { select: { useIndividualSerials: true } },
            exchangeItemSerials: { include: { OldProductSerials: true, NewProductSerials: true } },
          },
        },
      },
    });
    if (!e) throw notFound("Exchange not found");
    const tracked = e.saleAmountAdjustment !== null;

    for (const item of e.ExchangeItems) {
      const oldSerials = item.exchangeItemSerials.map((s) => s.OldProductSerials.serial);
      const newSerials = item.exchangeItemSerials.map((s) => s.NewProductSerials.serial);
      const serialized = Boolean(item.oldProduct?.useIndividualSerials || item.newProduct?.useIndividualSerials);
      if (tracked && serialized && oldSerials.length === 0) {
        throw new AppError(
          409,
          "This exchange swapped a serialized item for a non-serialized one, so it can't be undone automatically. Adjust the stock by hand instead.",
          "NOT_REVERSIBLE",
        );
      }
      await tx.exchangeItemSerials.deleteMany({ where: { exchangeItem_id: item.id } });
      if (tracked) {
        await applyStockEvent(tx, "exchangeInDelete", {
          productId: item.oldProduct_id,
          quantity: item.quantity,
          serials: oldSerials.length ? oldSerials : undefined,
        });
        await applyStockEvent(tx, "exchangeOutDelete", {
          productId: item.newProduct_id,
          quantity: item.quantity,
          serials: newSerials.length ? newSerials : undefined,
        });
      }
    }
    await tx.exchangesItems.deleteMany({ where: { exchangeId: id } });

    if (tracked) {
      const sale = await tx.sales.findUnique({ where: { id: e.sales_id } });
      if (sale) await adjustSaleTotals(tx, sale, -(e.saleAmountAdjustment ?? 0), -(e.salePaidAdjustment ?? 0));
    }
    await tx.exchanges.delete({ where: { id } });
  });
}
