import { Router } from "express";
import { authenticate, requirePolicy } from "../../auth/middleware";
import { idParams } from "../../lib/http";
import { validate } from "../../lib/validate";
import { partyCreate, partyPaging, partySearch, partyUpdate } from "../shared/party.schema";
import * as controller from "./customers.controller";

const router = Router();
router.use(authenticate);

router.get("/", controller.list);
router.get("/pagination", validate({ query: partyPaging }), controller.page);
router.get("/stats", controller.stats);
router.get("/search", validate({ query: partySearch }), controller.search);
router.get("/:id", validate({ params: idParams }), controller.get);
router.post("/", requirePolicy("customerWrite"), validate({ body: partyCreate }), controller.create);
router.put("/:id", requirePolicy("customerWrite"), validate({ params: idParams, body: partyUpdate }), controller.update);
router.delete("/:id", requirePolicy("recordDelete"), validate({ params: idParams }), controller.remove);

export default router;
