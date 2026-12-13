import type { Db } from "../../lib/prisma";

/**
 * Cost basis for profit and stock value.
 * - Serialized units: the serial's own purchase price.
 * - Bulk units: products have no cost column, so the weighted average unit
 *   price across all purchases of that product is used (an estimate).
 *   Products never purchased have no known cost; they're counted as 0 and
 *   reported as "units with unknown cost".
 */
export type CostBook = {
  bulkUnitCost: (productId: number) => number | null;
};

export async function loadCostBook(db: Db, productIds?: number[]): Promise<CostBook> {
  const lines = await db.purchasesItems.findMany({
    where: productIds ? { product_id: { in: productIds } } : undefined,
    select: { product_id: true, quantity: true, unitPrice: true },
  });
  const units = new Map<number, number>();
  const spent = new Map<number, number>();
  for (const l of lines) {
    units.set(l.product_id, (units.get(l.product_id) ?? 0) + l.quantity);
    spent.set(l.product_id, (spent.get(l.product_id) ?? 0) + l.quantity * l.unitPrice);
  }
  const avg = new Map<number, number>();
  for (const [id, n] of units) if (n > 0) avg.set(id, (spent.get(id) ?? 0) / n);
  return { bulkUnitCost: (productId) => (avg.has(productId) ? avg.get(productId)! : null) };
}

/** Cost of `quantity` units: serial purchase prices when known, else bulk average. */
export function unitsCost(book: CostBook, productId: number, quantity: number, serialCosts: number[]) {
  if (serialCosts.length) return { cost: serialCosts.reduce((a, b) => a + b, 0), unknownUnits: 0 };
  const unit = book.bulkUnitCost(productId);
  return unit === null ? { cost: 0, unknownUnits: quantity } : { cost: unit * quantity, unknownUnits: 0 };
}
