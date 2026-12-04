import { prisma } from "../../lib/prisma";

/**
 * Per-product history rows for the product detail page. Serialized lines
 * expand to one row per serial. Shapes match the pre-redesign API.
 */

export async function salesHistory(productId: number) {
  const items = await prisma.salesItems.findMany({
    where: { product_id: productId },
    include: {
      Sales: { include: { Customers: true } },
      Products: true,
      salesItemSerials: { include: { ProductSerials: true } },
    },
    orderBy: { Sales: { createdAt: "desc" } },
  });
  return items.flatMap((item) => {
    const common = {
      date: item.Sales?.createdAt || new Date(),
      customer: item.Sales?.Customers?.name,
      invoiceNumber: item.Sales?.saleNo,
      documentId: item.sales_id,
      status: item.Sales?.status || "completed",
    };
    if (item.salesItemSerials.length > 0) {
      return item.salesItemSerials.map((s) => ({
        id: s.id,
        ...common,
        quantity: 1,
        price: s.soldPrice || item.unitPrice,
        total: Number(s.soldPrice || item.unitPrice),
        serial: s.ProductSerials?.serial,
      }));
    }
    return [{ id: item.id, ...common, quantity: item.quantity, price: item.unitPrice, total: item.quantity * Number(item.unitPrice) }];
  });
}

export async function purchaseHistory(productId: number) {
  const items = await prisma.purchasesItems.findMany({
    where: { product_id: productId },
    include: {
      Purchases: { include: { Suppliers: true } },
      Products: true,
      purchaseItemSerials: { include: { ProductSerials: true } },
    },
    orderBy: { Purchases: { createdAt: "desc" } },
  });
  return items.flatMap((item) => {
    const common = {
      date: item.Purchases?.createdAt || new Date(),
      supplier: item.Purchases?.Suppliers?.name,
      invoiceNumber: item.Purchases?.purchaseNo,
      documentId: item.purchase_id,
      status: "completed",
    };
    if (item.purchaseItemSerials.length > 0) {
      return item.purchaseItemSerials.map((s) => ({
        id: s.id,
        ...common,
        quantity: 1,
        price: s.purchasedPrice || item.unitPrice,
        total: Number(s.purchasedPrice || item.unitPrice),
        serial: s.ProductSerials?.serial,
      }));
    }
    return [{ id: item.id, ...common, quantity: item.quantity, price: item.unitPrice, total: item.quantity * Number(item.unitPrice) }];
  });
}

export async function salesReturnHistory(productId: number) {
  const items = await prisma.salesReturnItems.findMany({
    where: { product_id: productId },
    include: {
      SalesReturn: { include: { Customers: true } },
      Products: true,
      salesReturnItemSerials: { include: { ProductSerials: true } },
    },
    orderBy: { SalesReturn: { createdAt: "desc" } },
  });
  return items.flatMap((item) => {
    const common = {
      date: item.SalesReturn?.createdAt || new Date(),
      customer: item.SalesReturn?.Customers?.name,
      invoiceNumber: item.SalesReturn?.returnNo,
      documentId: item.salesReturn_id,
      status: "completed",
    };
    if (item.salesReturnItemSerials.length > 0) {
      return item.salesReturnItemSerials.map((s) => ({
        id: s.id,
        ...common,
        quantity: 1,
        price: s.returnedPrice || item.unitPrice,
        total: Number(s.returnedPrice || item.unitPrice),
        serial: s.ProductSerials?.serial,
      }));
    }
    return [{ id: item.id, ...common, quantity: item.quantity, price: item.unitPrice, total: item.quantity * Number(item.unitPrice) }];
  });
}

export async function exchangeHistory(productId: number) {
  const items = await prisma.exchangesItems.findMany({
    where: { OR: [{ oldProduct_id: productId }, { newProduct_id: productId }] },
    include: {
      Exchanges: { include: { Customers: true } },
      oldProduct: true,
      newProduct: true,
      exchangeItemSerials: { include: { OldProductSerials: true, NewProductSerials: true } },
    },
    orderBy: { Exchanges: { createdAt: "desc" } },
  });
  return items.flatMap((item) => {
    const isOldProduct = item.oldProduct_id === productId;
    const common = {
      date: item.Exchanges?.createdAt || new Date(),
      customer: item.Exchanges?.Customers?.name,
      invoiceNumber: item.Exchanges?.exchangeNo,
      documentId: item.exchangeId,
      status: "completed",
      isOldProduct,
      oldProductName: item.oldProduct?.name,
      newProductName: item.newProduct?.name,
    };
    if (item.exchangeItemSerials.length > 0) {
      return item.exchangeItemSerials.map((s) => ({
        id: s.id,
        ...common,
        quantity: 1,
        price: Number(s.exchangePrice || item.unitPrice),
        total: Number(s.exchangePrice || item.unitPrice),
        serial: (isOldProduct ? s.OldProductSerials : s.NewProductSerials)?.serial,
      }));
    }
    return [
      {
        id: item.id,
        ...common,
        quantity: item.quantity,
        price: Number(item.unitPrice),
        total: item.quantity * Number(item.unitPrice),
      },
    ];
  });
}
