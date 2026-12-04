import { afterAll, afterEach, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/prisma";
import * as products from "../src/modules/products/products.service";
import { productCreate, productUpdate } from "../src/modules/products/products.schema";

// Product services run their own transactions, so these tests commit real rows
// and remove them afterwards.
const created: { productIds: number[]; categoryIds: number[] } = { productIds: [], categoryIds: [] };

afterEach(async () => {
  await prisma.productSerials.deleteMany({ where: { product_id: { in: created.productIds } } });
  await prisma.products.deleteMany({ where: { id: { in: created.productIds } } });
  await prisma.categories.deleteMany({ where: { id: { in: created.categoryIds } } });
  created.productIds = [];
  created.categoryIds = [];
});
afterAll(() => prisma.$disconnect());

const tag = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const serial = (s: string, retailPrice = 100) => ({
  serial: s,
  purchasePrice: 50,
  wholesalePrice: 80,
  retailPrice,
  productType: "New" as const,
});

async function category() {
  const c = await prisma.categories.create({ data: { name: `test-products-${tag()}` } });
  created.categoryIds.push(c.id);
  return c.id;
}

async function serialProduct(serials: string[]) {
  const input = productCreate.parse({
    name: "Serial test product",
    category_id: await category(),
    useIndividualSerials: true,
    serials: serials.map((s) => serial(s)),
  });
  const product = await products.createProduct(input, undefined);
  created.productIds.push(product!.id);
  return product!;
}

describe("product schema", () => {
  it("allows a bulk product with quantity 0 (spec §6.2)", () => {
    expect(productCreate.safeParse({ name: "X", category_id: 1, quantity: 0, retailPrice: 10 }).success).toBe(true);
  });

  it("requires retail price for bulk and serials for serialized products", () => {
    expect(productCreate.safeParse({ name: "X", category_id: 1, quantity: 1 }).success).toBe(false);
    expect(productCreate.safeParse({ name: "X", category_id: 1, useIndividualSerials: true, serials: [] }).success).toBe(false);
  });

  it('treats the string "false" as false', () => {
    const parsed = productUpdate.parse({ useIndividualSerials: "false" });
    expect(parsed.useIndividualSerials).toBe(false);
  });

  it("rejects duplicate serials in one request", () => {
    const result = productCreate.safeParse({
      name: "X",
      category_id: 1,
      useIndividualSerials: true,
      serials: [serial("A"), serial("A")],
    });
    expect(result.success).toBe(false);
  });
});

describe("product serial list update", () => {
  it("create sets quantity to the serial count", async () => {
    const t = tag();
    const product = await serialProduct([`P-${t}-1`, `P-${t}-2`]);
    expect(product.quantity).toBe(2);
    expect(product.productSerials.every((s) => s.status === "Available")).toBe(true);
  });

  it("keeps existing serials and their status, updates prices, adds new ones", async () => {
    const t = tag();
    const product = await serialProduct([`P-${t}-1`, `P-${t}-2`]);
    await prisma.productSerials.update({ where: { serial: `P-${t}-1` }, data: { status: "Sold" } });

    const updated = await products.updateProduct(
      product.id,
      productUpdate.parse({
        useIndividualSerials: true,
        serials: [serial(`P-${t}-1`, 999), serial(`P-${t}-2`), serial(`P-${t}-3`)],
      }),
      undefined,
    );

    const bySerial = new Map(updated!.productSerials.map((s) => [s.serial, s]));
    expect(bySerial.get(`P-${t}-1`)?.status).toBe("Sold");
    expect(bySerial.get(`P-${t}-1`)?.retailPrice).toBe(999);
    expect(bySerial.get(`P-${t}-3`)?.status).toBe("Available");
    expect(updated!.quantity).toBe(2);
  });

  it("refuses to remove a serial that is not Available", async () => {
    const t = tag();
    const product = await serialProduct([`P-${t}-1`, `P-${t}-2`]);
    await prisma.productSerials.update({ where: { serial: `P-${t}-1` }, data: { status: "Sold" } });

    await expect(
      products.updateProduct(product.id, productUpdate.parse({ useIndividualSerials: true, serials: [serial(`P-${t}-2`)] }), undefined),
    ).rejects.toMatchObject({ status: 409, code: "SERIAL_IN_USE" });
    expect(await prisma.productSerials.count({ where: { product_id: product.id } })).toBe(2);
  });

  it("removes an Available serial left out of the list", async () => {
    const t = tag();
    const product = await serialProduct([`P-${t}-1`, `P-${t}-2`]);
    const updated = await products.updateProduct(
      product.id,
      productUpdate.parse({ useIndividualSerials: true, serials: [serial(`P-${t}-2`)] }),
      undefined,
    );
    expect(updated!.productSerials.map((s) => s.serial)).toEqual([`P-${t}-2`]);
    expect(updated!.quantity).toBe(1);
  });

  it("refuses a serial that belongs to another product", async () => {
    const t = tag();
    await serialProduct([`P-${t}-A`]);
    const other = await serialProduct([`P-${t}-B`]);
    await expect(
      products.updateProduct(other.id, productUpdate.parse({ useIndividualSerials: true, serials: [serial(`P-${t}-A`)] }), undefined),
    ).rejects.toMatchObject({ status: 400, extra: { duplicates: [`P-${t}-A`] } });
  });
});
