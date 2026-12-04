import type { Request, Response } from "express";
import * as service from "./suppliers.service";

export async function list(_req: Request, res: Response) {
  res.json(await service.listSuppliers());
}

export async function get(req: Request, res: Response) {
  res.json(await service.getSupplier(Number(req.params.id)));
}

export async function create(req: Request, res: Response) {
  res.status(201).json(await service.createSupplier(req.body));
}

export async function update(req: Request, res: Response) {
  res.json(await service.updateSupplier(Number(req.params.id), req.body));
}

export async function remove(req: Request, res: Response) {
  await service.deleteSupplier(Number(req.params.id));
  res.json({ message: "Supplier deleted successfully" });
}
