import type { Prisma } from "../../../generated/prisma";
import { nextDocNumber } from "../../lib/docNumber";
import { badRequest, notFound } from "../../lib/errors";
import { prisma } from "../../lib/prisma";
import type { PartyCreate, PartyUpdate } from "../shared/party.schema";

/** Relations returned with create / update (unchanged API shape). */
const withDocs = { Sales: true, SalesReturn: true, Exchanges: true, Services: true } as const;

export function listCustomers() {
  return prisma.customers.findMany({
    include: {
      Sales: { select: { id: true, totalAmount: true, totalPaid: true } },
      SalesReturn: { select: { id: true, total_payback: true } },
      Exchanges: { select: { id: true, totalPaid: true, totalPayback: true } },
      Services: { select: { id: true, serviceProductName: true, serviceCost: true, serviceStatus: true } },
    },
    orderBy: { name: "asc" },
  });
}

export async function getCustomer(id: number) {
  const byName = { select: { name: true } } as const;
  const customer = await prisma.customers.findUnique({
    where: { id },
    include: {
      Sales: {
        include: { SalesItems: { include: { Products: true } }, Users: { select: { name: true, email: true } } },
        orderBy: { id: "desc" },
      },
      SalesReturn: {
        include: { SalesReturnItems: { include: { Products: true } }, Users: byName },
        orderBy: { id: "desc" },
      },
      Exchanges: {
        include: { ExchangeItems: { include: { oldProduct: true, newProduct: true } }, Users: byName },
        orderBy: { id: "desc" },
      },
      Services: { include: { Users: byName }, orderBy: { id: "desc" } },
    },
  });
  if (!customer) throw notFound("Customer not found");
  return customer;
}

async function assertEmailFree(email: string | null | undefined, exceptId?: number) {
  if (!email) return;
  const existing = await prisma.customers.findFirst({
    where: { email: { equals: email, mode: "insensitive" }, ...(exceptId ? { NOT: { id: exceptId } } : {}) },
    select: { id: true },
  });
  if (existing) throw badRequest("Customer with this email already exists");
}

export async function createCustomer(input: PartyCreate) {
  await assertEmailFree(input.email);
  return prisma.$transaction(async (tx) =>
    tx.customers.create({
      data: {
        custId: await nextDocNumber("customers", tx),
        name: input.name,
        phone: input.phone,
        email: input.email ?? null,
        address: input.address ?? null,
      },
      include: withDocs,
    }),
  );
}

export async function updateCustomer(id: number, input: PartyUpdate) {
  const existing = await prisma.customers.findUnique({ where: { id }, select: { id: true } });
  if (!existing) throw notFound("Customer not found");
  await assertEmailFree(input.email, id);
  return prisma.customers.update({
    where: { id },
    data: { name: input.name, phone: input.phone, email: input.email, address: input.address },
    include: withDocs,
  });
}

/** Spec §4.3: blocked while sales, returns, exchanges or services reference the customer. */
export async function deleteCustomer(id: number) {
  const customer = await prisma.customers.findUnique({
    where: { id },
    select: { _count: { select: { Sales: true, SalesReturn: true, Exchanges: true, Services: true } } },
  });
  if (!customer) throw notFound("Customer not found");
  const c = customer._count;
  if (c.Sales + c.SalesReturn + c.Exchanges + c.Services > 0) {
    throw badRequest(
      "Cannot delete customer with existing sales, returns, exchanges, or services. Please delete related records first.",
    );
  }
  await prisma.customers.delete({ where: { id } });
}

function searchWhere(text: string): Prisma.CustomersWhereInput {
  return {
    OR: [
      { name: { contains: text, mode: "insensitive" } },
      { email: { contains: text, mode: "insensitive" } },
      { phone: { contains: text, mode: "insensitive" } },
      { custId: { contains: text, mode: "insensitive" } },
    ],
  };
}

/** Quick search for pickers: at most 10 matches; empty query returns []. */
export async function searchCustomers(query: string) {
  if (!query) return [];
  return prisma.customers.findMany({
    where: searchWhere(query),
    include: { Sales: { select: { id: true, totalAmount: true } } },
    orderBy: { name: "asc" },
    take: 10,
  });
}

export async function customerStats() {
  const [totalCustomers, customersWithSales, top] = await Promise.all([
    prisma.customers.count(),
    prisma.customers.count({ where: { Sales: { some: {} } } }),
    prisma.customers.findMany({
      include: { Sales: { select: { totalAmount: true } } },
      orderBy: { Sales: { _count: "desc" } },
      take: 10,
    }),
  ]);
  return {
    totalCustomers,
    customersWithSales,
    customersWithoutSales: totalCustomers - customersWithSales,
    topCustomers: top.map((customer) => ({
      id: customer.id,
      name: customer.name,
      totalSales: customer.Sales.length,
      totalRevenue: customer.Sales.reduce((sum, sale) => sum + Number(sale.totalAmount), 0),
    })),
  };
}

export async function customersPage(page: number, limit: number, search: string) {
  const where = search ? searchWhere(search) : {};
  const [customers, totalCount] = await Promise.all([
    prisma.customers.findMany({
      where,
      include: { _count: { select: { Sales: true, SalesReturn: true, Exchanges: true, Services: true } } },
      orderBy: { name: "asc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.customers.count({ where }),
  ]);
  const totalPages = Math.ceil(totalCount / limit);
  return {
    customers,
    totalCount,
    currentPage: page,
    totalPages,
    hasNext: page < totalPages,
    hasPrev: page > 1,
  };
}

