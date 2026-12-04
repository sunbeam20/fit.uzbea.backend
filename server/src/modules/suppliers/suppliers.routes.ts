import { Router } from "express";
import { authenticate, requirePolicy } from "../../auth/middleware";
import { idParams } from "../../lib/http";
import { validate } from "../../lib/validate";
import { partyCreate, partyUpdate } from "../shared/party.schema";
import * as controller from "./suppliers.controller";

const router = Router();
router.use(authenticate);

router.get("/", controller.list);
router.get("/:id", validate({ params: idParams }), controller.get);
router.post("/", requirePolicy("masterDataWrite"), validate({ body: partyCreate }), controller.create);
router.put("/:id", requirePolicy("masterDataWrite"), validate({ params: idParams, body: partyUpdate }), controller.update);
router.delete("/:id", requirePolicy("recordDelete"), validate({ params: idParams }), controller.remove);

export default router;
