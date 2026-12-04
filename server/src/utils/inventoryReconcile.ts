import { Prisma, PrismaClient } from "../../generated/prisma";

type DbClient = PrismaClient | Prisma.TransactionClient;

/**
 * For serialized products, Products.quantity must equal the count of
 * Available serials. Call after any serial status or stock mutation.
 */
export async function syncSerializedProductQuantity(
  db: DbClient,
  productId: number,
): Promise<number | null> {
  const id = Number(productId);
  if (!Number.isFinite(id) || id <= 0) return null;

  const product = await db.products.findUnique({
    where: { id },
    select: { id: true, useIndividualSerials: true },
  });

  if (!product?.useIndividualSerials) return null;

  const available = await db.productSerials.count({
    where: { product_id: id, status: "Available" },
  });

  await db.products.update({
    where: { id },
    data: { quantity: available, updatedAt: new Date() },
  });

  return available;
}

export async function syncSerializedProducts(
  db: DbClient,
  productIds: Iterable<number | string | null | undefined>,
): Promise<void> {
  const unique = [
    ...new Set(
      [...productIds]
        .map((id) => Number(id))
        .filter((id) => Number.isFinite(id) && id > 0),
    ),
  ];

  for (const id of unique) {
    await syncSerializedProductQuantity(db, id);
  }
}

export async function reconcileAllSerializedQuantities(db: DbClient) {
  const products = await db.products.findMany({
    where: { useIndividualSerials: true },
    select: { id: true, name: true, quantity: true },
  });

  const changes: Array<{
    id: number;
    name: string;
    before: number;
    after: number;
  }> = [];

  for (const product of products) {
    const after = await syncSerializedProductQuantity(db, product.id);
    if (after != null && after !== product.quantity) {
      changes.push({
        id: product.id,
        name: product.name,
        before: product.quantity,
        after,
      });
    }
  }

  return { checked: products.length, fixed: changes.length, changes };
}
