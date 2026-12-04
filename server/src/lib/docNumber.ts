import { prisma, type Db } from "./prisma";

/**
 * Human-readable document numbers (spec §4.2): SALE-00001, PUR-00042, …
 *
 * One DocumentCounters row per document type is incremented with a single
 * INSERT … ON CONFLICT DO UPDATE … RETURNING, which takes a row lock, so
 * concurrent requests can never receive the same number. On first use the
 * counter starts after the highest number already stored in the table, so
 * existing records keep their numbers.
 *
 * Inside a transaction, pass the transaction client: a rolled-back document
 * then also rolls back its number. Outside one, a failed insert leaves a gap
 * (never a duplicate).
 */

type DocType = {
  prefix: string;
  table: string;
  column: string;
};

export const DOC_TYPES = {
  users: { prefix: "USR", table: "Users", column: "userId" },
  customers: { prefix: "CUST", table: "Customers", column: "custId" },
  suppliers: { prefix: "SUP", table: "Suppliers", column: "suppId" },
  products: { prefix: "PRD", table: "Products", column: "productCode" },
  sales: { prefix: "SALE", table: "Sales", column: "saleNo" },
  sales_return: { prefix: "SRN", table: "SalesReturn", column: "returnNo" },
  purchases: { prefix: "PUR", table: "Purchases", column: "purchaseNo" },
  purchases_return: { prefix: "PRN", table: "PurchasesReturn", column: "returnNo" },
  exchanges: { prefix: "EXC", table: "Exchanges", column: "exchangeNo" },
  services: { prefix: "SRV", table: "Services", column: "serviceNo" },
  expenses: { prefix: "EXP", table: "Expenses", column: "expenseNo" },
} as const satisfies Record<string, DocType>;

export type DocKind = keyof typeof DOC_TYPES;

export function formatDocNumber(prefix: string, value: number): string {
  return `${prefix}-${String(value).padStart(5, "0")}`;
}

export function isDocKind(kind: string): kind is DocKind {
  return Object.prototype.hasOwnProperty.call(DOC_TYPES, kind);
}

/**
 * Atomically increment a counter and return its new value. `startAfterSql`
 * is a trusted SQL expression giving the value to start after on first use.
 */
export async function incrementCounter(
  db: Db,
  key: string,
  startAfterSql = "0",
): Promise<number> {
  const rows = await db.$queryRawUnsafe<{ value: number }[]>(
    `INSERT INTO "DocumentCounters" ("key", "value", "updatedAt")
     VALUES ($1, (${startAfterSql}) + 1, NOW())
     ON CONFLICT ("key") DO UPDATE
       SET "value" = "DocumentCounters"."value" + 1, "updatedAt" = NOW()
     RETURNING "value"`,
    key,
  );
  return Number(rows[0].value);
}

/** Next number for a document type, e.g. nextDocNumber("sales") → "SALE-00232". */
export async function nextDocNumber(kind: DocKind, db: Db = prisma): Promise<string> {
  const { prefix, table, column } = DOC_TYPES[kind];

  // Table and column names come from the fixed DOC_TYPES map above, never from input.
  const highestExisting = `SELECT COALESCE(MAX(CAST(substring("${column}" FROM '([0-9]+)$') AS INTEGER)), 0) FROM "${table}"`;
  const value = await incrementCounter(db, prefix, highestExisting);

  return formatDocNumber(prefix, value);
}
