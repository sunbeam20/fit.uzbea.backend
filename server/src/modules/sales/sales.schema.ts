import { z } from "zod";
import { amount, optionalId, optionalText, positiveId, requiredText } from "../../lib/http";

const wholeAmount = (label: string) => amount(label).transform((value) => Math.round(value));

const dateString = z
  .union([z.string().trim(), z.null()])
  .optional()
  .transform((value, ctx) => {
    if (value === undefined) return undefined;
    if (!value) return null;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      ctx.addIssue({ code: "custom", message: "Enter a valid date" });
      return z.NEVER;
    }
    return date;
  });

/** Line discount: a number, or the older POS shape { type, value }. */
const lineDiscount = z
  .union([
    amount("Discount"),
    z.object({ type: z.enum(["fixed", "percentage"]).optional(), value: amount("Discount") }),
    z.null(),
  ])
  .optional();

export const saleItem = z.object({
  product_id: positiveId,
  quantity: z.coerce.number().int("Quantity must be a whole number").positive("Quantity must be greater than 0"),
  unitPrice: wholeAmount("Unit price"),
  discount: lineDiscount,
  serials: z.array(requiredText("Serial number")).optional(),
});
export type SaleItemInput = z.infer<typeof saleItem>;

/** payment_method (spec payload) and paymentMethod (older clients) are both accepted. */
function withPaymentMethod<T extends { payment_method?: string; paymentMethod?: string }>(input: T) {
  const { payment_method, paymentMethod, ...rest } = input;
  return { ...rest, paymentMethod: paymentMethod ?? payment_method };
}

export const saleCreate = z
  .object({
    customer_id: optionalId,
    items: z.array(saleItem, { required_error: "Items are required" }).min(1, "Add at least one item"),
    totalPaid: wholeAmount("Paid amount").optional(),
    totaldiscount: wholeAmount("Discount").optional(),
    discount: wholeAmount("Discount").optional(),
    /** Discount on the whole order, taken off after the line totals (spec §6.4). */
    orderDiscount: wholeAmount("Order discount").optional(),
    dueDate: dateString,
    payment_method: optionalText,
    paymentMethod: optionalText,
    note: optionalText,
  })
  .transform(withPaymentMethod);
export type SaleCreate = z.infer<typeof saleCreate>;

export const saleUpdate = z
  .object({
    totalPaid: wholeAmount("Paid amount").optional(),
    totalAmount: wholeAmount("Total amount").optional(),
    totaldiscount: wholeAmount("Discount").optional(),
    dueDate: dateString,
    customer_id: optionalId,
    user_id: optionalId,
    payment_method: optionalText,
    paymentMethod: optionalText,
    note: z.string().optional().nullable(),
    paymentAppend: optionalText,
    status: optionalText,
  })
  .transform(withPaymentMethod);
export type SaleUpdate = z.infer<typeof saleUpdate>;

export const searchQuery = z.object({
  query: requiredText("Search query"),
});

export const dateRangeQuery = z
  .object({
    startDate: z.coerce.date({ errorMap: () => ({ message: "Start date and end date are required" }) }),
    endDate: z.coerce.date({ errorMap: () => ({ message: "Start date and end date are required" }) }),
  })
  .refine((q) => q.startDate <= q.endDate, { message: "Start date must be before end date" });

export { positiveId };
