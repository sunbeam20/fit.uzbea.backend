import { Router, type Request, type Response } from "express";
import { authenticate, requirePolicy } from "../../auth/middleware";
import { idParams } from "../../lib/http";
import { validate } from "../../lib/validate";
import { serviceCreate, serviceUpdate } from "./services.schema";
import * as services from "./services.service";

const byId = validate({ params: idParams });
const id = (req: Request) => Number(req.params.id);

/** /api/service */
const router = Router();
router.use(authenticate);

router.get("/", async (_req, res: Response) => {
  res.json(await services.listServices());
});
router.get("/:id", byId, async (req, res: Response) => {
  res.json(await services.getService(id(req)));
});
router.post("/", requirePolicy("serviceWrite"), validate({ body: serviceCreate }), async (req, res: Response) => {
  res.status(201).json(await services.createService(req.body));
});
router.put("/:id", requirePolicy("serviceWrite"), validate({ params: idParams, body: serviceUpdate }), async (req, res: Response) => {
  res.json(await services.updateService(id(req), req.body));
});
router.delete("/:id", requirePolicy("recordDelete"), byId, async (req, res: Response) => {
  await services.deleteService(id(req));
  res.json({ message: "Service deleted successfully" });
});

export default router;
