import type { Prisma } from "../../../generated/prisma";
import { applyStockEvent } from "../../inventory";
import { nextDocNumber } from "../../lib/docNumber";
import { badRequest, notFound } from "../../lib/errors";
import { prisma, type Db } from "../../lib/prisma";
import type { PurchaseReturnCreate, PurchaseReturnUpdate } from "./purchases.schema";

const returnDetail = {
  PurchasesReturnItems: {
    include: { Products: true, purchaseReturnItemSerials: { include: { ProductSerials: true } } },
  },
  Suppliers: true,
  Purchases: { select: { id: true, purchaseNo: true } },
} satisfies Prisma.PurchasesReturnInclude;

type ReturnRow = Prisma.PurchasesReturnGetPayload<{ include: typeof returnDetail }>;

/**
 * API shape for purchase returns (unchanged field names). return_number and
 * original_invoice now show the stored document numbers; they used to be
 * made up from row ids (e.g. "PRN-005" for a return stored as PRN-00012).
 */
export function toPurchaseReturnDto(r: ReturnRow, withSerials = false) {
  return {
    id: r.id,
    return_number: r.returnNo,
    original_invoice: r.Purchases?.purchaseNo ?? "",
    purchase_id: r.purchase_id,
    supplier_id: r.supplier_id,
    supplier_name: r.Suppliers?.name || "N/A",
    supplier_phone: r.Suppliers?.phone || "",
    supplier_address: r.Suppliers?.address || "",
    date: r.createdAt.toISOString().split("T")[0],
    total_amount: Number(r.totalPaid),
    reason: r.note,
    status: "completed",
    refund_method: "Credit Note",
    items: r.PurchasesReturnItems.map((item) => ({
      id: item.id,
      product_id: item.products_id,
      product_name: item.Products?.name || "Unknown Product",
      quantity: item.quantity,
      price: Number(item.unitPrice),
      return_reason: "Defective",
      ...(withSerials
        ? { serials: item.purchaseReturnItemSerials.map((s) => s.ProductSerials?.serial).filter(Boolean) }
        : {}),
    })),
    created_at: r.createdAt.toISOString(),
    updated_at: r.updatedAt.toISOString(),
  };
}

async function loadReturn(db: Db, id: number) {
  const r = await db.purchasesReturn.findUnique({ where: { id }, include: returnDetail });
  if (!r) throw notFound("Purchase return not found");
  return r;
}

export async function listPurchaseReturns() {
  const rows = await prisma.purchasesReturn.findMany({ include: returnDetail, orderBy: { id: "desc" } });
  return rows.map((r) => toPurchaseReturnDto(r));
}

export async function getPurchaseReturn(id: number) {
  return toPurchaseReturnDto(await loadReturn(prisma, id), true);
}

/**
 * Spec §6.7: returned goods leave stock (serials → Returned). Each product
 * must be on the purchase, and no more can be returned than was bought
 * minus earlier returns.
 */
export async function createPurchaseReturn(input: PurchaseReturnCreate, userId: number) {
  return prisma.$transaction(async (tx) => {
    const purchase = await tx.purchases.findUnique({
      where: { id: input.purchase_id },
      include: { PurchasesItems: { select: { product_id: true, quantity: true } } },
    });
    if (!purchase) throw badRequest(`Purchase with ID ${input.purchase_id} not found`);
    if (input.supplier_id && input.supplier_id !== purchase.supplier_id) {
      throw badRequest("The supplier doesn't match the purchase");
    }

    const bought = new Map<number, number>();
    for (const line of purchase.PurchasesItems) bought.set(line.product_id, (bought.get(line.product_id) ?? 0) + line.quantity);
    const earlier = await tx.purchasesReturnItems.groupBy({
      by: ["products_id"],
      where: { PurchasesReturn: { purchase_id: purchase.id } },
      _sum: { quantity: true },
    });
    const returned = new Map(earlier.map((r) => [r.products_id, r._sum.quantity ?? 0]));

    const created = await tx.purchasesReturn.create({
      data: {
        returnNo: await nextDocNumber("purchases_return", tx),
        purchase_id: purchase.id,
        supplier_id: purchase.supplier_id,
        user_id: userId,
        totalPaid: input.totalPaid,
        note: input.note || "No reason provided",
      },
    });

    for (const item of input.items) {
      const product = await tx.products.findUnique({ where: { id: item.product_id }, select: { id: true, name: true } });
      if (!product) throw badRequest(`Product ${item.product_id} not found`);
      const left = (bought.get(product.id) ?? 0) - (returned.get(product.id) ?? 0);
      if (!bought.has(product.id)) throw badRequest(`${product.name} is not on purchase ${purchase.purchaseNo}`);
      if (item.quantity > left) {
        throw badRequest(`Only ${left} of ${product.name} can still be returned on ${purchase.purchaseNo}`);
      }
      returned.set(product.id, (returned.get(product.id) ?? 0) + item.quantity);

      const unitPrice = item.price ?? item.unitPrice ?? 0;
      const line = await tx.purchasesReturnItems.create({
        data: { products_id: product.id, quantity: item.quantity, unitPrice, purchaseReturn_id: created.id },
      });
      // Serials received on this purchase (none for purchases made before serials were linked).
      const received = await tx.productSerials.findMany({
        where: { product_id: product.id, purchaseItemSerials: { some: { PurchasesItems: { purchase_id: purchase.id } } } },
        select: { serial: true, status: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      });
      let serials: string[] | undefined = item.serials.length ? item.serials : undefined;
      if (received.length > 0) {
        const fromPurchase = new Set(received.map((s) => s.serial));
        const foreign = serials?.find((s) => !fromPurchase.has(s));
        if (foreign) throw badRequest(`Serial ${foreign} wasn't received on ${purchase.purchaseNo}`);
        // No serials given: take this purchase's own Available serials, oldest first.
        serials ??= received.filter((s) => s.status === "Available").slice(0, item.quantity).map((s) => s.serial);
        if (serials.length < item.quantity) {
          throw badRequest(`Only ${serials.length} serial(s) of ${product.name} from ${purchase.purchaseNo} are still in stock`);
        }
      }
      const stock = await applyStockEvent(tx, "purchaseReturn", { productId: product.id, quantity: item.quantity, serials });
      for (const serial of stock.serials) {
        await tx.purchaseReturnItemSerials.create({
          data: { purchaseReturnItem_id: line.id, serial_id: serial.id, returnedPrice: unitPrice, returnedAt: new Date() },
        });
      }
    }

    return toPurchaseReturnDto(await loadReturn(tx, created.id));
  });
}

/** Spec §6.6/6.7 update: note and refund amount only; no stock change. */
export async function updatePurchaseReturn(id: number, input: PurchaseReturnUpdate) {
  await loadReturn(prisma, id);
  await prisma.purchasesReturn.update({
    where: { id },
    data: {
      ...(input.note ? { note: input.note } : {}),
      ...(input.totalPaid !== undefined ? { totalPaid: input.totalPaid } : {}),
    },
  });
  return toPurchaseReturnDto(await loadReturn(prisma, id));
}

/** Spec §6.7 delete: goods come back into stock (serials Returned → Available). */
export async function deletePurchaseReturn(id: number) {
  await prisma.$transaction(async (tx) => {
    const r = await tx.purchasesReturn.findUnique({
      where: { id },
      include: { PurchasesReturnItems: { include: { purchaseReturnItemSerials: { include: { ProductSerials: true } } } } },
    });
    if (!r) throw notFound("Purchase return not found");
    for (const item of r.PurchasesReturnItems) {
      const serials = item.purchaseReturnItemSerials.map((s) => s.ProductSerials.serial);
      await tx.purchaseReturnItemSerials.deleteMany({ where: { purchaseReturnItem_id: item.id } });
      await applyStockEvent(tx, "purchaseReturnDelete", {
        productId: item.products_id,
        quantity: serials.length || item.quantity,
        serials: serials.length ? serials : undefined,
      });
    }
    await tx.purchasesReturnItems.deleteMany({ where: { purchaseReturn_id: id } });
    await tx.purchasesReturn.delete({ where: { id } });
  });
}
