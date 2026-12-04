import { z } from "zod";
import { amount, optionalId, positiveId } from "../../lib/http";

const wholeAmount = (label: string) => amount(label).transform((value) => Math.round(value));
const serialStrings = z
  .array(z.union([z.string(), z.number()]))
  .optional()
  .transform((list) => (list ?? []).map((s) => String(s).trim()).filter(Boolean));
const quantity = z.coerce.number().int("Quantity must be a whole number").positive("Quantity must be greater than 0");

// ---- sales returns (spec §6.6) ----

export const salesReturnItem = z.object({
  product_id: positiveId,
  quantity,
  unitPrice: wholeAmount("Unit price").optional(),
  price: wholeAmount("Price").optional(),
  serials: serialStrings,
});

export const salesReturnCreate = z.object({
  sales_id: positiveId,
  customer_id: optionalId,
  total_payback: wholeAmount("Payback").default(0),
  note: z.string().trim().optional().nullable(),
  items: z.array(salesReturnItem, { required_error: "Items are required" }).min(1, "Add at least one item"),
});
export type SalesReturnCreate = z.infer<typeof salesReturnCreate>;

export const salesReturnUpdate = z.object({
  note: z.string().trim().optional().nullable(),
  total_payback: wholeAmount("Payback").optional(),
});
export type SalesReturnUpdate = z.infer<typeof salesReturnUpdate>;

// ---- exchanges (spec §6.8) ----

const exchangeItem = z.object({
  old_product_id: positiveId,
  new_product_id: positiveId,
  quantity: quantity.default(1),
  unit_price: wholeAmount("Unit price").default(0),
  note: z.string().optional().default(""),
  old_serials: serialStrings,
  new_serials: serialStrings,
  old_serial_ids: z.array(positiveId).optional().default([]),
  new_serial_ids: z.array(positiveId).optional().default([]),
});
export type ExchangeItemInput = z.infer<typeof exchangeItem>;

const pick = (...values: unknown[]) => values.find((v) => v !== undefined && v !== null);
const list = (value: unknown) => (Array.isArray(value) ? value : value != null && value !== "" ? [value] : []);

/** Accepts the spec shape (items[]), camel / snake aliases, and the legacy POS shape (old_items + new_items). */
function normalizeExchange(raw: unknown) {
  const body = (raw ?? {}) as Record<string, any>;
  let items = body.items;
  if (!Array.isArray(items) && Array.isArray(body.old_items)) {
    const olds: any[] = body.old_items;
    const news: any[] = Array.isArray(body.new_items) ? body.new_items : [];
    items = Array.from({ length: Math.max(olds.length, news.length || 1) }, (_, i) => {
      const o = olds[i] ?? olds[olds.length - 1];
      const n = news[i] ?? news[news.length - 1] ?? {};
      return {
        old_product_id: pick(o.product_id, o.old_product_id),
        new_product_id: pick(n.product_id, n.new_product_id, o.product_id),
        quantity: pick(o.quantity, o.exchangeQuantity, 1),
        unit_price: pick(n.price, n.unit_price, o.price, 0),
        note: o.note || body.note || "",
        old_serials: list(pick(o.serials, o.old_serials)),
        new_serials: list(pick(n.serials, n.new_serials)),
      };
    });
  }
  if (Array.isArray(items)) {
    items = items.map((item: any) => ({
      ...item,
      old_product_id: pick(item.old_product_id, item.oldProduct_id),
      new_product_id: pick(item.new_product_id, item.newProduct_id),
      unit_price: pick(item.unit_price, item.unitPrice),
      old_serials: list(pick(item.old_serials, item.old_serial)),
      new_serials: list(pick(item.new_serials, item.new_serial)),
      old_serial_ids: list(pick(item.old_serial_ids, item.old_serial_id)),
      new_serial_ids: list(pick(item.new_serial_ids, item.new_serial_id)),
    }));
  }
  return {
    sales_id: pick(body.sales_id, body.sale_id),
    customer_id: body.customer_id,
    totalPaid: pick(body.totalPaid, body.total_paid),
    totalPayback: pick(body.totalPayback, body.total_payback),
    note: pick(body.note, body.reason),
    items,
  };
}

export const exchangeCreate = z.preprocess(
  normalizeExchange,
  z.object({
    sales_id: positiveId,
    customer_id: optionalId,
    // Spec §6.8: 0 is a valid amount on either side.
    totalPaid: wholeAmount("Amount paid").default(0),
    totalPayback: wholeAmount("Payback").default(0),
    note: z.string().trim().optional().nullable(),
    items: z.array(exchangeItem, { required_error: "Items are required" }).min(1, "Add at least one item"),
  }),
);
export type ExchangeCreate = z.infer<typeof exchangeCreate>;

export const exchangeUpdate = z.object({
  note: z.string().trim().optional().nullable(),
  totalPaid: wholeAmount("Amount paid").optional(),
  totalPayback: wholeAmount("Payback").optional(),
});
export type ExchangeUpdate = z.infer<typeof exchangeUpdate>;
