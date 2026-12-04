import { z } from "zod";
import { amount, optionalId } from "../../lib/http";

/** Spec §4.1: a status that means the ticket is done (case-insensitive). */
export const COMPLETED_STATUSES = new Set(["completed", "complete", "done", "delivered", "closed"]);
export const isCompleted = (status: string | null | undefined) => COMPLETED_STATUSES.has(String(status ?? "").trim().toLowerCase());

const pick = (...values: unknown[]) => values.find((v) => v !== undefined);

/** Serials from product_serials (array of strings / { serial }) or product_serial (comma / newline list). */
function serialList(body: Record<string, any>): string[] {
  const raw = [...(Array.isArray(body.product_serials) ? body.product_serials : []), body.product_serial];
  const list = raw.flatMap((s: unknown) =>
    typeof s === "string" ? s.split(/[\n,]+/) : s && typeof s === "object" && "serial" in s ? [String((s as any).serial)] : [],
  );
  return [...new Set(list.map((s) => s.trim()).filter(Boolean))];
}

/** Accept camelCase (spec) and snake_case (current UI) field names. */
function normalize(raw: unknown) {
  const body = (raw ?? {}) as Record<string, any>;
  return {
    serviceProductName: pick(body.serviceProductName, body.service_product_name),
    serviceDescription: pick(body.serviceDescription, body.service_description),
    serviceCost: pick(body.serviceCost, body.service_cost),
    serviceStatus: pick(body.serviceStatus, body.service_status),
    customer_id: body.customer_id,
    user_id: pick(body.user_id, body.technician_id),
    serials: serialList(body),
  };
}

const text = (label: string) => z.string({ required_error: `${label} is required` }).trim().min(1, `${label} is required`);
const cost = amount("Service cost").transform((value) => Math.round(value));

export const serviceCreate = z.preprocess(
  normalize,
  z.object({
    serviceProductName: text("Product / service name"),
    serviceDescription: text("Description"),
    serviceCost: cost,
    serviceStatus: text("Status"),
    customer_id: optionalId,
    user_id: optionalId,
    serials: z.array(z.string()),
  }),
);
export type ServiceCreate = z.infer<typeof serviceCreate>;

export const serviceUpdate = z.preprocess(
  normalize,
  z.object({
    serviceProductName: text("Product / service name").optional(),
    serviceDescription: text("Description").optional(),
    serviceCost: cost.optional().nullable(),
    serviceStatus: text("Status").optional(),
    customer_id: optionalId,
    user_id: optionalId,
    serials: z.array(z.string()),
  }),
);
export type ServiceUpdate = z.infer<typeof serviceUpdate>;
