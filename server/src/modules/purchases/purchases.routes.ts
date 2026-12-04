import { Router } from "express";
import { authenticate, requirePolicy } from "../../auth/middleware";
import { idParams } from "../../lib/http";
import { validate } from "../../lib/validate";
import * as controller from "./purchases.controller";
import {
  purchaseCreate,
  purchaseReturnCreate,
  purchaseReturnUpdate,
  purchaseUpdate,
  searchQuery,
  supplierParams,
} from "./purchases.schema";

const byId = validate({ params: idParams });

/** /api/purchase */
export const purchasesRouter = Router();
purchasesRouter.use(authenticate);

purchasesRouter.get("/", controller.list);
purchasesRouter.get("/due", controller.due);
purchasesRouter.get("/search", validate({ query: searchQuery }), controller.search);
purchasesRouter.get("/statistics", controller.statistics);
purchasesRouter.get("/supplier/:supplierId", validate({ params: supplierParams }), controller.bySupplier);
purchasesRouter.get("/:id", byId, controller.get);
purchasesRouter.post("/", requirePolicy("purchaseWrite"), validate({ body: purchaseCreate }), controller.create);
purchasesRouter.put("/:id", requirePolicy("purchaseWrite"), validate({ params: idParams, body: purchaseUpdate }), controller.update);
purchasesRouter.delete("/:id", requirePolicy("recordDelete"), byId, controller.remove);

/** /api/purchasereturn */
export const purchaseReturnsRouter = Router();
purchaseReturnsRouter.use(authenticate);

purchaseReturnsRouter.get("/", controller.listReturns);
purchaseReturnsRouter.get("/:id", byId, controller.getReturn);
purchaseReturnsRouter.post("/", requirePolicy("purchaseWrite"), validate({ body: purchaseReturnCreate }), controller.createReturn);
purchaseReturnsRouter.put(
  "/:id",
  requirePolicy("purchaseWrite"),
  validate({ params: idParams, body: purchaseReturnUpdate }),
  controller.updateReturn,
);
purchaseReturnsRouter.delete("/:id", requirePolicy("recordDelete"), byId, controller.removeReturn);
