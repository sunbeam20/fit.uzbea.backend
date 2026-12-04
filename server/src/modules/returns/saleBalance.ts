import { Prisma } from "../../../generated/prisma";
import { badRequest } from "../../lib/errors";
import { saleStatus } from "../sales/sales.service";

/**
 * What a sale can still give back: per product, quantity sold minus what was
 * already returned or exchanged, and the serials sold on it. Sales returns
 * and exchanges both work against this. The sale row is locked so concurrent
 * returns can't both take the same goods or both adjust the totals.
 */
export type SaleBalance = Awaited<ReturnType<typeof loadSaleBalance>>;

export async function loadSaleBalance(tx: Prisma.TransactionClient, saleId: number) {
  const locked = await tx.$queryRaw<{ id: number }[]>(Prisma.sql`SELECT id FROM "Sales" WHERE id = ${saleId} FOR UPDATE`);
  if (!locked[0]) throw badRequest(`Sale with ID ${saleId} not found`);

  const sale = await tx.sales.findUniqueOrThrow({
    where: { id: saleId },
    include: {
      SalesItems: {
        include: {
          Products: { select: { id: true, name: true, useIndividualSerials: true } },
          salesItemSerials: { include: { ProductSerials: { select: { serial: true, status: true } } } },
        },
      },
    },
  });

  const [returned, exchanged] = await Promise.all([
    tx.salesReturnItems.groupBy({ by: ["product_id"], where: { SalesReturn: { sales_id: saleId } }, _sum: { quantity: true } }),
    tx.exchangesItems.groupBy({ by: ["oldProduct_id"], where: { Exchanges: { sales_id: saleId } }, _sum: { quantity: true } }),
  ]);
  const back = new Map<number, number>();
  for (const r of returned) back.set(r.product_id, (back.get(r.product_id) ?? 0) + (r._sum.quantity ?? 0));
  for (const e of exchanged) back.set(e.oldProduct_id, (back.get(e.oldProduct_id) ?? 0) + (e._sum.quantity ?? 0));

  const products = new Map<
    number,
    { name: string; useIndividualSerials: boolean; sold: number; unitPrice: number; serials: { serial: string; status: string }[] }
  >();
  for (const line of sale.SalesItems) {
    const entry = products.get(line.product_id) ?? {
      name: line.Products?.name ?? `Product ${line.product_id}`,
      useIndividualSerials: Boolean(line.Products?.useIndividualSerials),
      sold: 0,
      // Value of one returned unit: what the customer paid on the line.
      unitPrice: line.quantity > 0 ? Math.round(((line.quantity * line.unitPrice) - (line.discount ?? 0)) / line.quantity) : line.unitPrice,
      serials: [],
    };
    entry.sold += line.quantity;
    entry.serials.push(...line.salesItemSerials.map((s) => s.ProductSerials));
    products.set(line.product_id, entry);
  }

  /**
   * Check `quantity` of a product can come back from this sale and return the
   * serials to use: the ones given (must be from this sale) or, when none are
   * given, serials from this sale that are still Sold.
   */
  function take(productId: number, quantity: number, serials: string[]): string[] | undefined {
    const entry = products.get(productId);
    if (!entry) throw badRequest(`Product ${productId} is not on sale ${sale.saleNo}`);
    const left = entry.sold - (back.get(productId) ?? 0);
    if (quantity > left) throw badRequest(`Only ${left} of ${entry.name} can still come back from ${sale.saleNo}`);
    back.set(productId, (back.get(productId) ?? 0) + quantity);

    if (!entry.useIndividualSerials) return undefined;
    const onSale = new Set(entry.serials.map((s) => s.serial));
    if (serials.length) {
      const foreign = serials.find((s) => !onSale.has(s));
      if (foreign) throw badRequest(`Serial ${foreign} was not sold on ${sale.saleNo}`);
      return serials;
    }
    const stillSold = entry.serials.filter((s) => s.status === "Sold").map((s) => s.serial);
    if (stillSold.length < quantity) {
      throw badRequest(`${entry.name}: only ${stillSold.length} serial(s) from ${sale.saleNo} are still with the customer`);
    }
    const picked = stillSold.slice(0, quantity);
    // Mark as used so a second line for the same product picks different ones.
    for (const s of entry.serials) if (picked.includes(s.serial)) s.status = "Picked";
    return picked;
  }

  return { sale, products, take };
}

/**
 * Change the sale's total and paid amounts (floored at 0; paid clamped to the
 * total when asked) and recompute its status. Returns the change actually
 * made, which is stored on the return / exchange so delete can undo it.
 */
export async function adjustSaleTotals(
  tx: Prisma.TransactionClient,
  sale: { id: number; totalAmount: number; totalPaid: number; status: string },
  amountDelta: number,
  paidDelta: number,
  clampPaidToAmount = false,
) {
  const nextAmount = Math.max(0, Math.round(sale.totalAmount + amountDelta));
  let nextPaid = Math.max(0, Math.round(sale.totalPaid + paidDelta));
  if (clampPaidToAmount) nextPaid = Math.min(nextPaid, nextAmount);

  await tx.sales.update({
    where: { id: sale.id },
    data: {
      totalAmount: nextAmount,
      totalPaid: nextPaid,
      status: sale.status === "Cancelled" ? "Cancelled" : saleStatus(nextAmount, nextPaid),
      updatedAt: new Date(),
    },
  });
  return { amount: nextAmount - sale.totalAmount, paid: nextPaid - sale.totalPaid };
}

/**
 * Serials named explicitly must still be with this sale's customer: their
 * most recent sale is this one. (A serial returned and then sold to someone
 * else is "Sold" again, but on a different sale.)
 */
export async function assertStillWithCustomer(tx: Prisma.TransactionClient, saleId: number, saleNo: string, serials: string[] | undefined) {
  for (const serial of serials ?? []) {
    const latest = await tx.salesItemSerials.findFirst({
      where: { ProductSerials: { serial } },
      orderBy: [{ soldAt: "desc" }, { id: "desc" }],
      select: { SalesItems: { select: { sales_id: true } } },
    });
    if (latest?.SalesItems.sales_id !== saleId) {
      throw badRequest(`Serial ${serial} has since been sold on another sale, so it can't come back from ${saleNo}`);
    }
  }
}
