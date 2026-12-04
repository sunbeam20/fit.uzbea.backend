import { Router, type Response } from "express";
import { z } from "zod";
import { authenticate, requirePolicy, type AuthRequest } from "../../auth/middleware";
import { nextDocNumber } from "../../lib/docNumber";
import { badRequest, notFound } from "../../lib/errors";
import { amount, idParams, optionalId } from "../../lib/http";
import { prisma } from "../../lib/prisma";
import { userPublic } from "../../lib/selects";
import { validate } from "../../lib/validate";

/** Spec §6.10: expenses are created (often from POS Cash Out) and viewed; no stock effect. */

const expenseCreate = z.object({
  title: z.string().trim().optional(),
  amount: amount("Amount").refine((v) => v > 0, "Amount must be greater than 0").transform((v) => Math.round(v)),
  description: z.string().trim().optional(),
  details: z.string().trim().optional(),
  category_id: optionalId,
  date: z.coerce.date({ errorMap: () => ({ message: "Enter a valid date" }) }).optional(),
  vendor_name: z.string().trim().optional(),
  month: z.string().trim().optional(),
});

/** Response shape kept from the previous API (details / user / Users aliases included). */
function toDto(e: any) {
  return {
    id: e.id,
    expenseNo: e.expenseNo,
    title: e.title,
    amount: e.amount,
    date: e.date,
    description: e.description,
    details: e.description,
    category_id: e.category_id,
    user_id: e.user_id,
    user: e.Users,
    Users: e.Users,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
  };
}

const router = Router();
router.use(authenticate);

/** Active categories as { id, name } (the shape the hardcoded list had). */
export async function listCategories() {
  return prisma.expenseCategories.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { id: "asc" } });
}

router.get("/categories", async (_req, res: Response) => {
  res.json(await listCategories());
});

router.get("/", async (_req, res: Response) => {
  const rows = await prisma.expenses.findMany({ include: { Users: userPublic }, orderBy: { id: "desc" } });
  res.json(rows.map(toDto));
});

router.get("/:id", validate({ params: idParams }), async (req, res: Response) => {
  const row = await prisma.expenses.findUnique({ where: { id: Number(req.params.id) }, include: { Users: userPublic } });
  if (!row) throw notFound("Expense not found");
  res.json(toDto(row));
});

router.post("/", requirePolicy("expenseWrite"), validate({ body: expenseCreate }), async (req: AuthRequest, res: Response) => {
  const input = req.body as z.infer<typeof expenseCreate>;
  const category = input.category_id
    ? await prisma.expenseCategories.findUnique({ where: { id: input.category_id } })
    : null;
  if (input.category_id && !category) throw badRequest("Expense category not found");

  const note = [input.description || input.details, input.vendor_name && `Vendor: ${input.vendor_name}`, input.month && `Month: ${input.month}`]
    .filter(Boolean)
    .join(" | ");

  const expense = await prisma.$transaction(async (tx) =>
    tx.expenses.create({
      data: {
        expenseNo: await nextDocNumber("expenses", tx),
        title: input.title || category?.name || input.details || input.description || "Expense",
        amount: input.amount,
        description: note || null,
        category_id: category?.id ?? null,
        // Always the logged-in user (it used to fall back to user 1).
        user_id: req.user.id,
        date: input.date ?? new Date(),
      },
    }),
  );
  res.status(201).json(toDto({ ...expense, Users: undefined }));
});

export default router;
