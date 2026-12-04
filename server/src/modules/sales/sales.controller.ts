import type { Request, Response } from "express";
import type { AuthRequest } from "../../auth/middleware";
import { parsedQuery } from "../../lib/validate";
import type { dateRangeQuery, searchQuery } from "./sales.schema";
import * as service from "./sales.service";

const id = (req: Request) => Number(req.params.id);

export async function list(_req: Request, res: Response) {
  res.json(await service.listSales());
}

export async function get(req: Request, res: Response) {
  res.json(await service.getSale(id(req)));
}

/** POST /sale — the sale is recorded against the logged-in user. */
export async function create(req: AuthRequest, res: Response) {
  res.status(201).json(await service.createSale(req.body, req.user.id));
}

/** POST /pos/sale — same pipeline; this route always wrapped the sale. */
export async function createFromPos(req: AuthRequest, res: Response) {
  const sale = await service.createSale(req.body, req.user.id);
  res.status(201).json({ message: "Sale created successfully", sale });
}

export async function update(req: Request, res: Response) {
  res.json(await service.updateSale(id(req), req.body));
}

export async function remove(req: Request, res: Response) {
  await service.deleteSale(id(req));
  res.json({ message: "Sale deleted successfully" });
}

export async function due(_req: Request, res: Response) {
  res.json(await service.dueSales());
}

export async function stats(_req: Request, res: Response) {
  res.json(await service.salesStats());
}

export async function dateRange(_req: Request, res: Response) {
  const { startDate, endDate } = parsedQuery<typeof dateRangeQuery>(res);
  res.json(await service.salesByDateRange(startDate, endDate));
}

export async function search(_req: Request, res: Response) {
  res.json(await service.searchSales(parsedQuery<typeof searchQuery>(res).query));
}

export async function posStats(_req: Request, res: Response) {
  res.json(await service.posStats());
}
