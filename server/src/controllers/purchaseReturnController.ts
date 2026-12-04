import { Request, Response } from 'express';
import { PrismaClient } from "../../generated/prisma";
import { generateId } from '../utils/idGenerator';
import { syncSerializedProducts } from '../utils/inventoryReconcile';

const prisma = new PrismaClient();

// GET all purchase returns
export const getPurchaseReturns = async (req: Request, res: Response) => {
  try {
    const purchaseReturns = await prisma.purchasesReturn.findMany({
      include: {
        PurchasesReturnItems: {
          include: {
            Products: true
          }
        },
        Suppliers: true,
        Purchases: true,
        Users: true
      },
      orderBy: {
        id: 'desc'
      }
    });

    const transformed = purchaseReturns.map((purchaseReturn) => ({
      id: purchaseReturn.id,
      return_number: `PRN-${purchaseReturn.id.toString().padStart(3, '0')}`,
      original_invoice: `PUR-${purchaseReturn.purchase_id.toString().padStart(3, '0')}`,
      supplier_name: purchaseReturn.Suppliers?.name || 'N/A',
      supplier_phone: purchaseReturn.Suppliers?.phone || '',
      supplier_address: purchaseReturn.Suppliers?.address || '',
      date: new Date(purchaseReturn.createdAt).toISOString().split('T')[0],
      total_amount: parseFloat(purchaseReturn.totalPaid.toString()),
      reason: purchaseReturn.note,
      status: 'completed',
      refund_method: 'Credit Note',
      items: purchaseReturn.PurchasesReturnItems.map(item => ({
        id: item.id,
        product_id: item.products_id,
        product_name: item.Products?.name || 'Unknown Product',
        quantity: item.quantity,
        price: parseFloat(item.unitPrice.toString()),
        return_reason: 'Defective'
      })),
      created_at: purchaseReturn.createdAt.toISOString(),
      updated_at: purchaseReturn.updatedAt.toISOString()
    }));

    res.json(transformed);
  } catch (error) {
    console.error("Error fetching purchase returns:", error);
    res.status(500).json({ message: "Error retrieving purchase returns" });
  }
};

// GET purchase return by ID
export const getPurchaseReturnById = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    const purchaseReturn = await prisma.purchasesReturn.findUnique({
      where: { id: parseInt(id) },
      include: {
        PurchasesReturnItems: {
          include: {
            Products: true,
            purchaseReturnItemSerials: {
              include: { ProductSerials: true },
            },
          }
        },
        Suppliers: true,
        Purchases: true,
        Users: true
      }
    });

    if (!purchaseReturn) {
      res.status(404).json({ message: "Purchase return not found" });
      return;
    }

    const transformedReturn = {
      id: purchaseReturn.id,
      return_number: `PRN-${purchaseReturn.id.toString().padStart(3, '0')}`,
      original_invoice: `PUR-${purchaseReturn.purchase_id.toString().padStart(3, '0')}`,
      supplier_name: purchaseReturn.Suppliers?.name || 'N/A',
      supplier_phone: purchaseReturn.Suppliers?.phone || '',
      supplier_address: purchaseReturn.Suppliers?.address || '',
      date: new Date(purchaseReturn.createdAt).toISOString().split('T')[0],
      total_amount: parseFloat(purchaseReturn.totalPaid.toString()),
      reason: purchaseReturn.note,
      status: 'completed',
      refund_method: 'Credit Note',
      items: purchaseReturn.PurchasesReturnItems.map(item => ({
        id: item.id,
        product_id: item.products_id,
        product_name: item.Products?.name || 'Unknown Product',
        quantity: item.quantity,
        price: parseFloat(item.unitPrice.toString()),
        return_reason: 'Defective',
        serials: item.purchaseReturnItemSerials?.map(
          (s) => s.ProductSerials?.serial,
        ).filter(Boolean),
      })),
      created_at: purchaseReturn.createdAt.toISOString(),
      updated_at: purchaseReturn.updatedAt.toISOString()
    };

    res.json(transformedReturn);
  } catch (error) {
    console.error("Error fetching purchase return:", error);
    res.status(500).json({ message: "Error retrieving purchase return" });
  }
};

// POST create new purchase return
export const createPurchaseReturn = async (req: Request, res: Response) => {
  try {
    const { 
      purchase_id, 
      user_id, 
      supplier_id, 
      totalPaid, 
      note, 
      items 
    } = req.body;

    const paidAmount = totalPaid ?? (req.body as any).total_payback;
    // Validate required fields (0 is valid)
    if (
      purchase_id == null ||
      user_id == null ||
      supplier_id == null ||
      paidAmount == null ||
      !items ||
      !Array.isArray(items)
    ) {
      res.status(400).json({ 
        message: "Missing required fields: purchase_id, user_id, supplier_id, totalPaid, items" 
      });
      return;
    }

    const newPurchaseReturn = await prisma.$transaction(async (tx) => {
      const created = await tx.purchasesReturn.create({
        data: {
          returnNo: await generateId('purchases_return', 'PRN'),
          purchase_id: parseInt(purchase_id),
          user_id: parseInt(user_id),
          supplier_id: parseInt(supplier_id),
          totalPaid: parseFloat(paidAmount),
          note: note || 'No reason provided',
        },
      });

      const touchedSerialized: number[] = [];

      for (const item of items) {
        const productId = parseInt(item.product_id);
        const qty = parseInt(item.quantity);
        const unitPrice = parseFloat(item.price ?? item.unitPrice ?? 0);
        const serialCodes: string[] = Array.isArray(item.serials)
          ? item.serials.filter(Boolean)
          : [];

        const product = await tx.products.findUnique({
          where: { id: productId },
        });
        if (!product) {
          throw new Error(`Product ${productId} not found`);
        }

        const returnItem = await tx.purchasesReturnItems.create({
          data: {
            products_id: productId,
            quantity: qty,
            unitPrice,
            purchaseReturn_id: created.id,
          },
        });

        if (product.useIndividualSerials) {
          if (serialCodes.length !== qty) {
            throw new Error(
              `Select exactly ${qty} serial(s) for ${product.name}`,
            );
          }

          const serials = await tx.productSerials.findMany({
            where: {
              product_id: productId,
              serial: { in: serialCodes },
              status: "Available",
            },
          });

          if (serials.length < qty) {
            throw new Error(
              `Insufficient available serials for ${product.name}`,
            );
          }

          for (const serial of serials) {
            await tx.productSerials.update({
              where: { id: serial.id },
              data: { status: "Returned" },
            });
            await tx.purchaseReturnItemSerials.create({
              data: {
                purchaseReturnItem_id: returnItem.id,
                serial_id: serial.id,
                returnedPrice: unitPrice,
                returnedAt: new Date(),
              },
            });
          }

          touchedSerialized.push(productId);
        } else {
          await tx.products.update({
            where: { id: productId },
            data: {
              quantity: { decrement: qty },
            },
          });
        }
      }

      await syncSerializedProducts(tx, touchedSerialized);

      return tx.purchasesReturn.findUnique({
        where: { id: created.id },
        include: {
          PurchasesReturnItems: {
            include: {
              Products: true,
            },
          },
          Suppliers: true,
          Purchases: true,
          Users: true,
        },
      });
    });

    if (!newPurchaseReturn) {
      res.status(500).json({ message: "Failed to create purchase return" });
      return;
    }

    // Transform the response
    const transformedReturn = {
      id: newPurchaseReturn.id,
      return_number: `PRN-${newPurchaseReturn.id.toString().padStart(3, '0')}`,
      original_invoice: `PUR-${newPurchaseReturn.purchase_id.toString().padStart(3, '0')}`,
      supplier_name: newPurchaseReturn.Suppliers?.name || 'N/A',
      supplier_phone: newPurchaseReturn.Suppliers?.phone || '',
      supplier_address: newPurchaseReturn.Suppliers?.address || '',
      date: new Date().toISOString().split('T')[0],
      total_amount: parseFloat(newPurchaseReturn.totalPaid.toString()),
      reason: newPurchaseReturn.note,
      status: 'completed',
      refund_method: 'Credit Note',
      items: newPurchaseReturn.PurchasesReturnItems.map(item => ({
        id: item.id,
        product_id: item.products_id,
        product_name: item.Products?.name || 'Unknown Product',
        quantity: item.quantity,
        price: parseFloat(item.unitPrice.toString()),
        return_reason: 'Defective'
      })),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };

    res.status(201).json(transformedReturn);
  } catch (error) {
    console.error("Error creating purchase return:", error);
    res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : "Error creating purchase return",
    });
  }
};

// PUT update purchase return
export const updatePurchaseReturn = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { note, totalPaid } = req.body;

    const updatedPurchaseReturn = await prisma.purchasesReturn.update({
      where: { id: parseInt(id) },
      data: {
        note: note || undefined,
        totalPaid: totalPaid ? parseFloat(totalPaid) : undefined
      },
      include: {
        PurchasesReturnItems: {
          include: {
            Products: true
          }
        },
        Suppliers: true,
        Purchases: true,
        Users: true
      }
    });

    const transformedReturn = {
      id: updatedPurchaseReturn.id,
      return_number: `PRN-${updatedPurchaseReturn.id.toString().padStart(3, '0')}`,
      original_invoice: `PUR-${updatedPurchaseReturn.purchase_id.toString().padStart(3, '0')}`,
      supplier_name: updatedPurchaseReturn.Suppliers?.name || 'N/A',
      supplier_phone: updatedPurchaseReturn.Suppliers?.phone || '',
      supplier_address: updatedPurchaseReturn.Suppliers?.address || '',
      date: new Date(updatedPurchaseReturn.createdAt).toISOString().split('T')[0],
      total_amount: parseFloat(updatedPurchaseReturn.totalPaid.toString()),
      reason: updatedPurchaseReturn.note,
      status: 'completed',
      refund_method: 'Credit Note',
      items: updatedPurchaseReturn.PurchasesReturnItems.map(item => ({
        id: item.id,
        product_id: item.products_id,
        product_name: item.Products?.name || 'Unknown Product',
        quantity: item.quantity,
        price: parseFloat(item.unitPrice.toString()),
        return_reason: 'Defective'
      })),
      created_at: updatedPurchaseReturn.createdAt.toISOString(),
      updated_at: updatedPurchaseReturn.updatedAt.toISOString()
    };

    res.json(transformedReturn);
  } catch (error) {
    console.error("Error updating purchase return:", error);
    res.status(500).json({ message: "Error updating purchase return" });
  }
};

// DELETE purchase return
export const deletePurchaseReturn = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    await prisma.$transaction(async (tx) => {
      const items = await tx.purchasesReturnItems.findMany({
        where: { purchaseReturn_id: parseInt(id) },
        include: { purchaseReturnItemSerials: true },
      });

      for (const item of items) {
        if (item.purchaseReturnItemSerials.length > 0) {
          for (const link of item.purchaseReturnItemSerials) {
            await tx.productSerials.update({
              where: { id: link.serial_id },
              data: { status: "Available" },
            });
          }
          await tx.purchaseReturnItemSerials.deleteMany({
            where: { purchaseReturnItem_id: item.id },
          });
          await syncSerializedProducts(tx, [item.products_id]);
        } else {
          await tx.products.update({
            where: { id: item.products_id },
            data: { quantity: { increment: item.quantity } },
          });
        }
      }

      await tx.purchasesReturnItems.deleteMany({
        where: { purchaseReturn_id: parseInt(id) },
      });
      await tx.purchasesReturn.delete({
        where: { id: parseInt(id) },
      });
    });

    res.json({ message: "Purchase return deleted successfully" });
  } catch (error) {
    console.error("Error deleting purchase return:", error);
    res.status(500).json({ message: "Error deleting purchase return" });
  }
};
