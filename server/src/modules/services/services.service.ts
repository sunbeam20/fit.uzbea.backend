import type { Prisma } from "../../../generated/prisma";
import { releaseFromService, takeIntoService } from "../../inventory";
import { nextDocNumber } from "../../lib/docNumber";
import { badRequest, notFound } from "../../lib/errors";
import { prisma, type Db } from "../../lib/prisma";
import { isCompleted, type ServiceCreate, type ServiceUpdate } from "./services.schema";

const serviceDetail = {
  Customers: true,
  Users: { select: { id: true, name: true } },
  serviceSerials: { include: { ProductSerials: { select: { serial: true, status: true } } } },
} satisfies Prisma.ServicesInclude;

type ServiceRow = Prisma.ServicesGetPayload<{ include: typeof serviceDetail }>;

/**
 * API shape (field names unchanged). service_number is the stored number and
 * the dates are the ticket's own; they used to be made up from the row id and
 * today's date.
 */
export function toServiceDto(s: ServiceRow) {
  return {
    id: s.id,
    service_number: s.serviceNo,
    customer_name: s.Customers?.name || "Walk-in Customer",
    customer_phone: s.Customers?.phone || "",
    customer_address: s.Customers?.address || "",
    service_product_name: s.serviceProductName,
    service_description: s.serviceDescription,
    service_cost: Number(s.serviceCost),
    service_status: s.serviceStatus,
    assigned_technician: s.Users?.name || "Unassigned",
    technician_id: s.user_id,
    customer_id: s.customer_id,
    serials: s.serviceSerials.map((link) => ({ serial: link.ProductSerials.serial, status: link.ProductSerials.status })),
    date: s.createdAt.toISOString().split("T")[0],
    created_at: s.createdAt.toISOString(),
    updated_at: s.updatedAt.toISOString(),
  };
}

async function loadService(db: Db, id: number) {
  const s = await db.services.findUnique({ where: { id }, include: serviceDetail });
  if (!s) throw notFound("Service not found");
  return s;
}

async function assertParties(db: Db, customerId?: number | null, userId?: number | null) {
  if (customerId) {
    const c = await db.customers.findUnique({ where: { id: customerId }, select: { id: true } });
    if (!c) throw badRequest(`Customer with ID ${customerId} not found`);
  }
  if (userId) {
    const u = await db.users.findUnique({ where: { id: userId }, select: { id: true } });
    if (!u) throw badRequest(`Technician with ID ${userId} not found`);
  }
}

export async function listServices() {
  const rows = await prisma.services.findMany({ include: serviceDetail, orderBy: { id: "desc" } });
  return rows.map(toServiceDto);
}

export async function getService(id: number) {
  return toServiceDto(await loadService(prisma, id));
}

/**
 * Spec §6.9: serials taken in go InService and are linked to the ticket.
 * As before, the product name is also tried as a serial number (the UI types
 * the serial there); unknown serials are ignored, as they always were.
 */
export async function createService(input: ServiceCreate) {
  return prisma.$transaction(async (tx) => {
    await assertParties(tx, input.customer_id, input.user_id);
    const service = await tx.services.create({
      data: {
        serviceNo: await nextDocNumber("services", tx),
        serviceProductName: input.serviceProductName,
        serviceDescription: input.serviceDescription,
        serviceCost: input.serviceCost,
        serviceStatus: input.serviceStatus,
        customer_id: input.customer_id ?? null,
        user_id: input.user_id ?? null,
      },
    });

    const candidates = [...new Set([...input.serials, ...input.serviceProductName.split(/[\n,]+/).map((s) => s.trim())])].filter(Boolean);
    const explicit = new Set(input.serials);
    for (const serial of candidates) {
      // Serials sent explicitly must be in a status that can be serviced;
      // names that only might be serials are skipped when they can't.
      const taken = await takeIntoService(tx, serial).catch((error) => {
        if (explicit.has(serial)) throw error;
        return null;
      });
      if (!taken && explicit.has(serial)) {
        throw badRequest(`Serial ${serial} isn't in stock records, so it can't be taken in for service`);
      }
      if (taken) {
        await tx.serviceSerials.create({
          data: { service_id: service.id, serial_id: taken.id, previousStatus: taken.previousStatus },
        });
      }
    }

    // A ticket created already completed hands the serials straight back.
    if (isCompleted(input.serviceStatus)) await releaseAll(tx, service.id);
    return toServiceDto(await loadService(tx, service.id));
  });
}

/** Linked serials still InService go back to the status they had before. */
async function releaseAll(tx: Prisma.TransactionClient, serviceId: number) {
  const links = await tx.serviceSerials.findMany({ where: { service_id: serviceId } });
  for (const link of links) await releaseFromService(tx, link.serial_id, link.previousStatus);
}

/**
 * Spec §6.9: moving to a completed-like status returns the linked serials
 * (InService → their previous status, normally Sold). Tickets from before
 * serials were linked fall back to the old rule: serial numbers in the
 * product name go InService → Sold.
 */
export async function updateService(id: number, input: ServiceUpdate) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.services.findUnique({ where: { id }, include: { serviceSerials: true } });
    if (!existing) throw notFound("Service not found");
    await assertParties(tx, input.customer_id, input.user_id);

    const updated = await tx.services.update({
      where: { id },
      data: {
        serviceProductName: input.serviceProductName,
        serviceDescription: input.serviceDescription,
        ...(input.serviceCost != null ? { serviceCost: input.serviceCost } : {}),
        serviceStatus: input.serviceStatus,
        ...(input.customer_id !== undefined ? { customer_id: input.customer_id } : {}),
        ...(input.user_id !== undefined ? { user_id: input.user_id } : {}),
        updatedAt: new Date(),
      },
    });

    if (isCompleted(updated.serviceStatus) && !isCompleted(existing.serviceStatus)) {
      if (existing.serviceSerials.length > 0) {
        await releaseAll(tx, id);
      } else {
        for (const serial of updated.serviceProductName.split(/[\n,]+/).map((s) => s.trim()).filter(Boolean)) {
          const row = await tx.productSerials.findFirst({ where: { serial, status: "InService" }, select: { id: true } });
          if (row) await releaseFromService(tx, row.id, "Sold");
        }
      }
    }
    return toServiceDto(await loadService(tx, id));
  });
}

/** Delete hands back any serials still InService, then removes the ticket. */
export async function deleteService(id: number) {
  await prisma.$transaction(async (tx) => {
    const existing = await tx.services.findUnique({ where: { id }, select: { id: true } });
    if (!existing) throw notFound("Service not found");
    await releaseAll(tx, id);
    await tx.serviceSerials.deleteMany({ where: { service_id: id } });
    await tx.services.delete({ where: { id } });
  });
}
