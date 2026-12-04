import { nextDocNumber } from "../../lib/docNumber";
import { AppError, badRequest, notFound } from "../../lib/errors";
import { prisma } from "../../lib/prisma";
import type { PartyCreate, PartyUpdate } from "../shared/party.schema";

export function listSuppliers() {
  return prisma.suppliers.findMany({ orderBy: { id: "asc" } });
}

export async function getSupplier(id: number) {
  const supplier = await prisma.suppliers.findUnique({ where: { id } });
  if (!supplier) throw notFound("Supplier not found");
  return supplier;
}

async function assertEmailFree(email: string | null | undefined, exceptId?: number) {
  if (!email) return;
  const existing = await prisma.suppliers.findFirst({
    where: { email: { equals: email, mode: "insensitive" }, ...(exceptId ? { NOT: { id: exceptId } } : {}) },
    select: { id: true },
  });
  if (existing) throw new AppError(409, "A supplier with this email already exists", "DUPLICATE");
}

export async function createSupplier(input: PartyCreate) {
  await assertEmailFree(input.email);
  return prisma.$transaction(async (tx) =>
    tx.suppliers.create({
      data: {
        suppId: await nextDocNumber("suppliers", tx),
        name: input.name,
        phone: input.phone,
        email: input.email ?? null,
        address: input.address ?? null,
      },
    }),
  );
}

export async function updateSupplier(id: number, input: PartyUpdate) {
  await getSupplier(id);
  await assertEmailFree(input.email, id);
  return prisma.suppliers.update({
    where: { id },
    data: {
      name: input.name,
      phone: input.phone,
      email: input.email,
      address: input.address,
    },
  });
}

/** Spec §4.3: delete is blocked while purchases (or received serials) reference the supplier. */
export async function deleteSupplier(id: number) {
  await getSupplier(id);
  const [purchase, purchaseReturn, serial] = await Promise.all([
    prisma.purchases.findFirst({ where: { supplier_id: id }, select: { id: true } }),
    prisma.purchasesReturn.findFirst({ where: { supplier_id: id }, select: { id: true } }),
    prisma.productSerials.findFirst({ where: { supplier_id: id }, select: { id: true } }),
  ]);
  if (purchase || purchaseReturn) throw badRequest("Cannot delete supplier with existing purchases");
  if (serial) throw badRequest("Cannot delete supplier: product serials were received from them");
  await prisma.suppliers.delete({ where: { id } });
}
