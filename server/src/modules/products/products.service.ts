import { Prisma } from "../../../generated/prisma";
import {
  lockProduct,
  receiveStock,
  reconcileAllSerializedQuantities,
  syncSerializedProductQuantity,
} from "../../inventory";
import { nextDocNumber } from "../../lib/docNumber";
import { AppError, badRequest, notFound } from "../../lib/errors";
import { prisma, type Db } from "../../lib/prisma";
import type { ProductCreate, ProductUpdate, SerialInput } from "./products.schema";

const userSummary = { select: { id: true, name: true, email: true, userId: true } } as const;
const serialsWithSupplier = { include: { supplier: true } } as const;
const availableSerials = { where: { status: "Available" as const }, include: { supplier: true } } as const;

/** The product detail shape the API has always returned. */
function loadProduct(db: Db, id: number, withUpdater = true) {
  return db.products.findUnique({
    where: { id },
    include: {
      Categories: true,
      productSerials: serialsWithSupplier,
      creator: userSummary,
      ...(withUpdater ? { updater: userSummary } : {}),
    },
  });
}

export function listProducts() {
  return prisma.products.findMany({
    include: { Categories: true, productSerials: serialsWithSupplier },
    orderBy: { id: "asc" },
  });
}

export async function getProduct(id: number) {
  const product = await loadProduct(prisma, id);
  if (!product) throw notFound("Product not found");
  return product;
}

async function assertCategory(db: Db, categoryId: number) {
  const category = await db.categories.findUnique({ where: { id: categoryId }, select: { id: true } });
  if (!category) throw badRequest("Category not found");
}

/** Serial numbers are globally unique (spec §4.3). */
async function assertSerialsFree(db: Db, serials: string[], exceptProductId?: number) {
  if (serials.length === 0) return;
  const taken = await db.productSerials.findMany({
    where: {
      serial: { in: serials },
      ...(exceptProductId ? { product_id: { not: exceptProductId } } : {}),
    },
    select: { serial: true },
  });
  if (taken.length > 0) {
    const duplicates = taken.map((s) => s.serial);
    throw new AppError(
      400,
      exceptProductId
        ? "Some serial numbers already exist in other products"
        : "Some serial numbers already exist in the system",
      "DUPLICATE_SERIAL",
      undefined,
      { duplicates },
    );
  }
}

function toNewSerial(s: SerialInput, defaultSupplier: number | null | undefined) {
  return {
    serial: s.serial,
    purchasePrice: s.purchasePrice,
    wholesalePrice: s.wholesalePrice,
    retailPrice: s.retailPrice,
    productType: s.productType,
    warranty: s.warranty ?? "No",
    supplierId: s.supplier_id ?? defaultSupplier ?? null,
  } as const;
}

export async function createProduct(input: ProductCreate, userId: number | undefined) {
  return prisma.$transaction(async (tx) => {
    await assertCategory(tx, input.category_id);
    const serials = input.useIndividualSerials ? input.serials ?? [] : [];
    await assertSerialsFree(tx, serials.map((s) => s.serial));

    const product = await tx.products.create({
      data: {
        productCode: await nextDocNumber("products", tx),
        name: input.name,
        specification: input.specification,
        description: input.description,
        quantity: input.useIndividualSerials ? 0 : input.quantity ?? 0,
        retailPrice: input.useIndividualSerials ? null : input.retailPrice ?? null,
        useIndividualSerials: input.useIndividualSerials,
        status: "Active",
        category_id: input.category_id,
        created_by: userId,
        updated_by: userId,
      },
    });

    if (serials.length > 0) {
      // Initial stock: serials start Available and quantity syncs to their count.
      await receiveStock(tx, product.id, serials.length, serials.map((s) => toNewSerial(s, input.supplier_id)));
    }

    return loadProduct(tx, product.id, false);
  });
}

/** Serials that are on any document (sale, purchase, return, exchange) can't be deleted. */
async function serialsOnDocuments(db: Db, serialIds: number[]): Promise<Set<number>> {
  if (serialIds.length === 0) return new Set();
  const rows = await db.$queryRaw<{ id: number }[]>(Prisma.sql`
    SELECT s.id FROM "ProductSerials" s
     WHERE s.id IN (${Prisma.join(serialIds)})
       AND (EXISTS (SELECT 1 FROM "SalesItemSerials" x WHERE x.serial_id = s.id)
         OR EXISTS (SELECT 1 FROM "PurchaseItemSerials" x WHERE x.serial_id = s.id)
         OR EXISTS (SELECT 1 FROM "SalesReturnItemSerials" x WHERE x.serial_id = s.id)
         OR EXISTS (SELECT 1 FROM "PurchaseReturnItemSerials" x WHERE x.serial_id = s.id)
         OR EXISTS (SELECT 1 FROM "ExchangeItemSerials" x WHERE x.serial_id_old = s.id OR x.serial_id_new = s.id)
         OR EXISTS (SELECT 1 FROM "SalesReturnItems" x WHERE x."productSerialsId" = s.id))`);
  return new Set(rows.map((r) => r.id));
}

/** Delete serials, refusing any that are not Available or are on a document. */
async function removeSerials(db: Db, serials: { id: number; serial: string; status: string }[]) {
  const onDocs = await serialsOnDocuments(db, serials.map((s) => s.id));
  for (const s of serials) {
    if (s.status !== "Available") {
      throw new AppError(409, `Serial ${s.serial} is ${s.status} and can't be removed`, "SERIAL_IN_USE");
    }
    if (onDocs.has(s.id)) {
      throw new AppError(409, `Serial ${s.serial} is on purchase or sale records and can't be removed`, "SERIAL_IN_USE");
    }
  }
  if (serials.length) await db.productSerials.deleteMany({ where: { id: { in: serials.map((s) => s.id) } } });
}

/**
 * Bring a product's serial list in line with `incoming`: existing serials keep
 * their status and get new prices; new ones are added Available; serials left
 * out are removed only when that is safe. (The old API deleted and recreated
 * every serial, which broke links to sales and purchases.)
 */
async function syncSerialList(db: Db, productId: number, incoming: SerialInput[], defaultSupplier: number | null | undefined) {
  await assertSerialsFree(db, incoming.map((s) => s.serial), productId);

  const existing = await db.productSerials.findMany({
    where: { product_id: productId },
    select: { id: true, serial: true, status: true },
  });
  const existingBySerial = new Map(existing.map((s) => [s.serial, s]));
  const incomingSet = new Set(incoming.map((s) => s.serial));

  await removeSerials(db, existing.filter((s) => !incomingSet.has(s.serial)));

  for (const s of incoming) {
    const data = toNewSerial(s, defaultSupplier);
    const current = existingBySerial.get(s.serial);
    if (current) {
      await db.productSerials.update({
        where: { id: current.id },
        data: {
          purchasePrice: data.purchasePrice,
          wholesalePrice: data.wholesalePrice,
          retailPrice: data.retailPrice,
          productType: data.productType,
          warranty: data.warranty,
          supplier_id: data.supplierId,
        },
      });
    } else {
      await db.productSerials.create({
        data: {
          serial: data.serial,
          product_id: productId,
          status: "Available",
          purchasePrice: data.purchasePrice,
          wholesalePrice: data.wholesalePrice,
          retailPrice: data.retailPrice,
          productType: data.productType,
          warranty: data.warranty,
          supplier_id: data.supplierId,
        },
      });
    }
  }
}

export async function updateProduct(id: number, input: ProductUpdate, userId: number | undefined) {
  return prisma.$transaction(async (tx) => {
    const existing = await lockProduct(tx, id);
    if (input.category_id) await assertCategory(tx, input.category_id);

    const nextUsesSerials = input.useIndividualSerials ?? existing.useIndividualSerials;

    if (nextUsesSerials && input.serials) {
      await syncSerialList(tx, id, input.serials, input.supplier_id);
    } else if (nextUsesSerials && !existing.useIndividualSerials) {
      throw badRequest("Serials array is required for serialized products");
    } else if (!nextUsesSerials && existing.useIndividualSerials) {
      // Switching to bulk: only possible while every serial can be removed.
      const all = await tx.productSerials.findMany({
        where: { product_id: id },
        select: { id: true, serial: true, status: true },
      });
      await removeSerials(tx, all);
    }

    await tx.products.update({
      where: { id },
      data: {
        name: input.name,
        specification: input.specification,
        description: input.description,
        category_id: input.category_id,
        useIndividualSerials: input.useIndividualSerials,
        status: input.status,
        ...(nextUsesSerials
          ? { retailPrice: null }
          : {
              ...(input.retailPrice != null ? { retailPrice: input.retailPrice } : {}),
              ...(input.quantity !== undefined
                ? { quantity: input.quantity }
                : existing.useIndividualSerials
                  ? { quantity: 0 }
                  : {}),
            }),
        updated_by: userId,
        updatedAt: new Date(),
      },
    });

    if (nextUsesSerials) await syncSerializedProductQuantity(tx, id);
    return loadProduct(tx, id);
  });
}

/** Spec §6.2: delete is a soft delete to Unavailable. */
export async function deleteProduct(id: number, userId: number | undefined) {
  const product = await prisma.products.findUnique({ where: { id }, select: { id: true } });
  if (!product) throw notFound("Product not found");
  await prisma.products.update({
    where: { id },
    data: { status: "Unavailable", updated_by: userId ?? null, updatedAt: new Date() },
  });
}

export async function listSerials(productId: number, status?: string) {
  const serials = await prisma.productSerials.findMany({
    where: { product_id: productId, ...(status ? { status: status as any } : {}) },
    orderBy: { createdAt: "desc" },
    include: {
      supplier: true,
      SalesItemSerials: { include: { SalesItems: { include: { Sales: { include: { Customers: true } } } } } },
    },
  });
  return serials.map((serial) => {
    const sale = serial.SalesItemSerials[0]?.SalesItems?.Sales;
    return {
      ...serial,
      saleInfo: sale
        ? {
            saleId: sale.id,
            saleNo: sale.saleNo,
            customerName: sale.Customers?.name,
            saleDate: sale.createdAt,
            soldPrice: serial.SalesItemSerials[0]?.soldPrice,
          }
        : null,
    };
  });
}

/** Manual status correction by inventory staff; quantity re-syncs afterwards. */
export async function setSerialStatus(serialId: number, status: string) {
  return prisma.$transaction(async (tx) => {
    const serial = await tx.productSerials.findUnique({ where: { id: serialId }, select: { product_id: true } });
    if (!serial) throw notFound("Serial not found");
    await lockProduct(tx, serial.product_id);
    const updated = await tx.productSerials.update({ where: { id: serialId }, data: { status: status as any } });
    await syncSerializedProductQuantity(tx, updated.product_id);
    return updated;
  });
}

export async function reconcile() {
  return prisma.$transaction((tx) => reconcileAllSerializedQuantities(tx));
}

/** Product search for POS / pickers (name, spec, code, serial); 20 results max. */
export async function searchProducts(query: string) {
  if (!query) return [];
  const contains = { contains: query, mode: "insensitive" as const };
  return prisma.products.findMany({
    where: {
      OR: [
        { name: contains },
        { specification: contains },
        { productCode: contains },
        { productSerials: { some: { serial: contains } } },
      ],
    },
    include: { Categories: true, productSerials: availableSerials },
    orderBy: { name: "asc" },
    take: 20,
  });
}

/** Spec §6.2 POS catalog: Active products with stock. */
export function posProducts() {
  return prisma.products.findMany({
    where: { quantity: { gt: 0 }, status: "Active" },
    include: { Categories: true, productSerials: availableSerials },
    orderBy: { id: "desc" },
    take: 30,
  });
}

/** Spec §5.3 barcode: an Available serial of an Active product, or a product code. */
export async function scanBarcode(barcode: string) {
  const serial = await prisma.productSerials.findFirst({
    where: { serial: barcode, status: "Available", Products: { status: "Active" } },
    include: {
      Products: { include: { Categories: true, productSerials: { where: { status: "Available" } } } },
    },
  });
  if (serial?.Products) return serial.Products;

  const product = await prisma.products.findFirst({
    where: { status: "Active", productCode: barcode },
    include: { Categories: true, productSerials: availableSerials },
  });
  if (!product) {
    throw new AppError(404, "Product not found or unavailable", "NOT_FOUND", undefined, { barcode });
  }
  return product;
}
