import { Router, type Response } from "express";
import { authenticate, type AuthRequest } from "../../auth/middleware";
import { POLICIES, roleAllowed } from "../../auth/roles";
import { prisma } from "../../lib/prisma";
import { parsedQuery, validate } from "../../lib/validate";
import { pctChange, periodQuery, previousPeriod, seriesByDay, type Period } from "../reports/period";
import { profitFor } from "../reports/profit";
import { duesReport } from "../reports/reports.service";

/** Spec §6.11: live aggregates, recent documents and top products for the dashboard. */
export async function dashboardMetrics() {
  const recent = { take: 10, orderBy: { createdAt: "desc" as const } };
  const [popularProducts, saleSummary, purchaseSummary, exchangeSummary, serviceSummary, salesAgg, purchasesAgg, exchangesAgg, servicesAgg] =
    await Promise.all([
      prisma.products.findMany({ take: 5, orderBy: { quantity: "desc" } }),
      prisma.sales.findMany(recent),
      prisma.purchases.findMany(recent),
      prisma.exchanges.findMany(recent),
      prisma.services.findMany(recent),
      prisma.sales.aggregate({ _sum: { totalAmount: true, totalPaid: true }, _count: { _all: true } }),
      prisma.purchases.aggregate({ _sum: { totalAmount: true }, _count: { _all: true } }),
      prisma.exchanges.aggregate({ _sum: { totalPaid: true, totalPayback: true }, _count: { _all: true } }),
      prisma.services.aggregate({ _sum: { serviceCost: true }, _count: { _all: true } }),
    ]);

  return {
    popularProducts,
    saleSummary,
    purchaseSummary,
    exchangeSummary,
    serviceSummary,
    totals: {
      salesAmount: Number(salesAgg._sum.totalAmount) || 0,
      salesPaid: Number(salesAgg._sum.totalPaid) || 0,
      salesCount: salesAgg._count._all,
      purchasesAmount: Number(purchasesAgg._sum.totalAmount) || 0,
      purchasesCount: purchasesAgg._count._all,
      exchangesPaid: Number(exchangesAgg._sum.totalPaid) || 0,
      exchangesPayback: Number(exchangesAgg._sum.totalPayback) || 0,
      exchangesCount: exchangesAgg._count._all,
      servicesAmount: Number(servicesAgg._sum.serviceCost) || 0,
      servicesCount: servicesAgg._count._all,
    },
  };
}

const LOW_STOCK = 5;

/** Figures for one period, with the previous period of the same length to compare. */
async function periodMetrics(period: Period, canSeeProfit: boolean) {
  const prev = previousPeriod(period);
  const [now, before, sales, lowStock, dues] = await Promise.all([
    profitFor(period),
    profitFor(prev),
    prisma.sales.findMany({
      where: { createdAt: period.range, status: { not: "Cancelled" } },
      select: {
        createdAt: true,
        totalAmount: true,
        totalPaid: true,
        paymentMethod: true,
        SalesItems: { select: { product_id: true, quantity: true, unitPrice: true, discount: true, Products: { select: { name: true } } } },
      },
    }),
    prisma.products.findMany({
      where: { status: "Active", quantity: { lte: LOW_STOCK } },
      select: { id: true, name: true, productCode: true, quantity: true },
      orderBy: [{ quantity: "asc" }, { name: "asc" }],
      take: 8,
    }),
    duesReport(),
  ]);

  const top = new Map<number, { productId: number; name: string; units: number; revenue: number }>();
  for (const s of sales) {
    for (const l of s.SalesItems) {
      const t = top.get(l.product_id) ?? { productId: l.product_id, name: l.Products?.name ?? "", units: 0, revenue: 0 };
      t.units += l.quantity;
      t.revenue += l.quantity * l.unitPrice - (l.discount ?? 0);
      top.set(l.product_id, t);
    }
  }
  const mix = new Map<string, number>();
  for (const s of sales) mix.set(s.paymentMethod ?? "unknown", (mix.get(s.paymentMethod ?? "unknown") ?? 0) + Number(s.totalPaid));

  const kpi = (current: number, previous: number) => ({ value: current, previous, change: pctChange(current, previous) });
  const collected = sales.reduce((n, s) => n + Number(s.totalPaid), 0);
  const collectedBefore = (await prisma.sales.aggregate({ where: { createdAt: prev.range, status: { not: "Cancelled" } }, _sum: { totalPaid: true } }))._sum.totalPaid ?? 0;

  return {
    period: { from: period.from, to: period.to, days: period.days, previous: { from: prev.from, to: prev.to } },
    kpis: {
      // Invoice totals, the same figure the Sales pages show.
      sales: kpi(now.netSales, before.netSales),
      invoices: kpi(now.salesCount, before.salesCount),
      averageInvoice: kpi(now.salesCount ? Math.round(now.netSales / now.salesCount) : 0, before.salesCount ? Math.round(before.netSales / before.salesCount) : 0),
      collected: kpi(collected, Number(collectedBefore)),
      // Cost-based figures only for roles that may see reports.
      grossProfit: canSeeProfit ? kpi(now.grossProfit, before.grossProfit) : null,
      grossMargin: canSeeProfit ? kpi(now.grossMargin, before.grossMargin) : null,
      expenses: canSeeProfit ? kpi(now.expenses, before.expenses) : null,
      netProfit: canSeeProfit ? kpi(now.netProfit, before.netProfit) : null,
    },
    trend: now.byDay.map((d) => ({ day: d.day, sales: d.netSales, ...(canSeeProfit ? { profit: d.gross } : {}) })),
    invoicesByDay: seriesByDay(period, sales, (s) => s.createdAt, () => 1),
    topProducts: [...top.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 6).map((t) => ({ ...t, revenue: Math.round(t.revenue) })),
    lowStock: { threshold: LOW_STOCK, products: lowStock },
    dues: {
      receivable: { total: dues.receivable.total, overdue: dues.receivable.overdue, count: dues.receivable.count },
      payable: { total: dues.payable.total, overdue: dues.payable.overdue, count: dues.payable.count },
    },
    paymentMix: [...mix.entries()].map(([method, amount]) => ({ method, amount: Math.round(amount) })).sort((a, b) => b.amount - a.amount),
    profitBasis: canSeeProfit ? now.basis : null,
    unknownCostUnits: canSeeProfit ? now.unknownCostUnits : null,
  };
}

const router = Router();
router.use(authenticate);
router.get("/", validate({ query: periodQuery }), async (req: AuthRequest, res: Response) => {
  const period = parsedQuery<typeof periodQuery>(res);
  const canSeeProfit = roleAllowed(req.user?.Roles?.name, POLICIES.reportsView);
  const [base, current] = await Promise.all([dashboardMetrics(), periodMetrics(period, canSeeProfit)]);
  res.json({ ...base, ...current, canSeeProfit });
});

export default router;
