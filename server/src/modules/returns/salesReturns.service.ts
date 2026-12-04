import type { Prisma } from "../../../generated/prisma";
import { applyStockEvent } from "../../inventory";
import { nextDocNumber } from "../../lib/docNumber";
import { badRequest, notFound } from "../../lib/errors";
import { prisma, type Db } from "../../lib/prisma";
import type { SalesReturnCreate, SalesReturnUpdate } from "./returns.schema";
import { adjustSaleTotals, assertStillWithCustomer, loadSaleBalance } from "./saleBalance";

const returnDetail = {
  SalesReturnItems: { include: { Products: true, salesReturnItemSerials: { include: { ProductSerials: true } } } },
  Customers: true,
  Sales: { select: { id: true, saleNo: true } },
} satisfies Prisma.SalesReturnInclude;

type ReturnRow = Prisma.SalesReturnGetPayload<{ include: typeof returnDetail }>;

/**
 * API shape (field names unchanged). return_number / original_invoice are the
 * stored document numbers and date / created_at are the real dates; they used
 * to be made up from row ids and today's date.
 */
export function toSalesReturnDto(r: ReturnRow) {
  return {
    id: r.id,
    // The current list page reads these raw names; kept alongside until the UI rebuild.
    returnNo: r.returnNo,
    Customers: r.Customers ? { id: r.Customers.id, name: r.Customers.name, phone: r.Customers.phone } : null,
    return_number: r.returnNo,
    original_invoice: r.Sales?.saleNo ?? "",
    sales_id: r.sales_id,
    customer_id: r.customer_id,
    customer_name: r.Customers?.name || "N/A",
    customer_phone: r.Customers?.phone || "",
    customer_address: r.Customers?.address || "",
    date: r.createdAt.toISOString().split("T")[0],
    total_amount: Number(r.total_payback),
    /** How much this return changed the sale (null for returns made before this was recorded). */
    sale_amount_change: r.saleAmountAdjustment,
    sale_paid_change: r.salePaidAdjustment,
    reason: r.note,
    status: "completed",
    refund_method: "Cash",
    items: r.SalesReturnItems.map((item) => ({
      id: item.id,
      product_id: item.product_id,
      product_name: item.Products?.name || "Unknown Product",
      quantity: item.quantity,
      price: Number(item.unitPrice),
      return_reason: "Defective",
      serials: item.salesReturnItemSerials.map((s) => s.ProductSerials?.serial).filter(Boolean),
    })),
    created_at: r.createdAt.toISOString(),
    updated_at: r.updatedAt.toISOString(),
  };
}

async function loadReturn(db: Db, id: number) {
  const r = await db.salesReturn.findUnique({ where: { id }, include: returnDetail });
  if (!r) throw notFound("Sales return not found");
  return r;
}

export async function listSalesReturns() {
  const rows = await prisma.salesReturn.findMany({ include: returnDetail, orderBy: { id: "desc" } });
  return rows.map(toSalesReturnDto);
}

export async function getSalesReturn(id: number) {
  return toSalesReturnDto(await loadReturn(prisma, id));
}

/**
 * Spec §6.6: goods come back into stock (serials → Available) and the
 * original sale's total and paid amounts go down; its status is recomputed.
 */
export async function createSalesReturn(input: SalesReturnCreate, userId: number) {
  return prisma.$transaction(async (tx) => {
    const balance = await loadSaleBalance(tx, input.sales_id);
    const { sale } = balance;
    if (sale.customer_id && input.customer_id && input.customer_id !== sale.customer_id) {
      throw badRequest("The customer doesn't match the sale");
    }

    const created = await tx.salesReturn.create({
      data: {
        returnNo: await nextDocNumber("sales_return", tx),
        sales_id: sale.id,
        customer_id: sale.customer_id ?? input.customer_id ?? null,
        user_id: userId,
        total_payback: input.total_payback,
        note: input.note || "No reason provided",
      },
    });

    let returnValue = 0;
    for (const item of input.items) {
      const serials = balance.take(item.product_id, item.quantity, item.serials);
      await assertStillWithCustomer(tx, sale.id, sale.saleNo, serials);
      const unitPrice = item.unitPrice ?? item.price ?? balance.products.get(item.product_id)!.unitPrice;
      returnValue += unitPrice * item.quantity;

      const line = await tx.salesReturnItems.create({
        data: { salesReturn_id: created.id, product_id: item.product_id, quantity: item.quantity, unitPrice },
      });
      const stock = await applyStockEvent(tx, "salesReturn", { productId: item.product_id, quantity: item.quantity, serials });
      for (const serial of stock.serials) {
        await tx.salesReturnItemSerials.create({
          data: { salesReturnItem_id: line.id, serial_id: serial.id, returnedPrice: unitPrice, returnedAt: new Date() },
        });
      }
    }

    const change = await adjustSaleTotals(tx, sale, -returnValue, -input.total_payback);
    await tx.salesReturn.update({
      where: { id: created.id },
      data: { saleAmountAdjustment: change.amount, salePaidAdjustment: change.paid },
    });
    return toSalesReturnDto(await loadReturn(tx, created.id));
  });
}

/** Note and payback only; no stock or sale change (spec §6.6). */
export async function updateSalesReturn(id: number, input: SalesReturnUpdate) {
  await prisma.$transaction(async (tx) => {
    const r = await tx.salesReturn.findUnique({ where: { id } });
    if (!r) throw notFound("Sales return not found");

    let salePaidAdjustment = r.salePaidAdjustment;
    // A changed payback moves the sale's paid amount by the same difference.
    if (input.total_payback !== undefined && input.total_payback !== r.total_payback && r.salePaidAdjustment !== null) {
      const sale = await tx.sales.findUnique({ where: { id: r.sales_id } });
      if (sale) {
        const change = await adjustSaleTotals(tx, sale, 0, -(input.total_payback - r.total_payback));
        salePaidAdjustment = r.salePaidAdjustment + change.paid;
      }
    }
    await tx.salesReturn.update({
      where: { id },
      data: {
        ...(input.note !== undefined && input.note !== null ? { note: input.note || "No reason provided" } : {}),
        ...(input.total_payback !== undefined ? { total_payback: input.total_payback } : {}),
        salePaidAdjustment,
      },
    });
  });
  return toSalesReturnDto(await loadReturn(prisma, id));
}

/**
 * Spec §10.6: deleting a return takes the goods back out of stock and undoes
 * its change to the sale. Returns made before this was recorded (adjustment
 * null) keep the old behaviour: only the records are removed.
 */
export async function deleteSalesReturn(id: number) {
  await prisma.$transaction(async (tx) => {
    const r = await tx.salesReturn.findUnique({
      where: { id },
      include: { SalesReturnItems: { include: { salesReturnItemSerials: { include: { ProductSerials: true } } } } },
    });
    if (!r) throw notFound("Sales return not found");
    const tracked = r.saleAmountAdjustment !== null;

    for (const item of r.SalesReturnItems) {
      const serials = item.salesReturnItemSerials.map((s) => s.ProductSerials.serial);
      await tx.salesReturnItemSerials.deleteMany({ where: { salesReturnItem_id: item.id } });
      if (tracked) {
        await applyStockEvent(tx, "salesReturnDelete", {
          productId: item.product_id,
          quantity: serials.length || item.quantity,
          serials: serials.length ? serials : undefined,
        });
      }
    }
    await tx.salesReturnItems.deleteMany({ where: { salesReturn_id: id } });

    if (tracked) {
      const sale = await tx.sales.findUnique({ where: { id: r.sales_id } });
      if (sale) await adjustSaleTotals(tx, sale, -(r.saleAmountAdjustment ?? 0), -(r.salePaidAdjustment ?? 0));
    }
    await tx.salesReturn.delete({ where: { id } });
  });
}
