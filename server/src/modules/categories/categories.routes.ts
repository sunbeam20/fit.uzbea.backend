import { Router } from "express";
import { authenticate, requirePolicy } from "../../auth/middleware";
import { idParams } from "../../lib/http";
import { validate } from "../../lib/validate";
import * as controller from "./categories.controller";
import { categoryBody } from "./categories.schema";

const router = Router();
router.use(authenticate);

router.get("/", controller.list);
router.get("/:id", validate({ params: idParams }), controller.get);
router.post("/", requirePolicy("masterDataWrite"), validate({ body: categoryBody }), controller.create);
router.put("/:id", requirePolicy("masterDataWrite"), validate({ params: idParams, body: categoryBody }), controller.update);
router.delete("/:id", requirePolicy("recordDelete"), validate({ params: idParams }), controller.remove);

export default router;
