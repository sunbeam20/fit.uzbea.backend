import { Router, type Response } from "express";
import { authenticate } from "../../auth/middleware";
import { prisma } from "../../lib/prisma";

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

const router = Router();
router.use(authenticate);
router.get("/", async (_req, res: Response) => {
  res.json(await dashboardMetrics());
});

export default router;
