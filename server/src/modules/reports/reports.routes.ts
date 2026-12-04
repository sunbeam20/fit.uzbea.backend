import { Router, type Response } from "express";
import { z } from "zod";
import { authenticate, requirePolicy } from "../../auth/middleware";
import { optionalId } from "../../lib/http";
import { parsedQuery, validate } from "../../lib/validate";
import { periodQuery, type Period } from "./period";
import { profitFor } from "./profit";
import * as reports from "./reports.service";

/** /api/reports: one report per business area; managers, admins and accountants. */
const router = Router();
router.use(authenticate, requirePolicy("reportsView"));

const withPeriod = <T extends z.ZodRawShape>(shape: T) =>
  z
    .object({ from: z.string().optional(), to: z.string().optional(), ...shape })
    .transform((q, ctx) => {
      const parsed = periodQuery.safeParse({ from: q.from, to: q.to });
      if (!parsed.success) {
        for (const issue of parsed.error.issues) ctx.addIssue(issue);
        return z.NEVER;
      }
      return { ...q, period: parsed.data as Period };
    });

const salesQuery = withPeriod({
  customerId: optionalId,
  userId: optionalId,
  status: z.enum(["Completed", "Pending", "Cancelled"]).optional(),
  paymentMethod: z.string().trim().optional(),
});
router.get("/sales", validate({ query: salesQuery }), async (_req, res: Response) => {
  const q = parsedQuery<typeof salesQuery>(res);
  res.json(await reports.salesReport(q.period, { customerId: q.customerId ?? undefined, userId: q.userId ?? undefined, status: q.status, paymentMethod: q.paymentMethod }));
});

const purchasesQuery = withPeriod({ supplierId: optionalId });
router.get("/purchases", validate({ query: purchasesQuery }), async (_req, res: Response) => {
  const q = parsedQuery<typeof purchasesQuery>(res);
  res.json(await reports.purchasesReport(q.period, { supplierId: q.supplierId ?? undefined }));
});

const stockQuery = z.object({
  categoryId: optionalId,
  lowStock: z.coerce.number().int().min(0).max(1000).default(5),
  includeInactive: z.enum(["true", "false"]).optional().transform((v) => v === "true"),
});
router.get("/stock", validate({ query: stockQuery }), async (_req, res: Response) => {
  const q = parsedQuery<typeof stockQuery>(res);
  res.json(await reports.stockReport({ categoryId: q.categoryId ?? undefined, lowStock: q.lowStock, includeInactive: q.includeInactive }));
});

const plainPeriod = withPeriod({});
router.get("/profit", validate({ query: plainPeriod }), async (_req, res: Response) => {
  const q = parsedQuery<typeof plainPeriod>(res);
  res.json({ period: { from: q.period.from, to: q.period.to }, ...(await profitFor(q.period)) });
});

router.get("/dues", async (_req, res: Response) => {
  res.json(await reports.duesReport());
});

router.get("/returns", validate({ query: plainPeriod }), async (_req, res: Response) => {
  res.json(await reports.returnsReport(parsedQuery<typeof plainPeriod>(res).period));
});

router.get("/service", validate({ query: plainPeriod }), async (_req, res: Response) => {
  res.json(await reports.serviceReport(parsedQuery<typeof plainPeriod>(res).period));
});

const expensesQuery = withPeriod({ categoryId: optionalId });
router.get("/expenses", validate({ query: expensesQuery }), async (_req, res: Response) => {
  const q = parsedQuery<typeof expensesQuery>(res);
  res.json(await reports.expensesReport(q.period, { categoryId: q.categoryId ?? undefined }));
});

export default router;
