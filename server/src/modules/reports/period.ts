import { z } from "zod";

/**
 * Report periods are whole days in the shop's time zone (Asia/Dhaka, UTC+6,
 * no daylight saving). `from` and `to` are inclusive YYYY-MM-DD days.
 */
export const TIME_ZONE = "Asia/Dhaka";
const OFFSET = "+06:00";
const DAY_MS = 86_400_000;

const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE });

/** YYYY-MM-DD of a moment, in Dhaka time. */
export const dhakaDay = (date: Date) => dayFmt.format(date);

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-12-31");

export const periodQuery = z
  .object({ from: day.optional(), to: day.optional() })
  .transform(({ from, to }, ctx) => {
    const today = dhakaDay(new Date());
    const end = to ?? today;
    const start = from ?? dhakaDay(new Date(Date.parse(`${end}T00:00:00${OFFSET}`) - 29 * DAY_MS));
    if (start > end) {
      ctx.addIssue({ code: "custom", message: "The start date must be on or before the end date", path: ["from"] });
      return z.NEVER;
    }
    return makePeriod(start, end);
  });

export type Period = ReturnType<typeof makePeriod>;

export function makePeriod(from: string, to: string) {
  const start = new Date(`${from}T00:00:00${OFFSET}`);
  const endExclusive = new Date(Date.parse(`${to}T00:00:00${OFFSET}`) + DAY_MS);
  const days = Math.round((endExclusive.getTime() - start.getTime()) / DAY_MS);
  return {
    from,
    to,
    start,
    endExclusive,
    days,
    /** Prisma filter for a DateTime column. */
    range: { gte: start, lt: endExclusive },
    /** Every day key in the period, for gap-free series. */
    dayKeys: Array.from({ length: days }, (_, i) => dhakaDay(new Date(start.getTime() + i * DAY_MS))),
  };
}

/** The same number of days immediately before (for "vs previous period"). */
export function previousPeriod(p: Period): Period {
  const prevEnd = dhakaDay(new Date(p.start.getTime() - DAY_MS));
  const prevStart = dhakaDay(new Date(p.start.getTime() - p.days * DAY_MS));
  return makePeriod(prevStart, prevEnd);
}

/** Sum values into day buckets, filling days with nothing as 0. */
export function seriesByDay<T>(p: Period, rows: T[], dateOf: (row: T) => Date, valueOf: (row: T) => number) {
  const totals = new Map(p.dayKeys.map((k) => [k, 0]));
  for (const row of rows) {
    const key = dhakaDay(dateOf(row));
    if (totals.has(key)) totals.set(key, (totals.get(key) ?? 0) + valueOf(row));
  }
  return p.dayKeys.map((day) => ({ day, value: totals.get(day) ?? 0 }));
}

export const pctChange = (current: number, previous: number) =>
  previous === 0 ? (current === 0 ? 0 : null) : Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
