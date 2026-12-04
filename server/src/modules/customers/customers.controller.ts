import type { Request, Response } from "express";
import { parsedQuery } from "../../lib/validate";
import type { partyPaging, partySearch } from "../shared/party.schema";
import * as service from "./customers.service";

export async function list(_req: Request, res: Response) {
  res.json(await service.listCustomers());
}

export async function get(req: Request, res: Response) {
  res.json(await service.getCustomer(Number(req.params.id)));
}

export async function create(req: Request, res: Response) {
  res.status(201).json(await service.createCustomer(req.body));
}

export async function update(req: Request, res: Response) {
  res.json(await service.updateCustomer(Number(req.params.id), req.body));
}

export async function remove(req: Request, res: Response) {
  await service.deleteCustomer(Number(req.params.id));
  res.json({ message: "Customer deleted successfully" });
}

export async function search(_req: Request, res: Response) {
  const { query } = parsedQuery<typeof partySearch>(res);
  res.json(await service.searchCustomers(query));
}

export async function stats(_req: Request, res: Response) {
  res.json(await service.customerStats());
}

export async function page(_req: Request, res: Response) {
  const q = parsedQuery<typeof partyPaging>(res);
  res.json(await service.customersPage(q.page, q.limit, q.search));
}
