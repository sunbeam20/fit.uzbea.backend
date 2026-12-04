import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/prisma";
import { makePeriod, pctChange, periodQuery, previousPeriod, seriesByDay } from "../src/modules/reports/period";
import { profitFor } from "../src/modules/reports/profit";
import { withRollback } from "./helpers";

afterAll(() => prisma.$disconnect());

describe("report periods (Asia/Dhaka days)", () => {
  it("covers whole Dhaka days, end exclusive", () => {
    const p = makePeriod("2030-01-15", "2030-01-16");
    expect(p.start.toISOString()).toBe("2030-01-14T18:00:00.000Z");
    expect(p.endExclusive.toISOString()).toBe("2030-01-16T18:00:00.000Z");
    expect(p.days).toBe(2);
    expect(p.dayKeys).toEqual(["2030-01-15", "2030-01-16"]);
  });

  it("previous period is the same length right before", () => {
    const prev = previousPeriod(makePeriod("2030-01-11", "2030-01-20"));
    expect([prev.from, prev.to, prev.days]).toEqual(["2030-01-01", "2030-01-10", 10]);
  });

  it("defaults to the last 30 days and rejects reversed ranges", () => {
    expect(periodQuery.parse({}).days).toBe(30);
    expect(periodQuery.safeParse({ from: "2030-02-01", to: "2030-01-01" }).success).toBe(false);
  });

  it("series fill empty days with 0", () => {
    const p = makePeriod("2030-01-01", "2030-01-03");
    const rows = [{ at: new Date("2030-01-02T10:00:00+06:00"), v: 5 }];
    expect(seriesByDay(p, rows, (r) => r.at, (r) => r.v).map((d) => d.value)).toEqual([0, 5, 0]);
  });

  it("percent change", () => {
    expect(pctChange(150, 100)).toBe(50);
    expect(pctChange(0, 0)).toBe(0);
    expect(pctChange(10, 0)).toBeNull();
  });
});

describe("profit (sales-cohort basis)", () => {
  it("nets returns, costs bulk at average purchase price and serials at their own cost", () =>
    withRollback(async (tx) => {
      const t = `${Date.now()}`;
      const at = new Date("2030-01-15T12:00:00+06:00");
      const user = await tx.users.findFirstOrThrow({ select: { id: true } });
      const category = await tx.categories.create({ data: { name: `test-report-${t}` } });
      const supplier = await tx.suppliers.create({ data: { suppId: `TEST-RSUP-${t}`, name: "Report supplier", phone: "0" } });
      const mk = (code: string, serial: boolean) =>
        tx.products.create({ data: { productCode: `TEST-R-${code}-${t}`, name: code, quantity: 100, retailPrice: 100, useIndividualSerials: serial, category_id: category.id } });
      const bulk = await mk("bulk", false);
      const serialized = await mk("serial", true);
      const neverBought = await mk("unknown", false);

      // Bulk bought 10 @ 40 and 10 @ 60 → average cost 50.
      const purchase = await tx.purchases.create({
        data: { purchaseNo: `TEST-RPUR-${t}`, totalAmount: 1000, totalPaid: 1000, dueDate: at, supplier_id: supplier.id, user_id: user.id },
      });
      await tx.purchasesItems.createMany({
        data: [
          { purchase_id: purchase.id, product_id: bulk.id, quantity: 10, unitPrice: 40 },
          { purchase_id: purchase.id, product_id: bulk.id, quantity: 10, unitPrice: 60 },
        ],
      });
      const unit = await tx.productSerials.create({
        data: { serial: `TEST-RSN-${t}`, product_id: serialized.id, status: "Sold", purchasePrice: 300, wholesalePrice: 400, retailPrice: 500 },
      });

      // Sale: 4 bulk @ 100 + 1 serial @ 500 + 2 never-bought @ 10 = 920; then 1 bulk returned → total 820.
      const sale = await tx.sales.create({
        data: { saleNo: `TEST-RSALE-${t}`, totalAmount: 820, totalPaid: 820, status: "Completed", user_id: user.id, createdAt: at },
      });
      await tx.salesItems.create({ data: { sales_id: sale.id, product_id: bulk.id, quantity: 4, unitPrice: 100 } });
      const serialLine = await tx.salesItems.create({ data: { sales_id: sale.id, product_id: serialized.id, quantity: 1, unitPrice: 500 } });
      await tx.salesItemSerials.create({ data: { salesItem_id: serialLine.id, serial_id: unit.id, soldPrice: 500 } });
      await tx.salesItems.create({ data: { sales_id: sale.id, product_id: neverBought.id, quantity: 2, unitPrice: 10 } });
      const ret = await tx.salesReturn.create({
        data: { returnNo: `TEST-RRET-${t}`, sales_id: sale.id, user_id: user.id, total_payback: 100, note: "test", createdAt: at },
      });
      await tx.salesReturnItems.create({ data: { salesReturn_id: ret.id, product_id: bulk.id, quantity: 1, unitPrice: 100 } });

      // A cancelled sale is left out entirely.
      await tx.sales.create({ data: { saleNo: `TEST-RCAN-${t}`, totalAmount: 999, totalPaid: 0, status: "Cancelled", user_id: user.id, createdAt: at } });
      await tx.expenses.create({ data: { expenseNo: `TEST-REXP-${t}`, title: "Rent", amount: 100, user_id: user.id, date: at } });

      const p = await profitFor(makePeriod("2030-01-15", "2030-01-15"), tx);
      expect(p.salesCount).toBe(1);
      expect(p.netSales).toBe(820);
      // Cost: 4 × 50 + 300 − 1 × 50 (returned) = 450; the never-bought units have no known cost.
      expect(p.costOfGoods).toBe(450);
      expect(p.unknownCostUnits).toBe(2);
      expect(p.grossProfit).toBe(370);
      expect(p.expenses).toBe(100);
      expect(p.netProfit).toBe(270);
      expect(p.byDay).toEqual([{ day: "2030-01-15", netSales: 820, revenue: 820, cost: 450, gross: 370 }]);
      expect(p.expensesByCategory).toEqual([{ category: "Rent", amount: 100 }]);
    }));
});
