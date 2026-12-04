import type { Prisma } from "../../../generated/prisma";
import { prisma, type Db } from "../../lib/prisma";
import { loadCostBook, unitsCost } from "./costs";
import { dhakaDay, type Period } from "./period";

/**
 * Profit on a sales-cohort basis: the sales made in the period, after any
 * returns and exchanges on those sales (whenever they happened). Each sale's
 * totalAmount is already reduced by returned / exchanged-back goods, so:
 *
 *   net sales        = Σ sale totals (not cancelled)
 *   + replacements   = value of new goods handed out in exchanges on them
 *   − cost of goods  = cost of units sold − units returned − units exchanged back
 *                      + replacement units handed out
 *   = gross profit
 *   + service income (tickets opened in the period) − expenses (dated in the period)
 *   = net profit
 */
const saleInclude = {
  SalesItems: {
    select: {
      product_id: true,
      quantity: true,
      unitPrice: true,
      discount: true,
      Products: { select: { name: true } },
      salesItemSerials: { select: { ProductSerials: { select: { purchasePrice: true } } } },
    },
  },
  SalesReturn: {
    select: {
      SalesReturnItems: {
        select: {
          product_id: true,
          quantity: true,
          unitPrice: true,
          salesReturnItemSerials: { select: { ProductSerials: { select: { purchasePrice: true } } } },
        },
      },
    },
  },
  Exchanges: {
    select: {
      ExchangeItems: {
        select: {
          oldProduct_id: true,
          newProduct_id: true,
          quantity: true,
          unitPrice: true,
          exchangeItemSerials: {
            select: {
              OldProductSerials: { select: { purchasePrice: true } },
              NewProductSerials: { select: { purchasePrice: true } },
            },
          },
        },
      },
    },
  },
} satisfies Prisma.SalesInclude;

/** netSales = invoice totals; revenue adds exchange replacements; gross = revenue − cost. */
export type ProfitLine = { day: string; netSales: number; revenue: number; cost: number; gross: number };

export async function profitFor(period: Period, db: Db = prisma) {
  const [sales, services, expenses] = await Promise.all([
    db.sales.findMany({
      where: { createdAt: period.range, status: { not: "Cancelled" } },
      include: saleInclude,
    }),
    db.services.findMany({ where: { createdAt: period.range }, select: { serviceCost: true } }),
    db.expenses.findMany({
      where: { date: period.range },
      select: { amount: true, title: true, category_id: true, Category: { select: { name: true } } },
    }),
  ]);
  const book = await loadCostBook(db);

  let netSales = 0;
  let grossSales = 0;
  let discounts = 0;
  let replacements = 0;
  let cost = 0;
  let unknownCostUnits = 0;
  const byDay = new Map(period.dayKeys.map((d) => [d, { netSales: 0, revenue: 0, cost: 0 }]));

  for (const sale of sales) {
    let saleCost = 0;
    const add = (r: { cost: number; unknownUnits: number }, sign: 1 | -1) => {
      saleCost += sign * r.cost;
      unknownCostUnits += sign * r.unknownUnits;
    };

    for (const line of sale.SalesItems) {
      grossSales += line.quantity * line.unitPrice;
      add(unitsCost(book, line.product_id, line.quantity, line.salesItemSerials.map((s) => s.ProductSerials.purchasePrice)), 1);
    }
    for (const r of sale.SalesReturn) {
      for (const line of r.SalesReturnItems) {
        add(unitsCost(book, line.product_id, line.quantity, line.salesReturnItemSerials.map((s) => s.ProductSerials.purchasePrice)), -1);
      }
    }
    for (const e of sale.Exchanges) {
      for (const line of e.ExchangeItems) {
        replacements += line.quantity * line.unitPrice;
        add(unitsCost(book, line.oldProduct_id, line.quantity, line.exchangeItemSerials.map((s) => s.OldProductSerials.purchasePrice)), -1);
        add(unitsCost(book, line.newProduct_id, line.quantity, line.exchangeItemSerials.map((s) => s.NewProductSerials.purchasePrice)), 1);
      }
    }

    const revenue = Number(sale.totalAmount) + sale.Exchanges.reduce((n, e) => n + e.ExchangeItems.reduce((m, l) => m + l.quantity * l.unitPrice, 0), 0);
    netSales += Number(sale.totalAmount);
    discounts += Number(sale.totaldiscount ?? 0);
    cost += saleCost;
    const bucket = byDay.get(dhakaDay(sale.createdAt));
    if (bucket) {
      bucket.netSales += Number(sale.totalAmount);
      bucket.revenue += revenue;
      bucket.cost += saleCost;
    }
  }

  const serviceIncome = services.reduce((n, s) => n + Number(s.serviceCost), 0);
  const expenseTotal = expenses.reduce((n, e) => n + Number(e.amount), 0);
  const byCategory = new Map<string, number>();
  for (const e of expenses) {
    const name = e.Category?.name ?? e.title ?? "Other";
    byCategory.set(name, (byCategory.get(name) ?? 0) + Number(e.amount));
  }

  const revenue = netSales + replacements;
  const grossProfit = revenue - cost;
  const r = (n: number) => Math.round(n);
  return {
    basis: "Sales made in this period, after any returns and exchanges on them. Bulk items are costed at their average purchase price.",
    salesCount: sales.length,
    grossSales: r(grossSales),
    discounts: r(discounts),
    netSales: r(netSales),
    exchangeReplacements: r(replacements),
    revenue: r(revenue),
    costOfGoods: r(cost),
    grossProfit: r(grossProfit),
    grossMargin: revenue ? Math.round((grossProfit / revenue) * 1000) / 10 : 0,
    serviceIncome: r(serviceIncome),
    expenses: r(expenseTotal),
    netProfit: r(grossProfit + serviceIncome - expenseTotal),
    unknownCostUnits: Math.max(0, unknownCostUnits),
    expensesByCategory: [...byCategory.entries()].map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount),
    byDay: period.dayKeys.map<ProfitLine>((day) => {
      const b = byDay.get(day)!;
      return { day, netSales: r(b.netSales), revenue: r(b.revenue), cost: r(b.cost), gross: r(b.revenue - b.cost) };
    }),
  };
}
