import type { Request, Response } from "express";
import * as service from "./categories.service";

// Controllers only translate HTTP <-> service calls. Response shapes match the
// pre-redesign API so existing clients keep working.

export async function list(_req: Request, res: Response) {
  res.json(await service.listCategories());
}

export async function get(req: Request, res: Response) {
  res.json(await service.getCategory(Number(req.params.id)));
}

export async function create(req: Request, res: Response) {
  res.status(201).json(await service.createCategory(req.body));
}

export async function update(req: Request, res: Response) {
  res.json(await service.updateCategory(Number(req.params.id), req.body));
}

export async function remove(req: Request, res: Response) {
  await service.deleteCategory(Number(req.params.id));
  res.json({ message: "Category deleted successfully" });
}
