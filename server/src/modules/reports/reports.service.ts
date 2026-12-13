import { prisma } from "../../lib/prisma";
import { isCompleted } from "../services/services.schema";
import { loadCostBook } from "./costs";
import { dhakaDay, seriesByDay, type Period } from "./period";

/** Shop reports (one per business area). Amounts are whole taka; dates are Asia/Dhaka. */

const r = Math.round;
const due = (total: number, paid: number) => Math.max(0, Number(total) - Number(paid));

function topN<K>(map: Map<K, { name: string; count: number; amount: number }>, n = 15) {
  return [...map.entries()]
    .map(([key, v]) => ({ key, ...v, amount: r(v.amount) }))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, n);
}

function bump<K>(map: Map<K, { name: string; count: number; amount: number }>, key: K, name: string, count: number, amount: number) {
  const v = map.get(key) ?? { name, count: 0, amount: 0 };
  v.count += count;
  v.amount += amount;
  map.set(key, v);
}

// ---------------------------------------------------------------- sales

export async function salesReport(p: Period, f: { customerId?: number; userId?: number; status?: string; paymentMethod?: string }) {
  const sales = await prisma.sales.findMany({
    where: {
      createdAt: p.range,
      ...(f.customerId ? { customer_id: f.customerId } : {}),
      ...(f.userId ? { user_id: f.userId } : {}),
      ...(f.status ? { status: f.status } : {}),
      ...(f.paymentMethod ? { paymentMethod: f.paymentMethod } : {}),
    },
    include: {
      Customers: { select: { id: true, name: true } },
      Users: { select: { id: true, name: true } },
      SalesItems: { select: { product_id: true, quantity: true, unitPrice: true, discount: true, Products: { select: { name: true, productCode: true } } } },
    },
    orderBy: { createdAt: "asc" },
  });

  const live = sales.filter((s) => s.status !== "Cancelled");
  const byProduct = new Map<number, { name: string; count: number; amount: number }>();
  const byCustomer = new Map<number, { name: string; count: number; amount: number }>();
  const byMethod = new Map<string, { name: string; count: number; amount: number }>();
  const bySeller = new Map<number, { name: string; count: number; amount: number }>();
  for (const s of live) {
    for (const l of s.SalesItems) {
      bump(byProduct, l.product_id, l.Products?.name ?? `Product ${l.product_id}`, l.quantity, l.quantity * l.unitPrice - (l.discount ?? 0));
    }
    bump(byCustomer, s.customer_id ?? 0, s.Customers?.name ?? "Walk-in", 1, Number(s.totalAmount));
    bump(byMethod, s.paymentMethod ?? "unknown", s.paymentMethod ?? "Not recorded", 1, Number(s.totalPaid));
    bump(bySeller, s.user_id, s.Users?.name ?? `User ${s.user_id}`, 1, Number(s.totalAmount));
  }

  const totals = {
    invoices: live.length,
    cancelled: sales.length - live.length,
    units: live.reduce((n, s) => n + s.SalesItems.reduce((m, l) => m + l.quantity, 0), 0),
    gross: r(live.reduce((n, s) => n + s.SalesItems.reduce((m, l) => m + l.quantity * l.unitPrice, 0), 0)),
    discounts: r(live.reduce((n, s) => n + Number(s.totaldiscount ?? 0), 0)),
    net: r(live.reduce((n, s) => n + Number(s.totalAmount), 0)),
    collected: r(live.reduce((n, s) => n + Number(s.totalPaid), 0)),
    due: r(live.reduce((n, s) => n + due(s.totalAmount, s.totalPaid), 0)),
  };

  return {
    period: { from: p.from, to: p.to },
    totals: { ...totals, averageInvoice: totals.invoices ? r(totals.net / totals.invoices) : 0 },
    byDay: seriesByDay(p, live, (s) => s.createdAt, (s) => Number(s.totalAmount)),
    byProduct: [...byProduct.entries()]
      .map(([id, v]) => ({ productId: id, name: v.name, units: v.count, revenue: r(v.amount) }))
      .sort((a, b) => b.revenue - a.revenue),
    byCustomer: topN(byCustomer, 20).map(({ key, name, count, amount }) => ({ customerId: key || null, name, invoices: count, amount })),
    byPaymentMethod: topN(byMethod).map(({ key, name, count, amount }) => ({ method: key, name, invoices: count, collected: amount })),
    bySeller: topN(bySeller).map(({ key, name, count, amount }) => ({ userId: key, name, invoices: count, amount })),
    rows: sales.map((s) => ({
      id: s.id,
      saleNo: s.saleNo,
      date: s.createdAt,
      customer: s.Customers?.name ?? "Walk-in",
      seller: s.Users?.name ?? "",
      units: s.SalesItems.reduce((n, l) => n + l.quantity, 0),
      total: Number(s.totalAmount),
      paid: Number(s.totalPaid),
      due: s.status === "Cancelled" ? 0 : due(s.totalAmount, s.totalPaid),
      paymentMethod: s.paymentMethod,
      status: s.status,
    })),
  };
}

// ------------------------------------------------------------ purchases

export async function purchasesReport(p: Period, f: { supplierId?: number }) {
  const purchases = await prisma.purchases.findMany({
    where: { createdAt: p.range, ...(f.supplierId ? { supplier_id: f.supplierId } : {}) },
    include: {
      Suppliers: { select: { id: true, name: true } },
      PurchasesItems: { select: { product_id: true, quantity: true, unitPrice: true, Products: { select: { name: true } } } },
      PurchasesReturn: { select: { totalPaid: true } },
    },
    orderBy: { createdAt: "asc" },
  });
  const bySupplier = new Map<number, { name: string; count: number; amount: number }>();
  const byProduct = new Map<number, { name: string; count: number; amount: number }>();
  for (const pu of purchases) {
    bump(bySupplier, pu.supplier_id, pu.Suppliers?.name ?? "", 1, Number(pu.totalAmount));
    for (const l of pu.PurchasesItems) bump(byProduct, l.product_id, l.Products?.name ?? "", l.quantity, l.quantity * l.unitPrice);
  }
  return {
    period: { from: p.from, to: p.to },
    totals: {
      purchases: purchases.length,
      units: purchases.reduce((n, pu) => n + pu.PurchasesItems.reduce((m, l) => m + l.quantity, 0), 0),
      amount: r(purchases.reduce((n, pu) => n + Number(pu.totalAmount), 0)),
      paid: r(purchases.reduce((n, pu) => n + Number(pu.totalPaid), 0)),
      owed: r(purchases.reduce((n, pu) => n + due(pu.totalAmount, pu.totalPaid), 0)),
      refundedByReturns: r(purchases.reduce((n, pu) => n + pu.PurchasesReturn.reduce((m, x) => m + Number(x.totalPaid), 0), 0)),
    },
    byDay: seriesByDay(p, purchases, (x) => x.createdAt, (x) => Number(x.totalAmount)),
    bySupplier: topN(bySupplier, 20).map(({ key, name, count, amount }) => ({ supplierId: key, name, purchases: count, amount })),
    byProduct: [...byProduct.entries()]
      .map(([id, v]) => ({ productId: id, name: v.name, units: v.count, amount: r(v.amount) }))
      .sort((a, b) => b.amount - a.amount),
    rows: purchases.map((pu) => ({
      id: pu.id,
      purchaseNo: pu.purchaseNo,
      date: pu.createdAt,
      supplier: pu.Suppliers?.name ?? "",
      units: pu.PurchasesItems.reduce((n, l) => n + l.quantity, 0),
      total: Number(pu.totalAmount),
      paid: Number(pu.totalPaid),
      owed: due(pu.totalAmount, pu.totalPaid),
      dueDate: pu.dueDate,
    })),
  };
}

// ---------------------------------------------------------------- stock

/** Stock on hand now, valued at cost and at retail (spec §5.1 stock truth). */
export async function stockReport(f: { categoryId?: number; lowStock: number; includeInactive: boolean }) {
  const products = await prisma.products.findMany({
    where: { ...(f.categoryId ? { category_id: f.categoryId } : {}), ...(f.includeInactive ? {} : { status: "Active" }) },
    include: {
      Categories: { select: { id: true, name: true } },
      productSerials: { select: { status: true, purchasePrice: true, retailPrice: true } },
    },
    orderBy: { name: "asc" },
  });
  const book = await loadCostBook(prisma);
  const serialStatus: Record<string, number> = {};
  const byCategory = new Map<number, { name: string; count: number; amount: number; retail: number }>();

  const rows = products.map((pr) => {
    let costValue = 0;
    let retailValue = 0;
    let costKnown = true;
    if (pr.useIndividualSerials) {
      for (const s of pr.productSerials) {
        serialStatus[s.status] = (serialStatus[s.status] ?? 0) + 1;
        if (s.status === "Available") {
          costValue += s.purchasePrice;
          retailValue += s.retailPrice;
        }
      }
    } else {
      const unit = book.bulkUnitCost(pr.id);
      costKnown = unit !== null;
      costValue = (unit ?? 0) * pr.quantity;
      retailValue = (pr.retailPrice ?? 0) * pr.quantity;
    }
    const cat = byCategory.get(pr.category_id) ?? { name: pr.Categories?.name ?? "—", count: 0, amount: 0, retail: 0 };
    cat.count += pr.quantity;
    cat.amount += costValue;
    cat.retail += retailValue;
    byCategory.set(pr.category_id, cat);
    return {
      id: pr.id,
      productCode: pr.productCode,
      name: pr.name,
      category: pr.Categories?.name ?? "—",
      type: pr.useIndividualSerials ? "Serialized" : "Bulk",
      status: pr.status,
      quantity: pr.quantity,
      costValue: r(costValue),
      retailValue: r(retailValue),
      costKnown,
      low: pr.status === "Active" && pr.quantity <= f.lowStock,
    };
  });

  return {
    asOf: new Date(),
    lowStockThreshold: f.lowStock,
    totals: {
      products: rows.length,
      units: rows.reduce((n, x) => n + x.quantity, 0),
      costValue: r(rows.reduce((n, x) => n + x.costValue, 0)),
      retailValue: r(rows.reduce((n, x) => n + x.retailValue, 0)),
      lowStock: rows.filter((x) => x.low).length,
      outOfStock: rows.filter((x) => x.status === "Active" && x.quantity === 0).length,
      unknownCost: rows.filter((x) => !x.costKnown && x.quantity > 0).length,
    },
    serialStatus,
    byCategory: [...byCategory.values()]
      .map((c) => ({ category: c.name, units: c.count, costValue: r(c.amount), retailValue: r(c.retail) }))
      .sort((a, b) => b.costValue - a.costValue),
    rows,
  };
}

// ----------------------------------------------------------------- dues

const BUCKETS = ["Not yet due", "1–30 days", "31–60 days", "61–90 days", "Over 90 days"] as const;

function bucketFor(dueDate: Date | null, today: string) {
  if (!dueDate) return { bucket: BUCKETS[0], daysOverdue: 0 };
  const days = Math.floor((Date.parse(`${today}T00:00:00+06:00`) - Date.parse(`${dhakaDay(dueDate)}T00:00:00+06:00`)) / 86_400_000);
  if (days <= 0) return { bucket: BUCKETS[0], daysOverdue: 0 };
  return { bucket: days <= 30 ? BUCKETS[1] : days <= 60 ? BUCKETS[2] : days <= 90 ? BUCKETS[3] : BUCKETS[4], daysOverdue: days };
}

/** What customers owe and what's owed to suppliers, right now, aged by due date. */
export async function duesReport() {
  const today = dhakaDay(new Date());
  const [sales, purchases] = await Promise.all([
    prisma.sales.findMany({
      where: { status: { not: "Cancelled" } },
      select: { id: true, saleNo: true, createdAt: true, dueDate: true, totalAmount: true, totalPaid: true, Customers: { select: { id: true, name: true, phone: true } } },
    }),
    prisma.purchases.findMany({
      select: { id: true, purchaseNo: true, createdAt: true, dueDate: true, totalAmount: true, totalPaid: true, Suppliers: { select: { id: true, name: true, phone: true } } },
    }),
  ]);

  const side = <T extends { totalAmount: number; totalPaid: number; dueDate: Date | null }>(rows: T[], party: (row: T) => { id: number | null; name: string; phone?: string | null }, number: (row: T) => string) => {
    const open = rows
      .map((row) => ({ row, amount: due(row.totalAmount, row.totalPaid) }))
      .filter((x) => x.amount > 0)
      .map(({ row, amount }) => ({ id: (row as unknown as { id: number }).id, number: number(row), party: party(row), date: (row as unknown as { createdAt: Date }).createdAt, dueDate: row.dueDate, amount, ...bucketFor(row.dueDate, today) }))
      .sort((a, b) => b.daysOverdue - a.daysOverdue || b.amount - a.amount);
    const byBucket = BUCKETS.map((b) => ({ bucket: b, amount: open.filter((x) => x.bucket === b).reduce((n, x) => n + x.amount, 0), count: open.filter((x) => x.bucket === b).length }));
    const byParty = new Map<string, { name: string; phone?: string | null; count: number; amount: number; overdue: number }>();
    for (const x of open) {
      const key = String(x.party.id ?? x.party.name);
      const v = byParty.get(key) ?? { name: x.party.name, phone: x.party.phone, count: 0, amount: 0, overdue: 0 };
      v.count += 1;
      v.amount += x.amount;
      if (x.daysOverdue > 0) v.overdue += x.amount;
      byParty.set(key, v);
    }
    return {
      total: open.reduce((n, x) => n + x.amount, 0),
      overdue: open.filter((x) => x.daysOverdue > 0).reduce((n, x) => n + x.amount, 0),
      count: open.length,
      byBucket,
      byParty: [...byParty.values()].sort((a, b) => b.amount - a.amount),
      rows: open,
    };
  };

  return {
    asOf: today,
    receivable: side(sales, (s) => ({ id: s.Customers?.id ?? null, name: s.Customers?.name ?? "Walk-in", phone: s.Customers?.phone }), (s) => s.saleNo),
    payable: side(purchases, (pu) => ({ id: pu.Suppliers?.id ?? null, name: pu.Suppliers?.name ?? "", phone: pu.Suppliers?.phone }), (pu) => pu.purchaseNo),
  };
}

// -------------------------------------------------- returns & exchanges

export async function returnsReport(p: Period) {
  const [salesReturns, purchaseReturns, exchanges] = await Promise.all([
    prisma.salesReturn.findMany({
      where: { createdAt: p.range },
      include: { Sales: { select: { saleNo: true } }, Customers: { select: { name: true } }, SalesReturnItems: { select: { product_id: true, quantity: true, unitPrice: true, Products: { select: { name: true } } } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.purchasesReturn.findMany({
      where: { createdAt: p.range },
      include: { Purchases: { select: { purchaseNo: true } }, Suppliers: { select: { name: true } }, PurchasesReturnItems: { select: { products_id: true, quantity: true, unitPrice: true, Products: { select: { name: true } } } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.exchanges.findMany({
      where: { createdAt: p.range },
      include: { Sales: { select: { saleNo: true } }, Customers: { select: { name: true } }, ExchangeItems: { select: { quantity: true, unitPrice: true, oldProduct: { select: { name: true } }, newProduct: { select: { name: true } } } } },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  const returnedProducts = new Map<number, { name: string; count: number; amount: number }>();
  for (const sr of salesReturns) for (const l of sr.SalesReturnItems) bump(returnedProducts, l.product_id, l.Products?.name ?? "", l.quantity, l.quantity * l.unitPrice);

  return {
    period: { from: p.from, to: p.to },
    totals: {
      salesReturns: salesReturns.length,
      salesReturnGoods: r(salesReturns.reduce((n, x) => n + x.SalesReturnItems.reduce((m, l) => m + l.quantity * l.unitPrice, 0), 0)),
      refundedToCustomers: r(salesReturns.reduce((n, x) => n + Number(x.total_payback), 0)),
      purchaseReturns: purchaseReturns.length,
      purchaseReturnGoods: r(purchaseReturns.reduce((n, x) => n + x.PurchasesReturnItems.reduce((m, l) => m + l.quantity * l.unitPrice, 0), 0)),
      refundedBySuppliers: r(purchaseReturns.reduce((n, x) => n + Number(x.totalPaid), 0)),
      exchanges: exchanges.length,
      exchangeMoneyIn: r(exchanges.reduce((n, x) => n + Number(x.totalPaid), 0)),
      exchangeMoneyOut: r(exchanges.reduce((n, x) => n + Number(x.totalPayback), 0)),
    },
    mostReturned: topN(returnedProducts, 10).map(({ key, name, count, amount }) => ({ productId: key, name, units: count, value: amount })),
    salesReturns: salesReturns.map((x) => ({
      id: x.id,
      number: x.returnNo,
      date: x.createdAt,
      against: x.Sales?.saleNo ?? "",
      party: x.Customers?.name ?? "Walk-in",
      units: x.SalesReturnItems.reduce((n, l) => n + l.quantity, 0),
      goods: x.SalesReturnItems.reduce((n, l) => n + l.quantity * l.unitPrice, 0),
      money: Number(x.total_payback),
      reason: x.note,
    })),
    purchaseReturns: purchaseReturns.map((x) => ({
      id: x.id,
      number: x.returnNo,
      date: x.createdAt,
      against: x.Purchases?.purchaseNo ?? "",
      party: x.Suppliers?.name ?? "",
      units: x.PurchasesReturnItems.reduce((n, l) => n + l.quantity, 0),
      goods: x.PurchasesReturnItems.reduce((n, l) => n + l.quantity * l.unitPrice, 0),
      money: Number(x.totalPaid),
      reason: x.note,
    })),
    exchanges: exchanges.map((x) => ({
      id: x.id,
      number: x.exchangeNo,
      date: x.createdAt,
      against: x.Sales?.saleNo ?? "",
      party: x.Customers?.name ?? "Walk-in",
      swapped: x.ExchangeItems.map((l) => `${l.oldProduct?.name ?? "?"} → ${l.newProduct?.name ?? "?"} ×${l.quantity}`).join("; "),
      moneyIn: Number(x.totalPaid),
      moneyOut: Number(x.totalPayback),
    })),
  };
}

// -------------------------------------------------------------- service

export async function serviceReport(p: Period) {
  const tickets = await prisma.services.findMany({
    where: { createdAt: p.range },
    include: { Customers: { select: { name: true } }, Users: { select: { name: true } } },
    orderBy: { createdAt: "asc" },
  });
  const byStatus = new Map<string, { name: string; count: number; amount: number }>();
  const byTech = new Map<string, { name: string; count: number; amount: number }>();
  for (const t of tickets) {
    bump(byStatus, t.serviceStatus, t.serviceStatus, 1, Number(t.serviceCost));
    bump(byTech, t.Users?.name ?? "Unassigned", t.Users?.name ?? "Unassigned", 1, Number(t.serviceCost));
  }
  const done = tickets.filter((t) => isCompleted(t.serviceStatus));
  return {
    period: { from: p.from, to: p.to },
    totals: {
      tickets: tickets.length,
      completed: done.length,
      open: tickets.length - done.length,
      charged: r(tickets.reduce((n, t) => n + Number(t.serviceCost), 0)),
      chargedCompleted: r(done.reduce((n, t) => n + Number(t.serviceCost), 0)),
    },
    byDay: seriesByDay(p, tickets, (t) => t.createdAt, () => 1),
    byStatus: topN(byStatus).map(({ name, count, amount }) => ({ status: name, tickets: count, amount })),
    byTechnician: topN(byTech).map(({ name, count, amount }) => ({ name, tickets: count, amount })),
    rows: tickets.map((t) => ({
      id: t.id,
      number: t.serviceNo,
      date: t.createdAt,
      item: t.serviceProductName,
      customer: t.Customers?.name ?? "Walk-in",
      technician: t.Users?.name ?? "Unassigned",
      status: t.serviceStatus,
      cost: Number(t.serviceCost),
    })),
  };
}

// ------------------------------------------------------------- expenses

export async function expensesReport(p: Period, f: { categoryId?: number }) {
  const rows = await prisma.expenses.findMany({
    where: { date: p.range, ...(f.categoryId ? { category_id: f.categoryId } : {}) },
    include: { Category: { select: { id: true, name: true } }, Users: { select: { name: true } } },
    orderBy: { date: "asc" },
  });
  const byCategory = new Map<string, { name: string; count: number; amount: number }>();
  for (const e of rows) {
    const name = e.Category?.name ?? e.title ?? "Other";
    bump(byCategory, name, name, 1, Number(e.amount));
  }
  return {
    period: { from: p.from, to: p.to },
    totals: { entries: rows.length, amount: r(rows.reduce((n, e) => n + Number(e.amount), 0)) },
    byDay: seriesByDay(p, rows, (e) => e.date, (e) => Number(e.amount)),
    byCategory: topN(byCategory, 30).map(({ name, count, amount }) => ({ category: name, entries: count, amount })),
    rows: rows.map((e) => ({
      id: e.id,
      number: e.expenseNo,
      date: e.date,
      category: e.Category?.name ?? e.title,
      title: e.title,
      description: e.description,
      by: e.Users?.name ?? "",
      amount: Number(e.amount),
    })),
  };
}
