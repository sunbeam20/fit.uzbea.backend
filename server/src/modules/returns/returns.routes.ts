import { Router, type Request, type Response } from "express";
import { authenticate, requirePolicy, type AuthRequest } from "../../auth/middleware";
import { idParams } from "../../lib/http";
import { validate } from "../../lib/validate";
import * as exchanges from "./exchanges.service";
import { exchangeCreate, exchangeUpdate, salesReturnCreate, salesReturnUpdate } from "./returns.schema";
import * as salesReturns from "./salesReturns.service";

const byId = validate({ params: idParams });
const id = (req: Request) => Number(req.params.id);

/** /api/salesreturn */
export const salesReturnsRouter = Router();
salesReturnsRouter.use(authenticate);

salesReturnsRouter.get("/", async (_req, res: Response) => {
  res.json(await salesReturns.listSalesReturns());
});
salesReturnsRouter.get("/:id", byId, async (req, res: Response) => {
  res.json(await salesReturns.getSalesReturn(id(req)));
});
salesReturnsRouter.post("/", requirePolicy("salesWrite"), validate({ body: salesReturnCreate }), async (req: AuthRequest, res: Response) => {
  res.status(201).json(await salesReturns.createSalesReturn(req.body, req.user.id));
});
salesReturnsRouter.put("/:id", requirePolicy("salesWrite"), validate({ params: idParams, body: salesReturnUpdate }), async (req, res: Response) => {
  res.json(await salesReturns.updateSalesReturn(id(req), req.body));
});
salesReturnsRouter.delete("/:id", requirePolicy("recordDelete"), byId, async (req, res: Response) => {
  await salesReturns.deleteSalesReturn(id(req));
  res.json({ message: "Sales return deleted successfully" });
});

/** /api/exchange */
export const exchangesRouter = Router();
exchangesRouter.use(authenticate);

exchangesRouter.get("/", async (_req, res: Response) => {
  res.json(await exchanges.listExchanges());
});
exchangesRouter.get("/:id", byId, async (req, res: Response) => {
  res.json(await exchanges.getExchange(id(req)));
});
exchangesRouter.post("/", requirePolicy("salesWrite"), validate({ body: exchangeCreate }), async (req: AuthRequest, res: Response) => {
  res.status(201).json(await exchanges.createExchange(req.body, req.user.id));
});
exchangesRouter.put("/:id", requirePolicy("salesWrite"), validate({ params: idParams, body: exchangeUpdate }), async (req, res: Response) => {
  res.json(await exchanges.updateExchange(id(req), req.body));
});
exchangesRouter.delete("/:id", requirePolicy("recordDelete"), byId, async (req, res: Response) => {
  await exchanges.deleteExchange(id(req));
  res.json({ message: "Exchange deleted successfully" });
});
