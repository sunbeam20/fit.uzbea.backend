import { Request, Response } from "express";
import { PrismaClient } from "../../generated/prisma";
import { generateId } from "../utils/idGenerator";
import { syncSerializedProducts } from "../utils/inventoryReconcile";

const prisma = new PrismaClient();

// CREATE sale from POS
export const createSaleFromPOS = async (req: Request, res: Response): Promise<void> => {
    try {
        const {
            customer_id,
            items,
            totalAmount,
            totalPaid,
            discount = 0,
            note = "",
            user_id
        } = req.body;

        // Start a transaction
        const result = await prisma.$transaction(async (tx) => {
            // 1. Create the sale
            const sale = await tx.sales.create({
                data: {
                    saleNo: await generateId('sales', 'SALE'),
                    totalAmount: parseFloat(totalAmount.toString()),
                    totalPaid: parseFloat(totalPaid?.toString() || "0"),
                    totaldiscount: parseFloat(discount.toString()),
                    status: (parseFloat(totalPaid?.toString() || "0") >= parseFloat(totalAmount.toString())) ? 'Completed' : 'Pending',
                    dueDate: new Date(),
                    customer_id: customer_id || null,
                    user_id: user_id || 1, // Fallback to admin user
                    // note: note,
                },
            });

            const touchedSerialized: number[] = [];

            // 2. Add sale items and update product quantities / serials
            for (const item of items) {
                const product = await tx.products.findUnique({
                    where: { id: item.product_id },
                });
                if (!product) {
                    throw new Error(`Product ${item.product_id} not found`);
                }

                const saleItem = await tx.salesItems.create({
                    data: {
                        quantity: item.quantity,
                        unitPrice: parseFloat(item.unitPrice.toString()),
                        sales_id: sale.id,
                        product_id: item.product_id,
                    },
                });

                if (product.useIndividualSerials) {
                    const serialCodes: string[] = Array.isArray(item.serials)
                        ? item.serials
                        : [];
                    const serials = serialCodes.length
                        ? await tx.productSerials.findMany({
                            where: {
                                product_id: product.id,
                                serial: { in: serialCodes },
                                status: "Available",
                            },
                          })
                        : await tx.productSerials.findMany({
                            where: { product_id: product.id, status: "Available" },
                            take: item.quantity,
                            orderBy: { id: "asc" },
                          });

                    if (serials.length < item.quantity) {
                        throw new Error(
                            `Insufficient available serials for ${product.name}`,
                        );
                    }

                    for (const serial of serials) {
                        await tx.productSerials.update({
                            where: { id: serial.id },
                            data: { status: "Sold" },
                        });
                        await tx.salesItemSerials.create({
                            data: {
                                salesItem_id: saleItem.id,
                                serial_id: serial.id,
                                soldPrice: parseFloat(item.unitPrice.toString()),
                                soldAt: new Date(),
                            },
                        });
                    }
                    touchedSerialized.push(product.id);
                } else {
                    await tx.products.update({
                        where: { id: item.product_id },
                        data: {
                            quantity: {
                                decrement: item.quantity,
                            },
                        },
                    });
                }
            }

            await syncSerializedProducts(tx, touchedSerialized);

            // Payment amount is stored on the sale (totalPaid). No separate Transactions table.
            return sale;
        });

        // Get the complete sale with details
        const completeSale = await prisma.sales.findUnique({
            where: { id: result.id },
            include: {
                Customers: true,
                Users: true,
                SalesItems: {
                    include: {
                        Products: true,
                    },
                },
            },
        });

        res.status(201).json({
            message: "Sale created successfully",
            sale: completeSale,
        });

    } catch (error) {
        console.error("Error creating POS sale:", error);
        res.status(500).json({ 
            message: "Error creating sale",
            error: error instanceof Error ? error.message : "Unknown error"
        });
    }
};

// GET sales statistics for POS dashboard
export const getPOSStats = async (req: Request, res: Response): Promise<void> => {
    try {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        
        const todaySales = await prisma.sales.aggregate({
            where: {
                // createdAt: {
                //     gte: today,
                // },
            },
            _sum: {
                totalAmount: true,
                totalPaid: true,
            },
            _count: true,
        });

        // Top selling products today
        const topProducts = await prisma.$queryRaw`
            SELECT 
                p.id,
                p.name,
                p.retailPrice,
                SUM(si.quantity) as total_sold,
                SUM(si.quantity * si.unitPrice) as total_revenue
            FROM "SalesItems" si
            JOIN "Products" p ON si.product_id = p.id
            JOIN "Sales" s ON si.sales_id = s.id
            WHERE s.created_at >= ${today}
            GROUP BY p.id, p.name, p.retailPrice
            ORDER BY total_sold DESC
            LIMIT 10
        `;

        res.json({
            today: {
                totalSales: todaySales._count || 0,
                totalAmount: todaySales._sum.totalAmount || 0,
                totalPaid: todaySales._sum.totalPaid || 0,
            },
            topProducts,
        });

    } catch (error) {
        console.error("Error fetching POS stats:", error);
        res.status(500).json({message: "Error retrieving POS statistics"});
    }
};