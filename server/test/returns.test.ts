import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/prisma";
import * as exchanges from "../src/modules/returns/exchanges.service";
import { exchangeCreate, salesReturnCreate } from "../src/modules/returns/returns.schema";
import * as salesReturns from "../src/modules/returns/salesReturns.service";
import { saleCreate } from "../src/modules/sales/sales.schema";
import * as sales from "../src/modules/sales/sales.service";
import { serviceCreate, serviceUpdate } from "../src/modules/services/services.schema";
import * as services from "../src/modules/services/services.service";

let userId: number;
const made = { saleIds: [] as number[], productIds: [] as number[], categoryIds: [] as number[], serviceIds: [] as number[] };
const tag = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

beforeAll(async () => {
  userId = (await prisma.users.findFirstOrThrow({ select: { id: true } })).id;
});

afterEach(async () => {
  for (const id of made.serviceIds) await services.deleteService(id).catch(() => {});
  // Newest first: later sales may hold serials that earlier documents point at.
  for (const saleId of [...made.saleIds].reverse()) {
    for (const e of await prisma.exchanges.findMany({ where: { sales_id: saleId } })) await exchanges.deleteExchange(e.id).catch(() => {});
    for (const r of await prisma.salesReturn.findMany({ where: { sales_id: saleId } })) await salesReturns.deleteSalesReturn(r.id).catch(() => {});
    await sales.deleteSale(saleId).catch(() => {});
  }
  await prisma.productSerials.deleteMany({ where: { product_id: { in: made.productIds } } });
  await prisma.products.deleteMany({ where: { id: { in: made.productIds } } });
  await prisma.categories.deleteMany({ where: { id: { in: made.categoryIds } } });
  for (const key of Object.keys(made) as (keyof typeof made)[]) made[key] = [];
});
afterAll(() => prisma.$disconnect());

async function product(opts: { serials?: number; quantity?: number }) {
  const t = tag();
  const category = await prisma.categories.create({ data: { name: `test-ret-${t}` } });
  made.categoryIds.push(category.id);
  const serialized = opts.serials !== undefined;
  const p = await prisma.products.create({
    data: {
      productCode: `TEST-RET-${t}`,
      name: `Return test ${t}`,
      quantity: serialized ? opts.serials! : opts.quantity ?? 0,
      retailPrice: serialized ? null : 100,
      useIndividualSerials: serialized,
      category_id: category.id,
    },
  });
  made.productIds.push(p.id);
  const serials: string[] = [];
  for (let i = 1; i <= (opts.serials ?? 0); i++) {
    await prisma.productSerials.create({
      data: { serial: `RET-${t}-${i}`, product_id: p.id, purchasePrice: 1, wholesalePrice: 1, retailPrice: 100, createdAt: new Date(Date.now() - (10 - i) * 1000) },
    });
    serials.push(`RET-${t}-${i}`);
  }
  return { id: p.id, serials };
}

async function sell(items: { product_id: number; quantity: number; serials?: string[] }[], totalPaid: number) {
  const sale = await sales.createSale(
    saleCreate.parse({ items: items.map((i) => ({ ...i, unitPrice: 100 })), totalPaid }),
    userId,
  );
  made.saleIds.push(sale.id);
  return sale;
}

const qty = async (id: number) => (await prisma.products.findUniqueOrThrow({ where: { id } })).quantity;
const status = async (serial: string) => (await prisma.productSerials.findUniqueOrThrow({ where: { serial } })).status;
const saleRow = (id: number) => prisma.sales.findUniqueOrThrow({ where: { id } });

describe("sales returns (spec §6.6)", () => {
  it("walk-in sale: return restocks, lowers the sale, and delete undoes both", async () => {
    const p = await product({ quantity: 10 });
    const sale = await sell([{ product_id: p.id, quantity: 3 }], 300);
    expect(sale.customer_id).toBeNull();
    expect(await qty(p.id)).toBe(7);

    const r = await salesReturns.createSalesReturn(
      salesReturnCreate.parse({ sales_id: sale.id, total_payback: 100, items: [{ product_id: p.id, quantity: 1 }] }),
      userId,
    );
    expect(r.original_invoice).toBe(sale.saleNo);
    expect(await qty(p.id)).toBe(8);
    expect(await saleRow(sale.id)).toMatchObject({ totalAmount: 200, totalPaid: 200, status: "Completed" });

    await salesReturns.deleteSalesReturn(r.id);
    expect(await qty(p.id)).toBe(7);
    expect(await saleRow(sale.id)).toMatchObject({ totalAmount: 300, totalPaid: 300 });
  });

  it("refuses to return more than was sold, or another sale's serial", async () => {
    const p = await product({ serials: 3 });
    const sale = await sell([{ product_id: p.id, quantity: 1, serials: [p.serials[0]] }], 100);
    await expect(
      salesReturns.createSalesReturn(salesReturnCreate.parse({ sales_id: sale.id, items: [{ product_id: p.id, quantity: 2 }] }), userId),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      salesReturns.createSalesReturn(
        salesReturnCreate.parse({ sales_id: sale.id, items: [{ product_id: p.id, quantity: 1, serials: [p.serials[1]] }] }),
        userId,
      ),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("serialized return without serials takes this sale's serial and links it", async () => {
    const p = await product({ serials: 2 });
    const sale = await sell([{ product_id: p.id, quantity: 1, serials: [p.serials[1]] }], 100);
    const r = await salesReturns.createSalesReturn(
      salesReturnCreate.parse({ sales_id: sale.id, items: [{ product_id: p.id, quantity: 1 }] }),
      userId,
    );
    expect(r.items[0].serials).toEqual([p.serials[1]]);
    expect(await status(p.serials[1])).toBe("Available");
    expect(await qty(p.id)).toBe(2);
  });
});

describe("sales return rules added in phase 5", () => {
  it("a serial returned and resold can't come back against the first sale", async () => {
    const p = await product({ serials: 2 });
    const [a, b] = p.serials;
    const first = await sell([{ product_id: p.id, quantity: 2, serials: [a, b] }], 200);
    await salesReturns.createSalesReturn(
      salesReturnCreate.parse({ sales_id: first.id, items: [{ product_id: p.id, quantity: 1, serials: [a] }] }),
      userId,
    );
    await sell([{ product_id: p.id, quantity: 1, serials: [a] }], 100);
    // One unit is still returnable on the first sale, but serial A now belongs to the second sale.
    await expect(
      salesReturns.createSalesReturn(
        salesReturnCreate.parse({ sales_id: first.id, items: [{ product_id: p.id, quantity: 1, serials: [a] }] }),
        userId,
      ),
    ).rejects.toThrow(/sold on another sale/);
    // B is still with the first customer.
    await expect(
      salesReturns.createSalesReturn(
        salesReturnCreate.parse({ sales_id: first.id, items: [{ product_id: p.id, quantity: 1, serials: [b] }] }),
        userId,
      ),
    ).resolves.toMatchObject({ items: [{ serials: [b] }] });
  });

  it("changing the payback moves the sale's paid amount; delete still undoes everything", async () => {
    const p = await product({ quantity: 10 });
    const sale = await sell([{ product_id: p.id, quantity: 3 }], 300);
    const r = await salesReturns.createSalesReturn(
      salesReturnCreate.parse({ sales_id: sale.id, total_payback: 100, items: [{ product_id: p.id, quantity: 1 }] }),
      userId,
    );
    expect(await saleRow(sale.id)).toMatchObject({ totalAmount: 200, totalPaid: 200 });
    await salesReturns.updateSalesReturn(r.id, { total_payback: 50 });
    expect(await saleRow(sale.id)).toMatchObject({ totalAmount: 200, totalPaid: 250 });
    await salesReturns.deleteSalesReturn(r.id);
    expect(await saleRow(sale.id)).toMatchObject({ totalAmount: 300, totalPaid: 300 });
  });
});

describe("exchanges (spec §6.8)", () => {
  it("swaps serials, adjusts the sale, accepts zero money; delete undoes it", async () => {
    const p = await product({ serials: 2 });
    const sale = await sell([{ product_id: p.id, quantity: 1, serials: [p.serials[0]] }], 100);

    const e = await exchanges.createExchange(
      exchangeCreate.parse({
        sales_id: sale.id,
        totalPaid: 0,
        totalPayback: 0,
        items: [{ old_product_id: p.id, new_product_id: p.id, quantity: 1, unit_price: 100, old_serials: [p.serials[0]], new_serials: [p.serials[1]] }],
      }),
      userId,
    );
    expect(e.items[0]).toMatchObject({ old_serials: [p.serials[0]], new_serials: [p.serials[1]] });
    expect(await status(p.serials[0])).toBe("Exchanged");
    expect(await status(p.serials[1])).toBe("Sold");

    await exchanges.deleteExchange(e.id);
    expect(await status(p.serials[0])).toBe("Sold");
    expect(await status(p.serials[1])).toBe("Available");
    expect(await saleRow(sale.id)).toMatchObject({ totalAmount: 100, totalPaid: 100 });
  });

  it("accepts the legacy POS shape (old_items / new_items)", () => {
    const parsed = exchangeCreate.parse({
      sale_id: 5,
      total_paid: 0,
      total_payback: 0,
      old_items: [{ product_id: 1, quantity: 1, serials: ["A"] }],
      new_items: [{ product_id: 2, price: 50, serials: ["B"] }],
    });
    expect(parsed).toMatchObject({ sales_id: 5, items: [{ old_product_id: 1, new_product_id: 2, unit_price: 50, old_serials: ["A"], new_serials: ["B"] }] });
  });
});

describe("services (spec §6.9)", () => {
  it("takes a sold serial in, and completing returns it to Sold", async () => {
    const p = await product({ serials: 1 });
    await sell([{ product_id: p.id, quantity: 1, serials: [p.serials[0]] }], 100);

    const s = await services.createService(
      serviceCreate.parse({ service_product_name: "Laptop", service_description: "Screen", service_cost: 500, service_status: "Active", product_serials: [p.serials[0]] }),
    );
    made.serviceIds.push(s.id);
    expect(s.service_number).toMatch(/^SRV-\d{5,}$/);
    expect(await status(p.serials[0])).toBe("InService");

    await services.updateService(s.id, serviceUpdate.parse({ service_status: "Delivered" }));
    expect(await status(p.serials[0])).toBe("Sold");
  });

  it("an Available serial goes back to Available, and delete releases it too", async () => {
    const p = await product({ serials: 2 });
    const s = await services.createService(
      serviceCreate.parse({ service_product_name: "Spare", service_description: "Check", service_cost: 0, service_status: "Active", product_serials: [p.serials[0]] }),
    );
    expect(await status(p.serials[0])).toBe("InService");
    expect(await qty(p.id)).toBe(1);
    await services.deleteService(s.id);
    expect(await status(p.serials[0])).toBe("Available");
    expect(await qty(p.id)).toBe(2);
  });

  it("refuses an explicit serial that can't be serviced", async () => {
    const p = await product({ serials: 1 });
    await prisma.productSerials.update({ where: { serial: p.serials[0] }, data: { status: "Exchanged" } });
    await expect(
      services.createService(
        serviceCreate.parse({ service_product_name: "X", service_description: "Y", service_cost: 1, service_status: "Active", product_serials: [p.serials[0]] }),
      ),
    ).rejects.toMatchObject({ status: 409 });
  });
});
