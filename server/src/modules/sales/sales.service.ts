import type { Prisma } from "../../../generated/prisma";
import { applyStockEvent } from "../../inventory";
import { nextDocNumber } from "../../lib/docNumber";
import { AppError, badRequest, notFound } from "../../lib/errors";
import { prisma, type Db } from "../../lib/prisma";
import { userPublic } from "../../lib/selects";
import type { SaleCreate, SaleItemInput, SaleUpdate } from "./sales.schema";

const customerPublic = { select: { id: true, name: true, email: true, phone: true, address: true } } as const;

/** Sale with lines and serials (list / detail / search shape). */
const saleDetail = {
  Customers: customerPublic,
  Users: userPublic,
  SalesItems: {
    include: {
      Products: { select: { id: true, name: true, specification: true, useIndividualSerials: true, productCode: true } },
      salesItemSerials: {
        include: { ProductSerials: { select: { id: true, serial: true, status: true, warranty: true, retailPrice: true } } },
      },
    },
  },
} satisfies Prisma.SalesInclude;

/** Spec §6.3: paid ≥ amount → Completed, else Pending; Cancelled only when asked for. */
export function saleStatus(totalAmount: number, totalPaid: number, requested?: string | null) {
  if (String(requested ?? "").toLowerCase() === "cancelled") return "Cancelled";
  return totalPaid >= totalAmount ? "Completed" : "Pending";
}

/** Line total = qty × unit price − discount, never below 0. */
export function lineTotal(item: SaleItemInput) {
  const gross = item.quantity * item.unitPrice;
  const d = item.discount;
  const discount =
    d == null ? 0 : typeof d === "number" ? d : d.type === "percentage" ? (gross * d.value) / 100 : d.value;
  return Math.max(0, Math.round(gross - discount));
}

function lineDiscountAmount(item: SaleItemInput) {
  return item.quantity * item.unitPrice - lineTotal(item);
}

export function listSales() {
  return prisma.sales.findMany({ include: saleDetail, orderBy: { createdAt: "desc" } });
}

export async function getSale(id: number, db: Db = prisma) {
  const sale = await db.sales.findUnique({ where: { id }, include: saleDetail });
  if (!sale) throw notFound("Sale not found");
  return sale;
}

/**
 * The one sale pipeline (spec §10.9): used by POST /sale and POST /pos/sale.
 * Totals are computed from the lines; stock moves through the inventory
 * service inside the same transaction. Serialized lines without serials get
 * the oldest Available serials (spec §5.3).
 */
export async function createSale(input: SaleCreate, userId: number) {
  return prisma.$transaction(async (tx) => {
    if (input.customer_id) {
      const customer = await tx.customers.findUnique({ where: { id: input.customer_id }, select: { id: true } });
      if (!customer) throw badRequest(`Customer with ID ${input.customer_id} not found`);
    }

    const products = await tx.products.findMany({
      where: { id: { in: input.items.map((i) => i.product_id) } },
      select: { id: true, name: true, status: true, useIndividualSerials: true },
    });
    const productById = new Map(products.map((p) => [p.id, p]));
    for (const item of input.items) {
      const product = productById.get(item.product_id);
      if (!product) throw badRequest(`Product with ID ${item.product_id} not found`);
      if (product.status !== "Active") throw badRequest(`Product ${product.name} is not active`);
    }

    const subtotal = input.items.reduce((sum, item) => sum + lineTotal(item), 0);
    const orderDiscount = input.orderDiscount ?? 0;
    if (orderDiscount > subtotal) throw badRequest("Order discount can't be more than the order total");
    const totalAmount = subtotal - orderDiscount;
    const totalPaid = input.totalPaid ?? 0;
    const totaldiscount =
      input.totaldiscount ??
      input.discount ??
      input.items.reduce((sum, item) => sum + lineDiscountAmount(item), 0) + orderDiscount;

    const sale = await tx.sales.create({
      data: {
        saleNo: await nextDocNumber("sales", tx),
        totalAmount,
        totalPaid,
        totaldiscount,
        dueDate: input.dueDate ?? null,
        status: saleStatus(totalAmount, totalPaid),
        paymentMethod: input.paymentMethod,
        note: input.note,
        customer_id: input.customer_id ?? null,
        user_id: userId,
      },
    });

    for (const item of input.items) {
      const product = productById.get(item.product_id)!;
      const line = await tx.salesItems.create({
        data: {
          sales_id: sale.id,
          product_id: product.id,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          discount: Math.round(lineDiscountAmount(item)),
        },
      });
      const stock = await applyStockEvent(tx, "sale", {
        productId: product.id,
        quantity: item.quantity,
        serials: product.useIndividualSerials && item.serials?.length ? item.serials : undefined,
      });
      for (const serial of stock.serials) {
        await tx.salesItemSerials.create({
          data: { salesItem_id: line.id, serial_id: serial.id, soldPrice: item.unitPrice, soldAt: new Date() },
        });
      }
    }

    return getSale(sale.id, tx);
  });
}

/**
 * Spec §6.3 update (Cash In / payment): header fields only; never changes
 * lines or stock. Status is recomputed from paid vs amount.
 */
export async function updateSale(id: number, input: SaleUpdate) {
  const existing = await prisma.sales.findUnique({ where: { id } });
  if (!existing) throw notFound("Sale not found");

  if (input.customer_id) {
    const customer = await prisma.customers.findUnique({ where: { id: input.customer_id }, select: { id: true } });
    if (!customer) throw badRequest(`Customer with ID ${input.customer_id} not found`);
  }
  if (input.user_id) {
    const user = await prisma.users.findUnique({ where: { id: input.user_id }, select: { id: true } });
    if (!user) throw badRequest(`User with ID ${input.user_id} not found`);
  }

  const totalAmount = input.totalAmount ?? Number(existing.totalAmount);
  const totalPaid = input.totalPaid ?? Number(existing.totalPaid);

  let note = input.note !== undefined ? input.note : existing.note;
  if (input.paymentAppend) {
    note = existing.note ? `${existing.note}\n${input.paymentAppend}` : input.paymentAppend;
  }

  return prisma.sales.update({
    where: { id },
    data: {
      ...(input.totalPaid !== undefined ? { totalPaid } : {}),
      ...(input.totalAmount !== undefined ? { totalAmount } : {}),
      ...(input.totaldiscount !== undefined ? { totaldiscount: input.totaldiscount } : {}),
      ...(input.dueDate ? { dueDate: input.dueDate } : {}),
      ...(input.customer_id ? { customer_id: input.customer_id } : {}),
      ...(input.user_id ? { user_id: input.user_id } : {}),
      ...(input.paymentMethod !== undefined ? { paymentMethod: input.paymentMethod } : {}),
      note,
      // A cancelled sale stays cancelled unless a status is sent explicitly.
      status: input.status === undefined && existing.status === "Cancelled" ? "Cancelled" : saleStatus(totalAmount, totalPaid, input.status),
    },
    include: saleDetail,
  });
}

/**
 * Spec §6.3 delete: hard delete and restore stock. Refused while returns or
 * exchanges reference the sale (their stock moves would no longer add up).
 */
export async function deleteSale(id: number) {
  await prisma.$transaction(async (tx) => {
    const sale = await tx.sales.findUnique({
      where: { id },
      include: {
        SalesItems: { include: { salesItemSerials: { include: { ProductSerials: { select: { serial: true } } } } } },
        _count: { select: { SalesReturn: true, Exchanges: true } },
      },
    });
    if (!sale) throw notFound("Sale not found");
    if (sale._count.SalesReturn > 0 || sale._count.Exchanges > 0) {
      throw new AppError(
        409,
        "This sale has returns or exchanges. Delete those first, then delete the sale.",
        "HAS_DEPENDENTS",
      );
    }

    for (const line of sale.SalesItems) {
      const serials = line.salesItemSerials.map((s) => s.ProductSerials.serial);
      await applyStockEvent(tx, "saleDelete", {
        productId: line.product_id,
        quantity: serials.length || line.quantity,
        serials: serials.length ? serials : undefined,
      });
      await tx.salesItemSerials.deleteMany({ where: { salesItem_id: line.id } });
    }
    await tx.salesItems.deleteMany({ where: { sales_id: id } });
    await tx.sales.delete({ where: { id } });
  });
}

/** Spec §6.3 due list: Pending and something left to pay. */
export async function dueSales() {
  const sales = await prisma.sales.findMany({
    where: { status: { in: ["Pending", "pending"] } },
    include: { Customers: true, Users: userPublic, SalesItems: { include: { Products: true } } },
    orderBy: { id: "desc" },
  });
  return sales
    .map((s) => ({ ...s, dueAmount: Number(s.totalAmount) - Number(s.totalPaid) }))
    .filter((s) => s.dueAmount > 0);
}

export async function salesStats() {
  const [totalSales, sums, pendingSales, completedSales] = await Promise.all([
    prisma.sales.count(),
    prisma.sales.aggregate({ _sum: { totalAmount: true, totalPaid: true, totaldiscount: true } }),
    prisma.sales.count({ where: { totalPaid: { lt: prisma.sales.fields.totalAmount } } }),
    prisma.sales.count({ where: { totalPaid: { gte: prisma.sales.fields.totalAmount } } }),
  ]);
  const totalRevenue = Number(sums._sum.totalAmount) || 0;
  const totalPaid = Number(sums._sum.totalPaid) || 0;
  const totalDiscount = Number(sums._sum.totaldiscount) || 0;
  return {
    totalSales,
    totalRevenue,
    totalPaid,
    totalDiscount,
    pendingSales,
    completedSales,
    totalDue: totalRevenue - totalPaid,
    netRevenue: totalRevenue - totalDiscount,
  };
}

export function salesByDateRange(startDate: Date, endDate: Date) {
  return prisma.sales.findMany({
    where: { createdAt: { gte: startDate, lte: endDate } },
    include: {
      Customers: { select: { name: true, phone: true } },
      Users: { select: { name: true } },
      SalesItems: {
        include: {
          Products: { select: { name: true } },
          salesItemSerials: { include: { ProductSerials: { select: { serial: true, retailPrice: true } } } },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });
}

/** Invoice, customer name / phone, product name or serial; 20 results max. */
export function searchSales(query: string) {
  const contains = { contains: query, mode: "insensitive" as const };
  return prisma.sales.findMany({
    where: {
      OR: [
        { saleNo: contains },
        { Customers: { name: contains } },
        { Customers: { phone: { contains: query } } },
        { SalesItems: { some: { Products: { name: contains } } } },
        { SalesItems: { some: { salesItemSerials: { some: { ProductSerials: { serial: contains } } } } } },
      ],
    },
    include: saleDetail,
    orderBy: { id: "desc" },
    take: 20,
  });
}

/**
 * POS dashboard numbers (GET /pos/stats): today's sales and today's top 10
 * products. The old handler always answered 500 (its SQL named columns that
 * don't exist) and its "today" filter was commented out; the shape is kept.
 */
export async function posStats(now = new Date()) {
  const startOfDay = new Date(now);
  startOfDay.setHours(0, 0, 0, 0);
  const today = { createdAt: { gte: startOfDay } };

  const [totals, lines] = await Promise.all([
    prisma.sales.aggregate({ where: today, _sum: { totalAmount: true, totalPaid: true }, _count: true }),
    prisma.salesItems.findMany({
      where: { Sales: today },
      select: { product_id: true, quantity: true, unitPrice: true, Products: { select: { name: true, retailPrice: true } } },
    }),
  ]);

  const byProduct = new Map<number, { id: number; name: string; retailPrice: number | null; total_sold: number; total_revenue: number }>();
  for (const line of lines) {
    const row = byProduct.get(line.product_id) ?? {
      id: line.product_id,
      name: line.Products?.name ?? "",
      retailPrice: line.Products?.retailPrice ?? null,
      total_sold: 0,
      total_revenue: 0,
    };
    row.total_sold += line.quantity;
    row.total_revenue += line.quantity * line.unitPrice;
    byProduct.set(line.product_id, row);
  }

  return {
    today: {
      totalSales: totals._count || 0,
      totalAmount: totals._sum.totalAmount || 0,
      totalPaid: totals._sum.totalPaid || 0,
    },
    topProducts: [...byProduct.values()].sort((a, b) => b.total_sold - a.total_sold).slice(0, 10),
  };
}
