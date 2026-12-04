import express from "express";
import {
  getProducts,
  getProductById,
  createProduct,
  updateProduct,
  deleteProduct,
  searchProducts,
  getProductsPOS,
  scanBarcode,
  getProductSales,
  getProductPurchases,
  getProductSalesReturns,
  getProductExchanges,
  getProductSerials,
  updateSerialStatus,
  reconcileInventory,
} from "../controllers/productController";
import { authenticate, authorize } from "../controllers/authController";

const router = express.Router();

router.use(authenticate);

const canManageProducts = authorize([
  "Inventory Manager",
  "Purchase",
  "Manager",
  "Admin",
]);

router.get("/", getProducts);
router.get("/search", searchProducts);
router.get("/pos", getProductsPOS);
router.get("/barcode/:barcode", scanBarcode);
router.post("/reconcile", authorize(["Admin"]), reconcileInventory);
router.get("/:id", getProductById);
router.post("/", canManageProducts, createProduct);
router.put("/:id", canManageProducts, updateProduct);
router.delete("/:id", authorize(["Manager", "Admin"]), deleteProduct);
router.get("/:productId/serials", getProductSerials);
router.patch(
  "/serials/:serialId/status",
  canManageProducts,
  updateSerialStatus,
);

router.get("/:id/sales", getProductSales);
router.get("/:id/purchases", getProductPurchases);
router.get("/:id/sales-returns", getProductSalesReturns);
router.get("/:id/exchanges", getProductExchanges);

export default router;
