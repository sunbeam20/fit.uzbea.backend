import type { Request, Response } from "express";
import type { AuthRequest } from "../../auth/middleware";
import { parsedQuery } from "../../lib/validate";
import * as history from "./products.history";
import type { searchQuery, serialsQuery } from "./products.schema";
import * as service from "./products.service";

const id = (req: Request) => Number(req.params.id);
const currentUserId = (req: AuthRequest): number | undefined => req.user?.id;

export async function list(_req: Request, res: Response) {
  res.json(await service.listProducts());
}

export async function get(req: Request, res: Response) {
  res.json(await service.getProduct(id(req)));
}

export async function create(req: AuthRequest, res: Response) {
  res.status(201).json(await service.createProduct(req.body, currentUserId(req)));
}

export async function update(req: AuthRequest, res: Response) {
  res.json(await service.updateProduct(id(req), req.body, currentUserId(req)));
}

export async function remove(req: AuthRequest, res: Response) {
  await service.deleteProduct(id(req), currentUserId(req));
  res.json({ message: "Product marked as unavailable successfully" });
}

export async function search(_req: Request, res: Response) {
  res.json(await service.searchProducts(parsedQuery<typeof searchQuery>(res).query));
}

export async function pos(_req: Request, res: Response) {
  res.json(await service.posProducts());
}

export async function barcode(req: Request, res: Response) {
  res.json(await service.scanBarcode(req.params.barcode));
}

export async function reconcile(_req: Request, res: Response) {
  res.json({ message: "Inventory reconciled", ...(await service.reconcile()) });
}

export async function serials(req: Request, res: Response) {
  const { status } = parsedQuery<typeof serialsQuery>(res);
  res.json(await service.listSerials(Number(req.params.productId), status));
}

export async function serialStatus(req: Request, res: Response) {
  res.json(await service.setSerialStatus(Number(req.params.serialId), req.body.status));
}

export async function sales(req: Request, res: Response) {
  res.json(await history.salesHistory(id(req)));
}

export async function purchases(req: Request, res: Response) {
  res.json(await history.purchaseHistory(id(req)));
}

export async function salesReturns(req: Request, res: Response) {
  res.json(await history.salesReturnHistory(id(req)));
}

export async function exchanges(req: Request, res: Response) {
  res.json(await history.exchangeHistory(id(req)));
}
