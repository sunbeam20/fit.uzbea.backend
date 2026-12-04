import { Prisma, PrismaClient } from "../../generated/prisma";

/**
 * The one PrismaClient for the whole server. Every module imports this
 * instead of creating its own client (each client opens its own pool).
 */
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma = globalForPrisma.prisma ?? new PrismaClient();

if (process.env.NODE_ENV !== "production") {
  // Keep one client across ts-node / nodemon reloads.
  globalForPrisma.prisma = prisma;
}

/** A client or an open transaction — services accept either. */
export type Db = PrismaClient | Prisma.TransactionClient;
