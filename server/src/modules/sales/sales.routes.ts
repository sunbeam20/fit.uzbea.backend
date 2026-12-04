import { Router } from "express";
import { authenticate, requirePolicy } from "../../auth/middleware";
import { idParams } from "../../lib/http";
import { validate } from "../../lib/validate";
import * as controller from "./sales.controller";
import { dateRangeQuery, saleCreate, saleUpdate, searchQuery } from "./sales.schema";

/** /api/sale */
export const salesRouter = Router();
salesRouter.use(authenticate);

salesRouter.get("/", controller.list);
salesRouter.get("/search", validate({ query: searchQuery }), controller.search);
salesRouter.get("/stats", controller.stats);
salesRouter.get("/date-range", validate({ query: dateRangeQuery }), controller.dateRange);
salesRouter.get("/due", controller.due);
salesRouter.get("/:id", validate({ params: idParams }), controller.get);
salesRouter.post("/", requirePolicy("salesWrite"), validate({ body: saleCreate }), controller.create);
salesRouter.put("/:id", requirePolicy("salesWrite"), validate({ params: idParams, body: saleUpdate }), controller.update);
salesRouter.delete("/:id", requirePolicy("recordDelete"), validate({ params: idParams }), controller.remove);

/** /api/pos */
export const posRouter = Router();
posRouter.use(authenticate);

posRouter.post("/sale", requirePolicy("salesWrite"), validate({ body: saleCreate }), controller.createFromPos);
posRouter.get("/stats", controller.posStats);
