import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { applyStockEvent } from "../src/inventory";
import { prisma } from "../src/lib/prisma";
import * as returns from "../src/modules/purchases/purchaseReturns.service";
import { purchaseCreate, purchaseReturnCreate, purchaseUpdate } from "../src/modules/purchases/purchases.schema";
import * as purchases from "../src/modules/purchases/purchases.service";

// Purchase services commit their own transactions; fixtures are cleaned up after each test.
let userId: number;
const cleanup = { purchaseIds: [] as number[], productIds: [] as number[], categoryIds: [] as number[], supplierIds: [] as number[] };
const tag = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

beforeAll(async () => {
  const user = await prisma.users.findFirst({ select: { id: true } });
  if (!user) throw new Error("Tests need at least one user in the database");
  userId = user.id;
});

afterEach(async () => {
  for (const id of cleanup.purchaseIds) {
    const rs = await prisma.purchasesReturn.findMany({ where: { purchase_id: id }, select: { id: true } });
    for (const r of rs) await returns.deletePurchaseReturn(r.id).catch(() => {});
    await purchases.deletePurchase(id).catch(() => {});
  }
  await prisma.purchaseItemSerials.deleteMany({ where: { ProductSerials: { product_id: { in: cleanup.productIds } } } });
  await prisma.purchasesItems.deleteMany({ where: { product_id: { in: cleanup.productIds } } });
  await prisma.purchases.deleteMany({ where: { id: { in: cleanup.purchaseIds } } });
  await prisma.productSerials.deleteMany({ where: { product_id: { in: cleanup.productIds } } });
  await prisma.products.deleteMany({ where: { id: { in: cleanup.productIds } } });
  await prisma.categories.deleteMany({ where: { id: { in: cleanup.categoryIds } } });
  await prisma.suppliers.deleteMany({ where: { id: { in: cleanup.supplierIds } } });
  for (const key of Object.keys(cleanup) as (keyof typeof cleanup)[]) cleanup[key] = [];
});
afterAll(() => prisma.$disconnect());

async function fixtures(useIndividualSerials: boolean) {
  const t = tag();
  const category = await prisma.categories.create({ data: { name: `test-pur-${t}` } });
  const supplier = await prisma.suppliers.create({ data: { suppId: `TEST-SUP-${t}`, name: "Test supplier", phone: "0" } });
  const product = await prisma.products.create({
    data: { productCode: `TEST-PUR-${t}`, name: "Purchase test product", quantity: 0, retailPrice: 100, useIndividualSerials, category_id: category.id },
  });
  cleanup.categoryIds.push(category.id);
  cleanup.supplierIds.push(supplier.id);
  cleanup.productIds.push(product.id);
  return { product, supplier, t };
}

const qty = async (id: number) => (await prisma.products.findUnique({ where: { id } }))!.quantity;

async function buy(supplierId: number, productId: number, quantity: number, serials?: string[]) {
  const { purchase } = await purchases.createPurchase(
    purchaseCreate.parse({ supplier_id: supplierId, dueDate: "2026-12-31", items: [{ product_id: productId, quantity, unitPrice: 40, serials }] }),
    userId,
  );
  cleanup.purchaseIds.push(purchase.id);
  return purchase;
}

describe("purchases", () => {
  it("requires a due date", () => {
    expect(purchaseCreate.safeParse({ supplier_id: 1, items: [{ product_id: 1, quantity: 1, unitPrice: 1 }] }).success).toBe(false);
  });

  it("serialized purchase auto-generates serials; delete removes them and the stock", async () => {
    const { product, supplier } = await fixtures(true);
    const purchase = await buy(supplier.id, product.id, 2);
    const serials = await prisma.productSerials.findMany({ where: { product_id: product.id } });
    expect(serials.map((s) => s.serial).sort()).toEqual(
      [`${purchase.purchaseNo}-${product.productCode}-1`, `${purchase.purchaseNo}-${product.productCode}-2`],
    );
    expect(await qty(product.id)).toBe(2);

    await purchases.deletePurchase(purchase.id);
    expect(await prisma.productSerials.count({ where: { product_id: product.id } })).toBe(0);
    expect(await qty(product.id)).toBe(0);
  });

  it("delete is refused once a received serial has been sold", async () => {
    const { product, supplier, t } = await fixtures(true);
    const purchase = await buy(supplier.id, product.id, 1, [`SOLD-${t}`]);
    await prisma.$transaction((tx) => applyStockEvent(tx, "sale", { productId: product.id, quantity: 1, serials: [`SOLD-${t}`] }));
    await expect(purchases.deletePurchase(purchase.id)).rejects.toMatchObject({ status: 409 });
    expect(await prisma.purchases.count({ where: { id: purchase.id } })).toBe(1);
    // Let cleanup delete it.
    await prisma.productSerials.update({ where: { serial: `SOLD-${t}` }, data: { status: "Available" } });
  });

  it("changing bulk items reverses the old lines and books the new ones", async () => {
    const { product, supplier } = await fixtures(false);
    const purchase = await buy(supplier.id, product.id, 5);
    expect(await qty(product.id)).toBe(5);
    await purchases.updatePurchase(
      purchase.id,
      purchaseUpdate.parse({ items: [{ product_id: product.id, quantity: 3, unitPrice: 40 }] }),
    );
    expect(await qty(product.id)).toBe(3);
  });
});

describe("purchase returns", () => {
  it("returns stock, refuses over-returns and restores on delete", async () => {
    const { product, supplier } = await fixtures(false);
    const purchase = await buy(supplier.id, product.id, 5);

    const r = await returns.createPurchaseReturn(
      purchaseReturnCreate.parse({ purchase_id: purchase.id, totalPaid: 0, items: [{ product_id: product.id, quantity: 2 }] }),
      userId,
    );
    expect(await qty(product.id)).toBe(3);
    expect(r.return_number).toMatch(/^PRN-\d{5,}$/);
    expect(r.original_invoice).toBe(purchase.purchaseNo);

    await expect(
      returns.createPurchaseReturn(
        purchaseReturnCreate.parse({ purchase_id: purchase.id, totalPaid: 0, items: [{ product_id: product.id, quantity: 4 }] }),
        userId,
      ),
    ).rejects.toMatchObject({ status: 400 });

    await expect(purchases.deletePurchase(purchase.id)).rejects.toMatchObject({ status: 409 });
    await returns.deletePurchaseReturn(r.id);
    expect(await qty(product.id)).toBe(5);
  });

  it("serialized return marks serials Returned", async () => {
    const { product, supplier, t } = await fixtures(true);
    const purchase = await buy(supplier.id, product.id, 2, [`R-${t}-1`, `R-${t}-2`]);
    await returns.createPurchaseReturn(
      purchaseReturnCreate.parse({ purchase_id: purchase.id, totalPaid: 0, items: [{ product_id: product.id, quantity: 1, serials: [`R-${t}-2`] }] }),
      userId,
    );
    expect((await prisma.productSerials.findUnique({ where: { serial: `R-${t}-2` } }))?.status).toBe("Returned");
    expect(await qty(product.id)).toBe(1);
  });
});
