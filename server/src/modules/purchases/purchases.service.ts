import type { Prisma } from "../../../generated/prisma";
import { receiveStock, reverseReceive, type NewSerial } from "../../inventory";
import { nextDocNumber } from "../../lib/docNumber";
import { AppError, badRequest, notFound } from "../../lib/errors";
import { prisma, type Db } from "../../lib/prisma";
import { userPublic } from "../../lib/selects";
import type { PurchaseCreate, PurchaseItemInput, PurchaseUpdate } from "./purchases.schema";

const purchaseDetail = {
  Suppliers: true,
  Users: userPublic,
  PurchasesItems: {
    include: {
      Products: true,
      // Which serials each line received (and where they are now).
      purchaseItemSerials: { include: { ProductSerials: { select: { id: true, serial: true, status: true } } } },
    },
  },
} satisfies Prisma.PurchasesInclude;

export function listPurchases(where: Prisma.PurchasesWhereInput = {}) {
  return prisma.purchases.findMany({ where, include: purchaseDetail, orderBy: { id: "desc" } });
}

export async function getPurchase(id: number) {
  const purchase = await prisma.purchases.findUnique({ where: { id }, include: purchaseDetail });
  if (!purchase) throw notFound("Purchase not found");
  return purchase;
}

async function assertSupplier(db: Db, supplierId: number) {
  const supplier = await db.suppliers.findUnique({ where: { id: supplierId }, select: { id: true } });
  if (!supplier) throw badRequest(`Supplier with ID ${supplierId} not found`);
}

/**
 * Book purchase lines: stock in, create serials (auto-generated as
 * {purchaseNo}-{productCode}-{i} when none are given, spec §5.3) and link them.
 */
async function addLines(
  tx: Prisma.TransactionClient,
  purchase: { id: number; purchaseNo: string; supplier_id: number },
  items: PurchaseItemInput[],
) {
  const lines = [];
  for (const item of items) {
    const product = await tx.products.findUnique({ where: { id: item.product_id } });
    if (!product) throw badRequest(`Product with ID ${item.product_id} not found`);

    const line = await tx.purchasesItems.create({
      data: { purchase_id: purchase.id, product_id: product.id, quantity: item.quantity, unitPrice: item.unitPrice },
      include: { Products: true },
    });

    let serials: NewSerial[] = [];
    if (product.useIndividualSerials) {
      const codes = item.serials.length
        ? item.serials
        : Array.from({ length: item.quantity }, (_, i) => `${purchase.purchaseNo}-${product.productCode}-${i + 1}`);
      if (codes.length !== item.quantity) {
        throw badRequest(`Product "${product.name}" requires ${item.quantity} serial(s), got ${codes.length}`);
      }
      const retailPrice = item.retailPrice ?? product.retailPrice ?? item.unitPrice;
      serials = codes.map((serial) => ({
        serial,
        purchasePrice: item.unitPrice,
        wholesalePrice: item.wholesalePrice ?? item.unitPrice,
        retailPrice,
        productType: "New",
        warranty: item.warranty ?? "No",
        supplierId: purchase.supplier_id,
      }));
    }

    const stock = await receiveStock(tx, product.id, item.quantity, serials);
    for (const serial of stock.serials) {
      await tx.purchaseItemSerials.create({
        data: { purchaseItem_id: line.id, serial_id: serial.id, purchasedPrice: item.unitPrice },
      });
    }
    lines.push(line);
  }
  return lines;
}

/** Undo every line of a purchase. Fails if stock or serials have moved on (sold, returned…). */
async function reverseLines(tx: Prisma.TransactionClient, purchaseId: number) {
  const lines = await tx.purchasesItems.findMany({
    where: { purchase_id: purchaseId },
    include: { purchaseItemSerials: true },
  });
  for (const line of lines) {
    const serialIds = line.purchaseItemSerials.map((link) => link.serial_id);
    await tx.purchaseItemSerials.deleteMany({ where: { purchaseItem_id: line.id } });
    await reverseReceive(tx, line.product_id, serialIds.length || line.quantity, serialIds);
  }
  await tx.purchasesItems.deleteMany({ where: { purchase_id: purchaseId } });
}

async function assertNoReturns(db: Db, purchaseId: number, action: string) {
  const returns = await db.purchasesReturn.count({ where: { purchase_id: purchaseId } });
  if (returns > 0) {
    throw new AppError(409, `This purchase has returns, so its ${action}. Delete the returns first.`, "HAS_DEPENDENTS");
  }
}

const sumLines = (items: PurchaseItemInput[]) => items.reduce((sum, i) => sum + i.quantity * i.unitPrice, 0);

export async function createPurchase(input: PurchaseCreate, userId: number) {
  return prisma.$transaction(async (tx) => {
    await assertSupplier(tx, input.supplier_id);
    const total = input.totalAmount ?? sumLines(input.items);
    if ((input.totalPaid ?? 0) > total) throw badRequest("Paid amount can't be more than the purchase total");
    const purchase = await tx.purchases.create({
      data: {
        purchaseNo: await nextDocNumber("purchases", tx),
        totalAmount: total,
        totalPaid: input.totalPaid ?? 0,
        dueDate: input.dueDate,
        note: input.note ?? "",
        supplier_id: input.supplier_id,
        user_id: userId,
      },
    });
    const items = await addLines(tx, purchase, input.items);
    return { purchase, items };
  });
}

/**
 * Spec §6.5 update: header fields and payment append. When items are sent the
 * old lines are reversed and the new ones booked (spec: "explicit
 * reverse + repost"), which is refused once stock has moved on.
 */
export async function updatePurchase(id: number, input: PurchaseUpdate) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.purchases.findUnique({ where: { id }, include: { PurchasesItems: true } });
    if (!existing) throw notFound("Purchase not found");
    if (input.supplier_id) await assertSupplier(tx, input.supplier_id);

    const nextTotal = input.totalAmount ?? existing.totalAmount;
    const nextPaid = input.totalPaid ?? existing.totalPaid;
    if (Number(nextPaid) > Number(nextTotal)) throw badRequest("Paid amount can't be more than the purchase total");

    let note = input.note !== undefined ? input.note ?? "" : existing.note;
    if (input.paymentAppend) note = existing.note ? `${existing.note}\n${input.paymentAppend}` : input.paymentAppend;

    const purchase = await tx.purchases.update({
      where: { id },
      data: {
        ...(input.totalAmount != null ? { totalAmount: input.totalAmount } : {}),
        ...(input.totalPaid != null ? { totalPaid: input.totalPaid } : {}),
        ...(input.dueDate ? { dueDate: input.dueDate } : {}),
        ...(input.supplier_id ? { supplier_id: input.supplier_id } : {}),
        note,
        updatedAt: new Date(),
      },
    });

    if (!input.items) return { purchase, items: existing.PurchasesItems };

    await assertNoReturns(tx, id, "items can't be changed");
    await reverseLines(tx, id);
    const items = await addLines(tx, purchase, input.items);
    return { purchase, items };
  });
}

/** Spec §6.5 delete: hard delete, reversing stock and removing the serials it created. */
export async function deletePurchase(id: number) {
  await prisma.$transaction(async (tx) => {
    const existing = await tx.purchases.findUnique({ where: { id }, select: { id: true } });
    if (!existing) throw notFound("Purchase not found");
    await assertNoReturns(tx, id, "it can't be deleted");
    await reverseLines(tx, id);
    await tx.purchases.delete({ where: { id } });
  });
}

/** Spec §4.3: due = totalAmount − totalPaid > 0 (purchases have no status). */
export async function duePurchases() {
  const purchases = await listPurchases();
  return purchases
    .map((p) => ({ ...p, dueAmount: Number(p.totalAmount) - Number(p.totalPaid) }))
    .filter((p) => p.dueAmount > 0);
}

export async function purchaseStatistics() {
  const [totalPurchases, sums, recentPurchases] = await Promise.all([
    prisma.purchases.count(),
    prisma.purchases.aggregate({ _sum: { totalAmount: true, totalPaid: true } }),
    prisma.purchases.findMany({ take: 5, orderBy: { id: "desc" }, include: { Suppliers: true } }),
  ]);
  const totalAmount = Number(sums._sum.totalAmount) || 0;
  const totalPaid = Number(sums._sum.totalPaid) || 0;
  return { totalPurchases, totalAmount, totalPaid, totalDue: totalAmount - totalPaid, recentPurchases };
}

export function searchPurchases(query: string) {
  const contains = { contains: query, mode: "insensitive" as const };
  return prisma.purchases.findMany({
    where: {
      OR: [
        { purchaseNo: contains },
        { Suppliers: { name: contains } },
        { Suppliers: { phone: { contains: query } } },
      ],
    },
    include: purchaseDetail,
    orderBy: { id: "desc" },
    take: 20,
  });
}
