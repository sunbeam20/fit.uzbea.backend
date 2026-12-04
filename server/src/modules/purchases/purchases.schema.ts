import { z } from "zod";
import { amount, optionalId, positiveId, requiredText } from "../../lib/http";

const wholeAmount = (label: string) => amount(label).transform((value) => Math.round(value));

const requiredDate = z.coerce.date({
  errorMap: () => ({ message: "Due date is required" }),
});

/**
 * Serials as an array of strings / { serial } objects, or a multiline or
 * comma / pipe separated string (spec §5.3). Empty means "auto-generate".
 */
const serialList = z
  .union([z.array(z.union([z.string(), z.object({ serial: z.string() }).passthrough()])), z.string(), z.null()])
  .optional()
  .transform((raw) => {
    if (!raw) return [] as string[];
    const list = typeof raw === "string" ? raw.split(/[\n,|]+/) : raw.map((s) => (typeof s === "string" ? s : s.serial));
    return list.map((s) => s.trim()).filter(Boolean);
  });

export const purchaseItem = z.object({
  product_id: positiveId,
  quantity: z.coerce.number().int("Quantity must be a whole number").positive("Quantity must be greater than 0"),
  unitPrice: wholeAmount("Unit price"),
  serials: serialList,
  retailPrice: wholeAmount("Retail price").optional(),
  wholesalePrice: wholeAmount("Wholesale price").optional(),
  warranty: z.enum(["Yes", "No"]).optional(),
});
export type PurchaseItemInput = z.infer<typeof purchaseItem>;

export const purchaseCreate = z.object({
  supplier_id: positiveId,
  items: z.array(purchaseItem, { required_error: "Items are required" }).min(1, "Add at least one item"),
  totalAmount: wholeAmount("Total amount").optional(),
  totalPaid: wholeAmount("Paid amount").optional(),
  dueDate: requiredDate,
  note: z.string().optional().nullable(),
});
export type PurchaseCreate = z.infer<typeof purchaseCreate>;

export const purchaseUpdate = z.object({
  supplier_id: optionalId,
  items: z.array(purchaseItem).min(1, "Add at least one item").optional(),
  totalAmount: wholeAmount("Total amount").optional().nullable(),
  totalPaid: wholeAmount("Paid amount").optional().nullable(),
  dueDate: z.coerce.date({ errorMap: () => ({ message: "Enter a valid due date" }) }).optional(),
  note: z.string().optional().nullable(),
  paymentAppend: z.string().trim().optional(),
});
export type PurchaseUpdate = z.infer<typeof purchaseUpdate>;

export const supplierParams = z.object({ supplierId: positiveId });
export const searchQuery = z.object({ query: requiredText("Search query") });

// ---- purchase returns ----

export const purchaseReturnItem = z.object({
  product_id: positiveId,
  quantity: z.coerce.number().int("Quantity must be a whole number").positive("Quantity must be greater than 0"),
  price: wholeAmount("Price").optional(),
  unitPrice: wholeAmount("Unit price").optional(),
  serials: z.array(z.string().trim()).optional().transform((list) => (list ?? []).filter(Boolean)),
});

export const purchaseReturnCreate = z
  .object({
    purchase_id: positiveId,
    supplier_id: optionalId,
    totalPaid: wholeAmount("Refund amount").optional(),
    total_payback: wholeAmount("Refund amount").optional(),
    note: z.string().trim().optional().nullable(),
    items: z.array(purchaseReturnItem, { required_error: "Items are required" }).min(1, "Add at least one item"),
  })
  .refine((v) => v.totalPaid !== undefined || v.total_payback !== undefined, {
    message: "Refund amount is required (0 is allowed)",
    path: ["totalPaid"],
  })
  .transform(({ total_payback, ...rest }) => ({ ...rest, totalPaid: rest.totalPaid ?? total_payback ?? 0 }));
export type PurchaseReturnCreate = z.infer<typeof purchaseReturnCreate>;

export const purchaseReturnUpdate = z.object({
  note: z.string().trim().optional().nullable(),
  totalPaid: wholeAmount("Refund amount").optional(),
});
export type PurchaseReturnUpdate = z.infer<typeof purchaseReturnUpdate>;
