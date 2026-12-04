import { z } from "zod";

/** Shared request-part schemas. */

export const positiveId = z.coerce
  .number({ invalid_type_error: "id must be a number" })
  .int("id must be a whole number")
  .positive("id must be greater than 0");

export const idParams = z.object({ id: positiveId });
export type IdParams = z.infer<typeof idParams>;

/** Optional trimmed string; empty strings become undefined. */
export const optionalText = z
  .string()
  .trim()
  .optional()
  .nullable()
  .transform((value) => (value ? value : undefined));

/** For updates: a string sets it, "" or null clears it (null), leaving it out keeps it. */
export const clearableText = z
  .union([z.string().trim(), z.null()])
  .optional()
  .transform((value) => (value === undefined ? undefined : value || null));

/** Required trimmed string with a "{label} is required" message. */
export const requiredText = (label: string) =>
  z
    .string({ required_error: `${label} is required`, invalid_type_error: `${label} is required` })
    .trim()
    .min(1, `${label} is required`);

/** Money and counts arrive as numbers or numeric strings; amounts are whole taka. */
export const amount = (label: string) =>
  z.coerce
    .number({ invalid_type_error: `${label} must be a number` })
    .finite(`${label} must be a number`)
    .min(0, `${label} can't be negative`);

/** true / false, also accepting "true" / "false" strings (z.coerce.boolean treats "false" as true). */
export const boolish = z.preprocess(
  (value) => (value === "true" ? true : value === "false" ? false : value),
  z.boolean({ invalid_type_error: "Must be true or false" }),
);

/** Optional foreign key: "", null and 0 mean "none". */
export const optionalId = z.preprocess(
  (value) => (value === "" || value === 0 || value === "0" ? null : value),
  positiveId.nullable().optional(),
);

/** Page / pageSize query params with sensible bounds. */
export const paging = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(10),
});

export function pageMeta(page: number, limit: number, total: number) {
  return { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) };
}
