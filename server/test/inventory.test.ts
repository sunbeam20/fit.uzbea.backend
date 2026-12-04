import { afterAll, describe, expect, it } from "vitest";
import { applyStockEvent, receiveStock, reverseReceive } from "../src/inventory";
import { AppError } from "../src/lib/errors";
import { prisma } from "../src/lib/prisma";
import {
  makeBulkProduct,
  makeSerialProduct,
  productQuantity,
  serialStatus,
  withRollback,
} from "./helpers";

afterAll(() => prisma.$disconnect());

describe("bulk products", () => {
  it("sale removes quantity and sale delete restores it", () =>
    withRollback(async (tx) => {
      const product = await makeBulkProduct(tx, 10);
      await applyStockEvent(tx, "sale", { productId: product.id, quantity: 3 });
      expect(await productQuantity(tx, product.id)).toBe(7);
      await applyStockEvent(tx, "saleDelete", { productId: product.id, quantity: 3 });
      expect(await productQuantity(tx, product.id)).toBe(10);
    }));

  it("refuses to sell more than is in stock", () =>
    withRollback(async (tx) => {
      const product = await makeBulkProduct(tx, 2);
      await expect(
        applyStockEvent(tx, "sale", { productId: product.id, quantity: 3 }),
      ).rejects.toMatchObject({ status: 409, code: "INSUFFICIENT_STOCK" });
      expect(await productQuantity(tx, product.id)).toBe(2);
    }));

  it("service events do not change bulk quantity", () =>
    withRollback(async (tx) => {
      const product = await makeBulkProduct(tx, 4);
      await applyStockEvent(tx, "serviceOpen", { productId: product.id, quantity: 1 });
      expect(await productQuantity(tx, product.id)).toBe(4);
    }));

  it("rejects zero and fractional quantities", () =>
    withRollback(async (tx) => {
      const product = await makeBulkProduct(tx, 4);
      await expect(applyStockEvent(tx, "sale", { productId: product.id, quantity: 0 })).rejects.toBeInstanceOf(AppError);
      await expect(applyStockEvent(tx, "sale", { productId: product.id, quantity: 1.5 })).rejects.toBeInstanceOf(AppError);
    }));

  it("receive and reverse receive", () =>
    withRollback(async (tx) => {
      const product = await makeBulkProduct(tx, 0);
      await receiveStock(tx, product.id, 5);
      expect(await productQuantity(tx, product.id)).toBe(5);
      await applyStockEvent(tx, "sale", { productId: product.id, quantity: 4 });
      await expect(reverseReceive(tx, product.id, 5)).rejects.toMatchObject({ code: "INSUFFICIENT_STOCK" });
    }));
});

describe("serialized products", () => {
  it("sale with explicit serials marks them Sold and syncs quantity", () =>
    withRollback(async (tx) => {
      const { product, serials } = await makeSerialProduct(tx, 3);
      const result = await applyStockEvent(tx, "sale", {
        productId: product.id,
        quantity: 1,
        serials: [serials[2]],
      });
      expect(result.serials.map((s) => s.serial)).toEqual([serials[2]]);
      expect(await serialStatus(tx, serials[2])).toBe("Sold");
      expect(await productQuantity(tx, product.id)).toBe(2);
    }));

  it("auto-picks the oldest Available serials", () =>
    withRollback(async (tx) => {
      const { product, serials } = await makeSerialProduct(tx, 3);
      const result = await applyStockEvent(tx, "sale", { productId: product.id, quantity: 2 });
      expect(result.serials.map((s) => s.serial)).toEqual([serials[0], serials[1]]);
      expect(await productQuantity(tx, product.id)).toBe(1);
    }));

  it("cannot sell the same serial twice", () =>
    withRollback(async (tx) => {
      const { product, serials } = await makeSerialProduct(tx, 2);
      await applyStockEvent(tx, "sale", { productId: product.id, quantity: 1, serials: [serials[0]] });
      await expect(
        applyStockEvent(tx, "sale", { productId: product.id, quantity: 1, serials: [serials[0]] }),
      ).rejects.toMatchObject({ status: 409, code: "SERIAL_STATUS" });
    }));

  it("rejects serial count mismatch, duplicates and foreign serials", () =>
    withRollback(async (tx) => {
      const a = await makeSerialProduct(tx, 2);
      const b = await makeSerialProduct(tx, 1);
      await expect(
        applyStockEvent(tx, "sale", { productId: a.product.id, quantity: 2, serials: [a.serials[0]] }),
      ).rejects.toMatchObject({ status: 400 });
      await expect(
        applyStockEvent(tx, "sale", { productId: a.product.id, quantity: 2, serials: [a.serials[0], a.serials[0]] }),
      ).rejects.toMatchObject({ status: 400 });
      await expect(
        applyStockEvent(tx, "sale", { productId: a.product.id, quantity: 1, serials: [b.serials[0]] }),
      ).rejects.toMatchObject({ status: 400 });
    }));

  it("follows the §5.2 serial lifecycle: sell → return → sell → service → complete", () =>
    withRollback(async (tx) => {
      const { product, serials } = await makeSerialProduct(tx, 1);
      const sn = serials[0];
      const one = { productId: product.id, quantity: 1, serials: [sn] };

      await applyStockEvent(tx, "sale", one);
      expect(await serialStatus(tx, sn)).toBe("Sold");
      await applyStockEvent(tx, "salesReturn", one);
      expect(await serialStatus(tx, sn)).toBe("Available");
      expect(await productQuantity(tx, product.id)).toBe(1);
      await applyStockEvent(tx, "sale", one);
      await applyStockEvent(tx, "serviceOpen", one);
      expect(await serialStatus(tx, sn)).toBe("InService");
      await applyStockEvent(tx, "serviceComplete", one);
      expect(await serialStatus(tx, sn)).toBe("Sold");
      expect(await productQuantity(tx, product.id)).toBe(0);
    }));

  it("exchange: old serial becomes Exchanged, new serial becomes Sold", () =>
    withRollback(async (tx) => {
      const { product, serials } = await makeSerialProduct(tx, 2);
      await applyStockEvent(tx, "sale", { productId: product.id, quantity: 1, serials: [serials[0]] });
      await applyStockEvent(tx, "exchangeIn", { productId: product.id, quantity: 1, serials: [serials[0]] });
      await applyStockEvent(tx, "exchangeOut", { productId: product.id, quantity: 1, serials: [serials[1]] });
      expect(await serialStatus(tx, serials[0])).toBe("Exchanged");
      expect(await serialStatus(tx, serials[1])).toBe("Sold");
      expect(await productQuantity(tx, product.id)).toBe(0);
    }));

  it("purchase return marks serials Returned and its delete restores them", () =>
    withRollback(async (tx) => {
      const { product, serials } = await makeSerialProduct(tx, 2);
      const one = { productId: product.id, quantity: 1, serials: [serials[1]] };
      await applyStockEvent(tx, "purchaseReturn", one);
      expect(await serialStatus(tx, serials[1])).toBe("Returned");
      expect(await productQuantity(tx, product.id)).toBe(1);
      await applyStockEvent(tx, "purchaseReturnDelete", one);
      expect(await serialStatus(tx, serials[1])).toBe("Available");
      expect(await productQuantity(tx, product.id)).toBe(2);
    }));

  it("receive creates Available serials; reverse refuses once one is sold", () =>
    withRollback(async (tx) => {
      const { product } = await makeSerialProduct(tx, 0);
      const tag = Date.now();
      const received = await receiveStock(tx, product.id, 2, [
        { serial: `RCV-${tag}-1`, purchasePrice: 1, wholesalePrice: 2, retailPrice: 3 },
        { serial: `RCV-${tag}-2`, purchasePrice: 1, wholesalePrice: 2, retailPrice: 3 },
      ]);
      expect(await productQuantity(tx, product.id)).toBe(2);
      await applyStockEvent(tx, "sale", { productId: product.id, quantity: 1, serials: [`RCV-${tag}-1`] });
      await expect(
        reverseReceive(tx, product.id, 2, received.serials.map((s) => s.id)),
      ).rejects.toMatchObject({ code: "SERIAL_STATUS" });
    }));

  it("receive rejects a serial that already exists", () =>
    withRollback(async (tx) => {
      const { product, serials } = await makeSerialProduct(tx, 1);
      await expect(
        receiveStock(tx, product.id, 1, [
          { serial: serials[0], purchasePrice: 1, wholesalePrice: 2, retailPrice: 3 },
        ]),
      ).rejects.toMatchObject({ code: "DUPLICATE_SERIAL" });
    }));
});

describe("concurrency", () => {
  it("two concurrent sales of the last serial: exactly one succeeds", async () => {
    // Real committed transactions; the fixture is removed afterwards.
    const tag = `${Date.now()}`;
    const category = await prisma.categories.create({ data: { name: `test-concurrency-${tag}` } });
    const product = await prisma.products.create({
      data: {
        productCode: `TEST-CONC-${tag}`,
        name: "Concurrency product",
        quantity: 1,
        useIndividualSerials: true,
        category_id: category.id,
      },
    });
    await prisma.productSerials.create({
      data: { serial: `CONC-${tag}`, product_id: product.id, purchasePrice: 1, wholesalePrice: 1, retailPrice: 1 },
    });

    try {
      const attempt = () =>
        prisma.$transaction((tx) => applyStockEvent(tx, "sale", { productId: product.id, quantity: 1 }));
      const results = await Promise.allSettled([attempt(), attempt()]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
      expect((await prisma.products.findUnique({ where: { id: product.id } }))?.quantity).toBe(0);
    } finally {
      await prisma.productSerials.deleteMany({ where: { product_id: product.id } });
      await prisma.products.delete({ where: { id: product.id } });
      await prisma.categories.delete({ where: { id: category.id } });
    }
  });
});
