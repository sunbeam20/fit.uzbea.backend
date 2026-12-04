import { Prisma, type ProductType, type SerialStatus, type Warranty } from "../../generated/prisma";
import { AppError, badRequest, notFound } from "../lib/errors";
import type { Db } from "../lib/prisma";
import { syncSerializedProductQuantity } from "./reconcile";
import { STOCK_EVENTS, type StockEventName } from "./stockEvents";

/**
 * The one place stock changes. Callers pass their open transaction so the
 * document (sale, return, …) and its stock change commit or fail together.
 */

export type LockedProduct = {
  id: number;
  name: string;
  quantity: number;
  useIndividualSerials: boolean;
  status: string;
};

export type StockChange = {
  productId: number;
  quantity: number;
  /** Exact serial strings. Omit to auto-pick the oldest serials in an allowed status. */
  serials?: string[];
};

export type StockResult = {
  product: LockedProduct;
  /** Serial rows that changed status (empty for bulk products). */
  serials: { id: number; serial: string; retailPrice: number }[];
};

export const insufficientStock = (name: string, available: number, requested: number) =>
  new AppError(
    409,
    `Not enough stock for ${name}: ${available} available, ${requested} requested`,
    "INSUFFICIENT_STOCK",
  );

/** Lock the product row for the rest of the transaction and return it. */
export async function lockProduct(db: Db, productId: number): Promise<LockedProduct> {
  const rows = await db.$queryRaw<LockedProduct[]>(Prisma.sql`
    SELECT id, name, quantity, "useIndividualSerials", status::text AS status
      FROM "Products" WHERE id = ${productId} FOR UPDATE`);
  if (!rows[0]) throw notFound(`Product ${productId} not found`);
  return rows[0];
}

function assertQuantity(quantity: number) {
  if (!Number.isInteger(quantity) || quantity <= 0) {
    throw badRequest("Quantity must be a whole number greater than 0");
  }
}

function assertNoDuplicates(serials: string[]) {
  const seen = new Set<string>();
  for (const serial of serials) {
    if (seen.has(serial)) throw badRequest(`Serial ${serial} is listed more than once`);
    seen.add(serial);
  }
}

/**
 * Apply one §5.2 stock event to one product.
 * Bulk products: adjusts quantity (never below 0).
 * Serialized products: moves exactly `quantity` serials between statuses,
 * then re-syncs quantity to the Available count.
 */
export async function applyStockEvent(
  db: Db,
  eventName: StockEventName,
  change: StockChange,
): Promise<StockResult> {
  const event = STOCK_EVENTS[eventName];
  assertQuantity(change.quantity);
  const product = await lockProduct(db, change.productId);

  if (!product.useIndividualSerials) {
    if (event.bulk !== 0) {
      const delta = event.bulk * change.quantity;
      if (product.quantity + delta < 0) {
        throw insufficientStock(product.name, product.quantity, change.quantity);
      }
      await db.products.update({
        where: { id: product.id },
        data: { quantity: { increment: delta }, updatedAt: new Date() },
      });
      product.quantity += delta;
    }
    return { product, serials: [] };
  }

  const from = event.serial.from as readonly SerialStatus[];
  let rows: { id: number; serial: string; retailPrice: number }[];

  if (change.serials && change.serials.length > 0) {
    if (change.serials.length !== change.quantity) {
      throw badRequest(
        `${product.name}: quantity is ${change.quantity} but ${change.serials.length} serials were given`,
      );
    }
    assertNoDuplicates(change.serials);
    rows = await db.$queryRaw<typeof rows>(Prisma.sql`
      SELECT id, serial, "retailPrice", status::text AS status, product_id
        FROM "ProductSerials"
       WHERE serial IN (${Prisma.join(change.serials)})
       FOR UPDATE`);
    const bySerial = new Map(rows.map((row: any) => [row.serial, row]));
    for (const serial of change.serials) {
      const row: any = bySerial.get(serial);
      if (!row) throw badRequest(`Serial ${serial} does not exist`);
      if (row.product_id !== product.id) {
        throw badRequest(`Serial ${serial} does not belong to ${product.name}`);
      }
      if (!from.includes(row.status)) {
        throw new AppError(
          409,
          `Serial ${serial} is ${row.status}; ${event.label.toLowerCase()} needs it to be ${from.join(" or ")}`,
          "SERIAL_STATUS",
        );
      }
    }
  } else {
    // Oldest first (spec §5.3). SKIP LOCKED lets a concurrent request take the next ones.
    rows = await db.$queryRaw<typeof rows>(Prisma.sql`
      SELECT id, serial, "retailPrice"
        FROM "ProductSerials"
       WHERE product_id = ${product.id}
         AND status::text IN (${Prisma.join(from as SerialStatus[])})
       ORDER BY "createdAt" ASC, id ASC
       LIMIT ${change.quantity}
       FOR UPDATE SKIP LOCKED`);
    if (rows.length < change.quantity) {
      throw insufficientStock(product.name, rows.length, change.quantity);
    }
  }

  await db.productSerials.updateMany({
    where: { id: { in: rows.map((row) => row.id) } },
    data: { status: event.serial.to },
  });
  product.quantity = (await syncSerializedProductQuantity(db, product.id)) ?? product.quantity;

  return {
    product,
    serials: rows.map(({ id, serial, retailPrice }) => ({ id, serial, retailPrice })),
  };
}

export type NewSerial = {
  serial: string;
  purchasePrice: number;
  wholesalePrice: number;
  retailPrice: number;
  productType?: ProductType;
  warranty?: Warranty;
  supplierId?: number | null;
};

/**
 * Purchase receive (spec §5.2): bulk products gain `quantity`; serialized
 * products get new Available serials and re-sync quantity.
 */
export async function receiveStock(
  db: Db,
  productId: number,
  quantity: number,
  serials: NewSerial[] = [],
): Promise<StockResult> {
  assertQuantity(quantity);
  const product = await lockProduct(db, productId);

  if (!product.useIndividualSerials) {
    await db.products.update({
      where: { id: product.id },
      data: { quantity: { increment: quantity }, updatedAt: new Date() },
    });
    product.quantity += quantity;
    return { product, serials: [] };
  }

  if (serials.length !== quantity) {
    throw badRequest(`${product.name}: quantity is ${quantity} but ${serials.length} serials were given`);
  }
  assertNoDuplicates(serials.map((s) => s.serial));

  const existing = await db.productSerials.findMany({
    where: { serial: { in: serials.map((s) => s.serial) } },
    select: { serial: true },
  });
  if (existing.length > 0) {
    throw new AppError(409, `Serial ${existing[0].serial} already exists`, "DUPLICATE_SERIAL");
  }

  const created = [];
  for (const s of serials) {
    created.push(
      await db.productSerials.create({
        data: {
          serial: s.serial,
          product_id: product.id,
          status: "Available",
          purchasePrice: s.purchasePrice,
          wholesalePrice: s.wholesalePrice,
          retailPrice: s.retailPrice,
          productType: s.productType ?? "New",
          warranty: s.warranty ?? "No",
          supplier_id: s.supplierId ?? null,
        },
        select: { id: true, serial: true, retailPrice: true },
      }),
    );
  }
  product.quantity = (await syncSerializedProductQuantity(db, product.id)) ?? product.quantity;
  return { product, serials: created };
}

/**
 * Undo a purchase receive. Bulk: removes `quantity` (fails if already sold).
 * Serialized: deletes the given serials, which must all still be Available.
 */
export async function reverseReceive(
  db: Db,
  productId: number,
  quantity: number,
  serialIds: number[] = [],
): Promise<StockResult> {
  assertQuantity(quantity);
  const product = await lockProduct(db, productId);

  if (!product.useIndividualSerials) {
    if (product.quantity < quantity) {
      throw insufficientStock(product.name, product.quantity, quantity);
    }
    await db.products.update({
      where: { id: product.id },
      data: { quantity: { decrement: quantity }, updatedAt: new Date() },
    });
    product.quantity -= quantity;
    return { product, serials: [] };
  }

  const rows = await db.productSerials.findMany({
    where: { id: { in: serialIds }, product_id: product.id },
    select: { id: true, serial: true, retailPrice: true, status: true },
  });
  const notAvailable = rows.find((row) => row.status !== "Available");
  if (rows.length !== serialIds.length || notAvailable) {
    throw new AppError(
      409,
      notAvailable
        ? `Serial ${notAvailable.serial} is ${notAvailable.status}, so this purchase can't be reversed`
        : `Some serials of ${product.name} no longer exist`,
      "SERIAL_STATUS",
    );
  }
  await db.productSerials.deleteMany({ where: { id: { in: serialIds } } });
  product.quantity = (await syncSerializedProductQuantity(db, product.id)) ?? product.quantity;
  return { product, serials: rows.map(({ id, serial, retailPrice }) => ({ id, serial, retailPrice })) };
}

/**
 * Service open (spec §5.2): a Sold / Available / Returned serial goes
 * InService. Returns the status it had, to restore on completion. Serials
 * that are already InService or otherwise unavailable are refused.
 */
export async function takeIntoService(db: Db, serial: string) {
  const rows = await db.$queryRaw<{ id: number; product_id: number; status: SerialStatus }[]>(Prisma.sql`
    SELECT id, product_id, status::text AS status FROM "ProductSerials" WHERE serial = ${serial}`);
  const row = rows[0];
  if (!row) return null;
  await lockProduct(db, row.product_id);
  const from = STOCK_EVENTS.serviceOpen.serial.from as readonly SerialStatus[];
  const locked = await db.$queryRaw<{ status: SerialStatus }[]>(Prisma.sql`
    SELECT status::text AS status FROM "ProductSerials" WHERE id = ${row.id} FOR UPDATE`);
  if (!from.includes(locked[0].status)) {
    throw new AppError(409, `Serial ${serial} is ${locked[0].status} and can't be taken in for service`, "SERIAL_STATUS");
  }
  await db.productSerials.update({ where: { id: row.id }, data: { status: "InService" } });
  await syncSerializedProductQuantity(db, row.product_id);
  return { id: row.id, productId: row.product_id, previousStatus: locked[0].status };
}

/** Service complete / delete: an InService serial goes back to `status`. Others are left alone. */
export async function releaseFromService(db: Db, serialId: number, status: SerialStatus) {
  const serial = await db.productSerials.findUnique({ where: { id: serialId }, select: { product_id: true } });
  if (!serial) return false;
  await lockProduct(db, serial.product_id);
  const { count } = await db.productSerials.updateMany({
    where: { id: serialId, status: "InService" },
    data: { status: status === "InService" ? "Sold" : status },
  });
  await syncSerializedProductQuantity(db, serial.product_id);
  return count > 0;
}
