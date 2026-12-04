import { Request, Response } from "express";
import { PrismaClient } from "../../generated/prisma";
import { generateId } from "../utils/idGenerator";

const prisma = new PrismaClient();

// Keep POS Cash OUT category UX + list page in sync
const EXPENSE_CATEGORIES = [
  { id: 1, name: "Rent" },
  { id: 2, name: "Utilities" },
  { id: 3, name: "Electricity" },
  { id: 4, name: "Internet" },
  { id: 5, name: "Salaries" },
  { id: 6, name: "Supplies" },
  { id: 7, name: "Stationary" },
  { id: 8, name: "Food" },
  { id: 9, name: "Donation" },
  { id: 10, name: "Marketing" },
  { id: 11, name: "Courier" },
  { id: 12, name: "Other" },
];

const mapExpense = (e: any) => ({
  id: e.id,
  expenseNo: e.expenseNo,
  title: e.title,
  amount: e.amount,
  date: e.date,
  description: e.description,
  details: e.description,
  user_id: e.user_id,
  user: e.Users,
  Users: e.Users,
  createdAt: e.createdAt,
  updatedAt: e.updatedAt,
});

export const getExpenseCategories = async (_req: Request, res: Response) => {
  res.json(EXPENSE_CATEGORIES);
};

export const getExpenses = async (_req: Request, res: Response) => {
  try {
    const expenses = await prisma.expenses.findMany({
      include: { Users: { select: { id: true, name: true, email: true } } },
      orderBy: { id: "desc" },
    });
    res.json(expenses.map(mapExpense));
  } catch (error) {
    console.error("Error fetching expenses:", error);
    res.status(500).json({ message: "Failed to fetch expenses" });
  }
};

export const getExpenseById = async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    const expense = await prisma.expenses.findUnique({
      where: { id },
      include: { Users: { select: { id: true, name: true, email: true } } },
    });
    if (!expense) {
      res.status(404).json({ message: "Expense not found" });
      return;
    }
    res.json(mapExpense(expense));
  } catch (error) {
    console.error("Error fetching expense:", error);
    res.status(500).json({ message: "Failed to fetch expense" });
  }
};

export const createExpense = async (req: Request, res: Response) => {
  try {
    const {
      title,
      amount,
      description,
      details,
      user_id,
      category_id,
      date,
      vendor_name,
      month,
    } = req.body;

    const category = EXPENSE_CATEGORIES.find(
      (c) => c.id === Number(category_id),
    );
    const resolvedTitle =
      title || category?.name || details || description || "Expense";
    const resolvedAmount = Number(amount);
    const authUserId = (req as any).user?.id;
    const resolvedUserId = Number(user_id || authUserId || 1);

    const noteParts = [
      description || details || null,
      vendor_name ? `Vendor: ${vendor_name}` : null,
      month ? `Month: ${month}` : null,
    ].filter(Boolean);

    if (!resolvedAmount) {
      res.status(400).json({
        message: "amount is required",
      });
      return;
    }

    const expense = await prisma.expenses.create({
      data: {
        expenseNo: await generateId("expenses", "EXP"),
        title: resolvedTitle,
        amount: Math.round(resolvedAmount),
        description: noteParts.length ? noteParts.join(" | ") : null,
        user_id: resolvedUserId,
        date: date ? new Date(date) : new Date(),
      },
    });

    res.status(201).json(mapExpense({ ...expense, Users: undefined }));
  } catch (error) {
    console.error("Error creating expense:", error);
    res.status(500).json({
      message: "Failed to create expense",
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
};
