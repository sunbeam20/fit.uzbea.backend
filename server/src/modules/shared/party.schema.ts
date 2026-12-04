import { z } from "zod";
import { requiredText } from "../../lib/http";

/** Empty string or null means "no email"; otherwise it must look like one. */
const email = z
  .union([z.string().trim().email("Enter a valid email address"), z.literal(""), z.null()])
  .optional()
  .transform((value) => (value === undefined ? undefined : value || null));

const address = z
  .union([z.string().trim(), z.null()])
  .optional()
  .transform((value) => (value === undefined ? undefined : value || null));

/** Customers and suppliers (spec §4.3): name and phone required. */
export const partyCreate = z.object({
  name: requiredText("Name"),
  phone: requiredText("Phone"),
  email,
  address,
});

/** Update: only fields that are sent change. Send "" or null to clear email / address. */
export const partyUpdate = z.object({
  name: requiredText("Name").optional(),
  phone: requiredText("Phone").optional(),
  email,
  address,
});

export type PartyCreate = z.infer<typeof partyCreate>;
export type PartyUpdate = z.infer<typeof partyUpdate>;

export const partySearch = z.object({
  query: z.string().trim().optional().default(""),
});

export const partyPaging = z.object({
  page: z.coerce.number().int().min(1).catch(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).catch(10).default(10),
  search: z.string().trim().optional().default(""),
});
