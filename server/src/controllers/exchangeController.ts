import { Request, Response } from 'express';
import { PrismaClient } from '../../generated/prisma';
import { generateId } from '../utils/idGenerator';
import { syncSerializedProducts } from '../utils/inventoryReconcile';

const prisma = new PrismaClient();

// Helper function to convert Decimal to number
const toNumber = (value: any): number => {
  return parseFloat(value.toString());
};

// GET all exchanges
export const getExchanges = async (req: Request, res: Response) => {
  try {
    const exchanges = await prisma.exchanges.findMany({
      include: {
        ExchangeItems: {
          include: {
            oldProduct: true,
            newProduct: true
          }
        },
        Customers: true,
        Sales: true,
        Users: true
      },
      orderBy: {
        id: 'desc'
      }
    });

    // Transform the data to match frontend interface
    const transformedExchanges = exchanges.map(exchange => {
      const totalPaid = toNumber(exchange.totalPaid);
      const totalPayback = toNumber(exchange.totalPayback);
      const netAmount = totalPaid - totalPayback;

      return {
        id: exchange.id,
        exchange_number: `EXC-${exchange.id.toString().padStart(3, '0')}`,
        original_invoice: `INV-${exchange.sales_id.toString().padStart(3, '0')}`,
        customer_name: exchange.Customers?.name || 'N/A',
        customer_phone: exchange.Customers?.phone || '',
        customer_address: exchange.Customers?.address || '',
        date: exchange.Sales?.dueDate ? exchange.Sales.dueDate.toISOString().split('T')[0] : new Date().toISOString().split('T')[0],
        total_paid: totalPaid,
        total_payback: totalPayback,
        net_amount: netAmount,
        reason: exchange.note,
        status: 'completed',
        items: exchange.ExchangeItems.map(item => ({
          id: item.id,
          old_product_id: item.oldProduct_id,
          old_product_name: item.oldProduct?.name || 'Unknown Product',
          new_product_id: item.newProduct_id,
          new_product_name: item.newProduct?.name || 'Unknown Product',
          quantity: item.quantity,
          unit_price: toNumber(item.unitPrice),
          note: item.note
        })),
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };
    });

    res.json(transformedExchanges);
  } catch (error) {
    console.error("Error fetching exchanges:", error);
    res.status(500).json({ message: "Error retrieving exchanges" });
  }
};

// GET single exchange by ID
export const getExchangeById = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const exchange = await prisma.exchanges.findUnique({
      where: { id: parseInt(id) },
      include: {
        ExchangeItems: {
          include: {
            oldProduct: true,
            newProduct: true
          }
        },
        Customers: true,
        Sales: true,
        Users: true
      }
    });

    if (!exchange) {
      res.status(404).json({ message: "Exchange not found" });
      return;
    }

    // Transform the data
    const totalPaid = toNumber(exchange.totalPaid);
    const totalPayback = toNumber(exchange.totalPayback);
    const netAmount = totalPaid - totalPayback;

    const transformedExchange = {
      id: exchange.id,
      exchange_number: `EXC-${exchange.id.toString().padStart(3, '0')}`,
      original_invoice: `INV-${exchange.sales_id.toString().padStart(3, '0')}`,
      customer_name: exchange.Customers?.name || 'N/A',
      customer_phone: exchange.Customers?.phone || '',
      customer_address: exchange.Customers?.address || '',
      date: exchange.Sales?.dueDate ? exchange.Sales.dueDate.toISOString().split('T')[0] : new Date().toISOString().split('T')[0],
      total_paid: totalPaid,
      total_payback: totalPayback,
      net_amount: netAmount,
      reason: exchange.note,
      status: 'completed',
      items: exchange.ExchangeItems.map(item => ({
        id: item.id,
        old_product_id: item.oldProduct_id,
        old_product_name: item.oldProduct?.name || 'Unknown Product',
        new_product_id: item.newProduct_id,
        new_product_name: item.newProduct?.name || 'Unknown Product',
        quantity: item.quantity,
        unit_price: toNumber(item.unitPrice),
        note: item.note
      })),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };

    res.json(transformedExchange);
  } catch (error) {
    console.error("Error fetching exchange:", error);
    res.status(500).json({ message: "Error retrieving exchange" });
  }
};

// POST create new exchange
export const createExchange = async (req: Request, res: Response) => {
  try {
    const body = req.body || {};
    const sales_id = body.sales_id ?? body.sale_id;
    const user_id = body.user_id;
    const customer_id = body.customer_id;
    const totalPaid = body.totalPaid ?? body.total_paid;
    const totalPayback = body.totalPayback ?? body.total_payback;
    const note = body.note ?? body.reason;
    let items = body.items;

    // Legacy POS shape: old_items + new_items → paired items[]
    if ((!items || !Array.isArray(items)) && Array.isArray(body.old_items)) {
      const oldItems = body.old_items;
      const newItems = Array.isArray(body.new_items) ? body.new_items : [];
      const pairCount = Math.max(oldItems.length, newItems.length || 1);
      items = Array.from({ length: pairCount }, (_, i) => {
        const oldItem = oldItems[i] || oldItems[oldItems.length - 1];
        const newItem = newItems[i] || newItems[newItems.length - 1] || {};
        const oldSerials = oldItem.serials || oldItem.old_serials || [];
        const newSerials = newItem.serials || newItem.new_serials || [];
        return {
          old_product_id: oldItem.product_id ?? oldItem.old_product_id,
          new_product_id:
            newItem.product_id ??
            newItem.new_product_id ??
            oldItem.product_id,
          quantity: oldItem.quantity ?? oldItem.exchangeQuantity ?? 1,
          unit_price: newItem.price ?? newItem.unit_price ?? oldItem.price ?? 0,
          old_unit_price: oldItem.price ?? oldItem.unitPrice ?? oldItem.unit_price ?? 0,
          note: oldItem.note || note || "",
          old_serial: oldSerials[0],
          new_serial: newSerials[0],
          old_serials: oldSerials,
          new_serials: newSerials,
        };
      });
    }

    // Validate required fields (0 is a valid money amount)
    if (
      sales_id == null ||
      user_id == null ||
      customer_id == null ||
      totalPaid == null ||
      totalPayback == null ||
      !items ||
      !Array.isArray(items)
    ) {
      res.status(400).json({ 
        message: "Missing required fields: sales_id, user_id, customer_id, totalPaid, totalPayback, items" 
      });
      return;
    }

    const newExchange = await prisma.$transaction(async (tx) => {
      const created = await tx.exchanges.create({
        data: {
          exchangeNo: await generateId('exchanges', 'EXC'),
          sales_id: parseInt(sales_id),
          user_id: parseInt(user_id),
          customer_id: parseInt(customer_id),
          totalPaid: parseFloat(totalPaid),
          totalPayback: parseFloat(totalPayback),
          note: note || 'No reason provided',
          ExchangeItems: {
            create: items.map((item: any) => ({
              oldProduct_id: item.old_product_id,
              newProduct_id: item.new_product_id,
              quantity: item.quantity,
              unitPrice: parseFloat(item.unit_price ?? item.unitPrice ?? 0),
              note: item.note || ''
            }))
          }
        },
        include: {
          ExchangeItems: {
            include: {
              oldProduct: true,
              newProduct: true
            }
          },
          Customers: true,
          Sales: true,
          Users: true
        }
      });

      const touchedProductIds: number[] = [];
      for (const item of items) {
        const oldProductId = item.old_product_id
          ? parseInt(item.old_product_id)
          : NaN;
        const newProductId = item.new_product_id
          ? parseInt(item.new_product_id)
          : NaN;
        const qty = parseInt(item.quantity) || 1;

        const oldSerialIds: number[] = Array.isArray(item.old_serial_ids)
          ? item.old_serial_ids.map((id: any) => parseInt(id)).filter(Number.isFinite)
          : item.old_serial_id
            ? [parseInt(item.old_serial_id)]
            : [];
        const newSerialIds: number[] = Array.isArray(item.new_serial_ids)
          ? item.new_serial_ids.map((id: any) => parseInt(id)).filter(Number.isFinite)
          : item.new_serial_id
            ? [parseInt(item.new_serial_id)]
            : [];
        const oldSerialCodes: string[] = Array.isArray(item.old_serials)
          ? item.old_serials.map((s: any) => String(s).trim()).filter(Boolean)
          : item.old_serial
            ? [String(item.old_serial).trim()]
            : [];
        const newSerialCodes: string[] = Array.isArray(item.new_serials)
          ? item.new_serials.map((s: any) => String(s).trim()).filter(Boolean)
          : item.new_serial
            ? [String(item.new_serial).trim()]
            : [];

        let oldSerialTouched = false;
        let newSerialTouched = false;

        for (const serialId of oldSerialIds) {
          await tx.productSerials.update({
            where: { id: serialId },
            data: { status: 'Exchanged' },
          });
          oldSerialTouched = true;
        }
        for (const serial of oldSerialCodes) {
          await tx.productSerials.updateMany({
            where: { serial },
            data: { status: 'Exchanged' },
          });
          oldSerialTouched = true;
        }
        if (!oldSerialTouched && Number.isFinite(oldProductId)) {
          // Auto-pick Sold serials for returned quantity
          const oldSerialRows = await tx.productSerials.findMany({
            where: { product_id: oldProductId, status: 'Sold' },
            orderBy: { id: 'desc' },
            take: qty,
          });
          for (const row of oldSerialRows) {
            await tx.productSerials.update({
              where: { id: row.id },
              data: { status: 'Exchanged' },
            });
            oldSerialTouched = true;
          }
        }

        for (const serialId of newSerialIds) {
          await tx.productSerials.update({
            where: { id: serialId },
            data: { status: 'Sold' },
          });
          newSerialTouched = true;
        }
        for (const serial of newSerialCodes) {
          await tx.productSerials.updateMany({
            where: { serial },
            data: { status: 'Sold' },
          });
          newSerialTouched = true;
        }
        if (!newSerialTouched && Number.isFinite(newProductId)) {
          // Auto-pick Available serials for replacement quantity
          const newSerialRows = await tx.productSerials.findMany({
            where: { product_id: newProductId, status: 'Available' },
            orderBy: { id: 'asc' },
            take: qty,
          });
          for (const row of newSerialRows) {
            await tx.productSerials.update({
              where: { id: row.id },
              data: { status: 'Sold' },
            });
            newSerialTouched = true;
          }
        }

        if (oldSerialTouched && Number.isFinite(oldProductId)) {
          touchedProductIds.push(oldProductId);
        }
        if (newSerialTouched && Number.isFinite(newProductId)) {
          touchedProductIds.push(newProductId);
        }

        // Non-serialized qty adjustments only when no serials were involved
        if (Number.isFinite(newProductId) && !newSerialTouched) {
          await tx.products.update({
            where: { id: newProductId },
            data: { quantity: { decrement: qty } },
          });
        }
        if (Number.isFinite(oldProductId) && !oldSerialTouched) {
          await tx.products.update({
            where: { id: oldProductId },
            data: { quantity: { increment: qty } },
          });
        }
      }

      await syncSerializedProducts(tx, touchedProductIds);

      // Adjust original sale dues: remove exchanged-out value from sale totals
      const sale = await tx.sales.findUnique({
        where: { id: parseInt(sales_id) },
      });
      if (sale) {
        const oldValue = items.reduce((sum: number, item: any) => {
          const unit = Number(
            item.old_unit_price ?? item.old_price ?? item.unit_price ?? item.unitPrice ?? 0,
          );
          const q = Number(item.quantity) || 0;
          return sum + unit * q;
        }, 0);
        const payback = parseFloat(String(totalPayback)) || 0;
        const nextAmount = Math.max(0, Number(sale.totalAmount) - oldValue);
        let nextPaid = Math.max(0, Number(sale.totalPaid) - payback);
        nextPaid = Math.min(nextPaid, nextAmount);
        await tx.sales.update({
          where: { id: sale.id },
          data: {
            totalAmount: Math.round(nextAmount),
            totalPaid: Math.round(nextPaid),
            status: nextPaid >= nextAmount ? 'Completed' : 'Pending',
          },
        });
      }

      return created;
    });

    // Transform the response
    const totalPaidNum = toNumber(newExchange.totalPaid);
    const totalPaybackNum = toNumber(newExchange.totalPayback);
    const netAmount = totalPaidNum - totalPaybackNum;

    const transformedExchange = {
      id: newExchange.id,
      exchange_number: `EXC-${newExchange.id.toString().padStart(3, '0')}`,
      original_invoice: `INV-${newExchange.sales_id.toString().padStart(3, '0')}`,
      customer_name: newExchange.Customers?.name || 'N/A',
      customer_phone: newExchange.Customers?.phone || '',
      customer_address: newExchange.Customers?.address || '',
      date: newExchange.Sales?.dueDate ? newExchange.Sales.dueDate.toISOString().split('T')[0] : new Date().toISOString().split('T')[0],
      total_paid: totalPaidNum,
      total_payback: totalPaybackNum,
      net_amount: netAmount,
      reason: newExchange.note,
      status: 'completed',
      items: newExchange.ExchangeItems.map(item => ({
        id: item.id,
        old_product_id: item.oldProduct_id,
        old_product_name: item.oldProduct?.name || 'Unknown Product',
        new_product_id: item.newProduct_id,
        new_product_name: item.newProduct?.name || 'Unknown Product',
        quantity: item.quantity,
        unit_price: toNumber(item.unitPrice),
        note: item.note
      })),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };

    res.status(201).json(transformedExchange);
  } catch (error) {
    console.error("Error creating exchange:", error);
    res.status(500).json({ message: "Error creating exchange" });
  }
};

// PUT update exchange
export const updateExchange = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { note, totalPaid, totalPayback } = req.body;

    const updatedExchange = await prisma.exchanges.update({
      where: { id: parseInt(id) },
      data: {
        note,
        totalPaid: totalPaid ? parseFloat(totalPaid) : undefined,
        totalPayback: totalPayback ? parseFloat(totalPayback) : undefined
      },
      include: {
        ExchangeItems: {
          include: {
            oldProduct: true,
            newProduct: true
          }
        },
        Customers: true,
        Sales: true,
        Users: true
      }
    });

    // Transform the response
    const totalPaidNum = toNumber(updatedExchange.totalPaid);
    const totalPaybackNum = toNumber(updatedExchange.totalPayback);
    const netAmount = totalPaidNum - totalPaybackNum;

    const transformedExchange = {
      id: updatedExchange.id,
      exchange_number: `EXC-${updatedExchange.id.toString().padStart(3, '0')}`,
      original_invoice: `INV-${updatedExchange.sales_id.toString().padStart(3, '0')}`,
      customer_name: updatedExchange.Customers?.name || 'N/A',
      customer_phone: updatedExchange.Customers?.phone || '',
      customer_address: updatedExchange.Customers?.address || '',
      date: updatedExchange.Sales?.dueDate ? updatedExchange.Sales.dueDate.toISOString().split('T')[0] : new Date().toISOString().split('T')[0],
      total_paid: totalPaidNum,
      total_payback: totalPaybackNum,
      net_amount: netAmount,
      reason: updatedExchange.note,
      status: 'completed',
      items: updatedExchange.ExchangeItems.map(item => ({
        id: item.id,
        old_product_id: item.oldProduct_id,
        old_product_name: item.oldProduct?.name || 'Unknown Product',
        new_product_id: item.newProduct_id,
        new_product_name: item.newProduct?.name || 'Unknown Product',
        quantity: item.quantity,
        unit_price: toNumber(item.unitPrice),
        note: item.note
      })),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };

    res.json(transformedExchange);
  } catch (error) {
    console.error("Error updating exchange:", error);
    res.status(500).json({ message: "Error updating exchange" });
  }
};

// DELETE exchange
export const deleteExchange = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    // First delete related items
    await prisma.exchangesItems.deleteMany({
      where: { exchangeId: parseInt(id) }
    });

    // Then delete the exchange
    await prisma.exchanges.delete({
      where: { id: parseInt(id) }
    });

    res.json({ message: "Exchange deleted successfully" });
  } catch (error) {
    console.error("Error deleting exchange:", error);
    res.status(500).json({ message: "Error deleting exchange" });
  }
};