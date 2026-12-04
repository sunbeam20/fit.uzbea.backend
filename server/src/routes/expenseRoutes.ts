import express from "express";
import {
  createExpense,
  getExpenseById,
  getExpenseCategories,
  getExpenses,
} from "../controllers/expenseController";
import { authenticate, authorize } from "../controllers/authController";

const router = express.Router();

router.use(authenticate);

router.get("/categories", getExpenseCategories);
router.get("/", getExpenses);
router.get("/:id", getExpenseById);
router.post(
  "/",
  authorize(["Accountant", "Manager", "Admin", "Sales", "Sales Manager"]),
  createExpense,
);

export default router;
