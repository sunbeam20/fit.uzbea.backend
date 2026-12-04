import { Request, Response } from "express";
import { PrismaClient } from "../../generated/prisma";

const prisma = new PrismaClient();

export const getDashboardMetrics = async (
    _req: Request,
    res: Response
): Promise<void> => {
    try {
        const [
            popularProducts,
            saleSummary,
            purchaseSummary,
            exchangeSummary,
            serviceSummary,
            salesAgg,
            purchasesAgg,
            exchangesAgg,
            servicesAgg,
        ] = await Promise.all([
            prisma.products.findMany({
                take: 5,
                orderBy: { quantity: "desc" },
            }),
            prisma.sales.findMany({
                take: 10,
                orderBy: { createdAt: "desc" },
            }),
            prisma.purchases.findMany({
                take: 10,
                orderBy: { createdAt: "desc" },
            }),
            prisma.exchanges.findMany({
                take: 10,
                orderBy: { createdAt: "desc" },
            }),
            prisma.services.findMany({
                take: 10,
                orderBy: { createdAt: "desc" },
            }),
            prisma.sales.aggregate({
                _sum: { totalAmount: true, totalPaid: true },
                _count: { _all: true },
            }),
            prisma.purchases.aggregate({
                _sum: { totalAmount: true },
                _count: { _all: true },
            }),
            prisma.exchanges.aggregate({
                _sum: { totalPaid: true, totalPayback: true },
                _count: { _all: true },
            }),
            prisma.services.aggregate({
                _sum: { serviceCost: true },
                _count: { _all: true },
            }),
        ]);

        res.json({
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
        });
    } catch (error) {
        console.error("Error retrieving dashboard metrics:", error);
        res.status(500).json({ message: "Error retrieving dashboard metrics" });
    }
};
