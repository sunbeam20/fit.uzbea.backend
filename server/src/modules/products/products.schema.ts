import { z } from "zod";
import { amount, boolish, clearableText, optionalId, optionalText, positiveId, requiredText } from "../../lib/http";

const wholeAmount = (label: string) => amount(label).transform((value) => Math.round(value));

export const serialInput = z.object({
  serial: requiredText("Serial number"),
  purchasePrice: wholeAmount("Purchase price"),
  wholesalePrice: wholeAmount("Wholesale price"),
  retailPrice: wholeAmount("Retail price"),
  productType: z.enum(["New", "PreOwned"], {
    required_error: "Each serial must have a productType (New or PreOwned)",
    invalid_type_error: "Each serial must have a productType (New or PreOwned)",
  }),
  warranty: z.enum(["Yes", "No"]).optional(),
  supplier_id: optionalId,
});
export type SerialInput = z.infer<typeof serialInput>;

const quantity = z.coerce
  .number({ invalid_type_error: "Quantity must be a number" })
  .int("Quantity must be a whole number")
  .min(0, "Quantity can't be negative");

const retailPrice = z.coerce
  .number({ invalid_type_error: "Retail price must be a number" })
  .positive("Retail price must be greater than 0")
  .transform((value) => Math.round(value));

function checkSerialList(serials: SerialInput[] | undefined, ctx: z.RefinementCtx) {
  if (!serials) return;
  const seen = new Set<string>();
  for (const s of serials) {
    if (seen.has(s.serial)) {
      ctx.addIssue({ code: "custom", path: ["serials"], message: "Duplicate serial numbers found in the request" });
      return;
    }
    seen.add(s.serial);
  }
}

export const productCreate = z
  .object({
    name: requiredText("Name"),
    category_id: positiveId,
    specification: optionalText,
    description: optionalText,
    useIndividualSerials: boolish.default(false),
    quantity: quantity.optional(),
    retailPrice: retailPrice.optional().nullable(),
    supplier_id: optionalId,
    serials: z.array(serialInput).optional(),
  })
  .superRefine((input, ctx) => {
    if (input.useIndividualSerials) {
      if (!input.serials || input.serials.length === 0) {
        ctx.addIssue({ code: "custom", path: ["serials"], message: "At least one serial is required for serialized products" });
      }
      checkSerialList(input.serials, ctx);
    } else {
      // Spec §6.2: bulk products need a quantity (0 allowed) and a retail price.
      if (input.quantity === undefined) {
        ctx.addIssue({ code: "custom", path: ["quantity"], message: "Quantity is required for non-serialized products" });
      }
      if (input.retailPrice == null) {
        ctx.addIssue({ code: "custom", path: ["retailPrice"], message: "retailPrice is required for non-serialized products" });
      }
    }
  });
export type ProductCreate = z.infer<typeof productCreate>;

export const productUpdate = z
  .object({
    name: requiredText("Name").optional(),
    category_id: positiveId.optional(),
    specification: clearableText,
    description: clearableText,
    /** Active again, or Discontinued (Unavailable is what delete sets). */
    status: z.enum(["Active", "Unavailable", "Discontinued"]).optional(),
    useIndividualSerials: boolish.optional(),
    quantity: quantity.optional(),
    retailPrice: retailPrice.optional().nullable(),
    supplier_id: optionalId,
    serials: z.array(serialInput).optional(),
  })
  .superRefine((input, ctx) => checkSerialList(input.serials, ctx));
export type ProductUpdate = z.infer<typeof productUpdate>;

export const serialStatusBody = z.object({
  status: z.enum(["Available", "Sold", "Returned", "Unavailable", "InService", "Exchanged"], {
    errorMap: () => ({ message: "Status must be one of Available, Sold, Returned, Unavailable, InService, Exchanged" }),
  }),
});

export const searchQuery = z.object({ query: z.string().trim().optional().default("") });

export const serialsQuery = z.object({
  status: z.enum(["Available", "Sold", "Returned", "Unavailable", "InService", "Exchanged"]).optional(),
});

export const productIdParams = z.object({ productId: positiveId });
export const serialIdParams = z.object({ serialId: positiveId });
export const barcodeParams = z.object({ barcode: requiredText("Barcode") });
