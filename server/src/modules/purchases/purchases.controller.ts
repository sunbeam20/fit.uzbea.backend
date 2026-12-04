import type { Request, Response } from "express";
import type { AuthRequest } from "../../auth/middleware";
import { parsedQuery } from "../../lib/validate";
import * as returns from "./purchaseReturns.service";
import type { searchQuery } from "./purchases.schema";
import * as service from "./purchases.service";

// Response shapes are the pre-redesign ones: most purchase endpoints wrap in
// { success, data }, while /due and /search return bare arrays.

const id = (req: Request) => Number(req.params.id);

export async function list(_req: Request, res: Response) {
  res.json({ success: true, data: await service.listPurchases() });
}

export async function get(req: Request, res: Response) {
  res.json({ success: true, data: await service.getPurchase(id(req)) });
}

export async function create(req: AuthRequest, res: Response) {
  const data = await service.createPurchase(req.body, req.user.id);
  res.status(201).json({ success: true, message: "Purchase created successfully", data });
}

export async function update(req: Request, res: Response) {
  const data = await service.updatePurchase(id(req), req.body);
  res.json({ success: true, message: "Purchase updated successfully", data });
}

export async function remove(req: Request, res: Response) {
  await service.deletePurchase(id(req));
  res.json({ success: true, message: "Purchase deleted successfully" });
}

export async function due(_req: Request, res: Response) {
  res.json(await service.duePurchases());
}

export async function bySupplier(req: Request, res: Response) {
  res.json({ success: true, data: await service.listPurchases({ supplier_id: Number(req.params.supplierId) }) });
}

export async function statistics(_req: Request, res: Response) {
  res.json({ success: true, data: await service.purchaseStatistics() });
}

export async function search(_req: Request, res: Response) {
  res.json(await service.searchPurchases(parsedQuery<typeof searchQuery>(res).query));
}

// ---- purchase returns (bare objects / arrays, as before) ----

export async function listReturns(_req: Request, res: Response) {
  res.json(await returns.listPurchaseReturns());
}

export async function getReturn(req: Request, res: Response) {
  res.json(await returns.getPurchaseReturn(id(req)));
}

export async function createReturn(req: AuthRequest, res: Response) {
  res.status(201).json(await returns.createPurchaseReturn(req.body, req.user.id));
}

export async function updateReturn(req: Request, res: Response) {
  res.json(await returns.updatePurchaseReturn(id(req), req.body));
}

export async function removeReturn(req: Request, res: Response) {
  await returns.deletePurchaseReturn(id(req));
  res.json({ message: "Purchase return deleted successfully" });
}
