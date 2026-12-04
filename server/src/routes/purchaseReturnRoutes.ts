import express from "express";
import {
  getPurchaseReturns,
  getPurchaseReturnById,
  createPurchaseReturn,
  updatePurchaseReturn,
  deletePurchaseReturn,
} from "../controllers/purchaseReturnController";
import { authenticate, authorize } from "../controllers/authController";

const router = express.Router();

router.use(authenticate);

const canPurchaseReturn = authorize([
  "Purchase",
  "Inventory Manager",
  "Manager",
  "Admin",
]);

router.get("/", getPurchaseReturns);
router.get("/:id", getPurchaseReturnById);
router.post("/", canPurchaseReturn, createPurchaseReturn);
router.put("/:id", canPurchaseReturn, updatePurchaseReturn);
router.delete("/:id", authorize(["Manager", "Admin"]), deletePurchaseReturn);

export default router;
