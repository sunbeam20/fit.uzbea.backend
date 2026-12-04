import type { SerialStatus } from "../../generated/prisma";

/**
 * Spec §5.2 stock effect matrix: every event that moves stock, what it does to
 * a bulk product's quantity, and which serial status change it makes.
 *
 * - bulk: +1 adds `quantity` to Products.quantity, -1 removes it, 0 leaves it.
 * - serial.from: statuses a serial may be in for this event.
 * - serial.to:   the status it moves to.
 *
 * For serialized products, Products.quantity is always re-synced to the count
 * of Available serials after the change.
 */
export type StockEvent = {
  label: string;
  bulk: -1 | 0 | 1;
  serial: { from: readonly SerialStatus[]; to: SerialStatus };
};

export const STOCK_EVENTS = {
  sale: { label: "Sale", bulk: -1, serial: { from: ["Available"], to: "Sold" } },
  saleDelete: { label: "Sale delete", bulk: 1, serial: { from: ["Sold"], to: "Available" } },
  salesReturn: { label: "Sales return", bulk: 1, serial: { from: ["Sold"], to: "Available" } },
  salesReturnDelete: { label: "Sales return delete", bulk: -1, serial: { from: ["Available"], to: "Sold" } },
  purchaseReturn: { label: "Purchase return", bulk: -1, serial: { from: ["Available"], to: "Returned" } },
  purchaseReturnDelete: { label: "Purchase return delete", bulk: 1, serial: { from: ["Returned"], to: "Available" } },
  /** Old goods coming back from the customer in an exchange. */
  exchangeIn: { label: "Exchange (returned item)", bulk: 1, serial: { from: ["Sold"], to: "Exchanged" } },
  /** New goods going out to the customer in an exchange. */
  exchangeOut: { label: "Exchange (replacement item)", bulk: -1, serial: { from: ["Available"], to: "Sold" } },
  exchangeInDelete: { label: "Exchange delete (returned item)", bulk: -1, serial: { from: ["Exchanged"], to: "Sold" } },
  exchangeOutDelete: { label: "Exchange delete (replacement item)", bulk: 1, serial: { from: ["Sold"], to: "Available" } },
  serviceOpen: { label: "Service", bulk: 0, serial: { from: ["Sold", "Available", "Returned"], to: "InService" } },
  serviceComplete: { label: "Service complete", bulk: 0, serial: { from: ["InService"], to: "Sold" } },
} as const satisfies Record<string, StockEvent>;

export type StockEventName = keyof typeof STOCK_EVENTS;
