import { describe, expect, it } from "vitest";
import { saleCreate, saleUpdate } from "../src/modules/sales/sales.schema";
import { lineTotal, saleStatus } from "../src/modules/sales/sales.service";

const item = (extra: Record<string, unknown> = {}) =>
  saleCreate.parse({ items: [{ product_id: 1, quantity: 2, unitPrice: 1500, ...extra }] }).items[0];

describe("sale rules (spec §6.3)", () => {
  it("status: paid ≥ amount is Completed, otherwise Pending", () => {
    expect(saleStatus(3000, 3000)).toBe("Completed");
    expect(saleStatus(3000, 3500)).toBe("Completed");
    expect(saleStatus(3000, 2999)).toBe("Pending");
  });

  it("status: Cancelled only when asked for, in any case", () => {
    expect(saleStatus(3000, 3000, "cancelled")).toBe("Cancelled");
    expect(saleStatus(3000, 0, "Cancelled")).toBe("Cancelled");
    expect(saleStatus(3000, 0, "Completed")).toBe("Pending");
  });

  it("line total = qty × unit price − discount, never negative", () => {
    expect(lineTotal(item())).toBe(3000);
    expect(lineTotal(item({ discount: 200 }))).toBe(2800);
    expect(lineTotal(item({ discount: { type: "percentage", value: 10 } }))).toBe(2700);
    expect(lineTotal(item({ discount: 99999 }))).toBe(0);
  });
});

describe("sale payload", () => {
  it("accepts payment_method and paymentMethod", () => {
    const base = { items: [{ product_id: 1, quantity: 1, unitPrice: 10 }] };
    expect(saleCreate.parse({ ...base, payment_method: "cash" }).paymentMethod).toBe("cash");
    expect(saleCreate.parse({ ...base, paymentMethod: "card" }).paymentMethod).toBe("card");
    expect(saleUpdate.parse({ payment_method: "mobile_banking" }).paymentMethod).toBe("mobile_banking");
  });

  it("rejects empty carts, zero quantities and negative prices", () => {
    expect(saleCreate.safeParse({ items: [] }).success).toBe(false);
    expect(saleCreate.safeParse({ items: [{ product_id: 1, quantity: 0, unitPrice: 10 }] }).success).toBe(false);
    expect(saleCreate.safeParse({ items: [{ product_id: 1, quantity: 1, unitPrice: -1 }] }).success).toBe(false);
  });

  it("walk-in: customer_id null or missing is allowed", () => {
    const base = { items: [{ product_id: 1, quantity: 1, unitPrice: 10 }] };
    expect(saleCreate.parse({ ...base, customer_id: null }).customer_id).toBeNull();
    expect(saleCreate.parse(base).customer_id).toBeUndefined();
  });

  it("accepts an order discount", () => {
    expect(saleCreate.parse({ items: [{ product_id: 1, quantity: 1, unitPrice: 10 }], orderDiscount: 5 }).orderDiscount).toBe(5);
    expect(saleCreate.safeParse({ items: [{ product_id: 1, quantity: 1, unitPrice: 10 }], orderDiscount: -1 }).success).toBe(false);
  });
});
