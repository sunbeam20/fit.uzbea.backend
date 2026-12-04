import { Router } from "express";
import { authenticate, requirePolicy } from "../../auth/middleware";
import { idParams } from "../../lib/http";
import { validate } from "../../lib/validate";
import * as controller from "./products.controller";
import {
  barcodeParams,
  productCreate,
  productIdParams,
  productUpdate,
  searchQuery,
  serialIdParams,
  serialStatusBody,
  serialsQuery,
} from "./products.schema";

const router = Router();
router.use(authenticate);

const byId = validate({ params: idParams });

// Fixed paths first so they are not taken as :id.
router.get("/", controller.list);
router.get("/search", validate({ query: searchQuery }), controller.search);
router.get("/pos", controller.pos);
router.get("/barcode/:barcode", validate({ params: barcodeParams }), controller.barcode);
router.post("/reconcile", requirePolicy("inventoryReconcile"), controller.reconcile);
router.patch(
  "/serials/:serialId/status",
  requirePolicy("productWrite"),
  validate({ params: serialIdParams, body: serialStatusBody }),
  controller.serialStatus,
);

router.get("/:id", byId, controller.get);
router.post("/", requirePolicy("productWrite"), validate({ body: productCreate }), controller.create);
router.put("/:id", requirePolicy("productWrite"), validate({ params: idParams, body: productUpdate }), controller.update);
router.delete("/:id", requirePolicy("productDelete"), byId, controller.remove);

router.get("/:productId/serials", validate({ params: productIdParams, query: serialsQuery }), controller.serials);
router.get("/:id/sales", byId, controller.sales);
router.get("/:id/purchases", byId, controller.purchases);
router.get("/:id/sales-returns", byId, controller.salesReturns);
router.get("/:id/exchanges", byId, controller.exchanges);

export default router;
