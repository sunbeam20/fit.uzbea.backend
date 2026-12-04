import { Prisma } from "../generated/prisma";
import { prisma } from "../src/lib/prisma";

const ROLLBACK = Symbol("rollback");

/**
 * Run a test body inside a transaction that is always rolled back,
 * so tests never leave data behind in the database.
 */
export async function withRollback(
  fn: (tx: Prisma.TransactionClient) => Promise<void>,
): Promise<void> {
  try {
    await prisma.$transaction(
      async (tx) => {
        await fn(tx);
        throw ROLLBACK;
      },
      { timeout: 20_000 },
    );
  } catch (error) {
    if (error !== ROLLBACK) throw error;
  }
}

const unique = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

export async function makeCategory(tx: Prisma.TransactionClient) {
  return tx.categories.create({ data: { name: `test-category-${unique()}` } });
}

export async function makeBulkProduct(tx: Prisma.TransactionClient, quantity: number) {
  const category = await makeCategory(tx);
  return tx.products.create({
    data: {
      productCode: `TEST-${unique()}`,
      name: "Test bulk product",
      quantity,
      retailPrice: 100,
      useIndividualSerials: false,
      category_id: category.id,
    },
  });
}

/** A serialized product with `count` Available serials, created oldest first. */
export async function makeSerialProduct(tx: Prisma.TransactionClient, count: number) {
  const category = await makeCategory(tx);
  const product = await tx.products.create({
    data: {
      productCode: `TEST-${unique()}`,
      name: "Test serial product",
      quantity: count,
      useIndividualSerials: true,
      category_id: category.id,
    },
  });
  const tag = unique();
  const serials: string[] = [];
  for (let i = 1; i <= count; i++) {
    const serial = `SN-${tag}-${i}`;
    await tx.productSerials.create({
      data: {
        serial,
        product_id: product.id,
        purchasePrice: 50,
        wholesalePrice: 80,
        retailPrice: 100 + i,
        createdAt: new Date(Date.now() - (count - i) * 1000),
      },
    });
    serials.push(serial);
  }
  return { product, serials };
}

export async function serialStatus(tx: Prisma.TransactionClient, serial: string) {
  const row = await tx.productSerials.findUnique({ where: { serial }, select: { status: true } });
  return row?.status;
}

export async function productQuantity(tx: Prisma.TransactionClient, id: number) {
  const row = await tx.products.findUnique({ where: { id }, select: { quantity: true } });
  return row?.quantity;
}
