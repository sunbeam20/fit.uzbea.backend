import { AppError, badRequest, notFound } from "../../lib/errors";
import { prisma } from "../../lib/prisma";
import type { CategoryInput } from "./categories.schema";

export function listCategories() {
  return prisma.categories.findMany({ orderBy: { id: "asc" } });
}

export async function getCategory(id: number) {
  const category = await prisma.categories.findUnique({ where: { id } });
  if (!category) throw notFound("Category not found");
  return category;
}

async function assertNameFree(name: string, exceptId?: number) {
  const existing = await prisma.categories.findFirst({
    where: { name: { equals: name, mode: "insensitive" }, ...(exceptId ? { NOT: { id: exceptId } } : {}) },
  });
  if (existing) throw new AppError(409, `A category named "${name}" already exists`, "DUPLICATE");
}

export async function createCategory(input: CategoryInput) {
  await assertNameFree(input.name);
  return prisma.categories.create({ data: { name: input.name } });
}

export async function updateCategory(id: number, input: CategoryInput) {
  await getCategory(id);
  await assertNameFree(input.name, id);
  return prisma.categories.update({ where: { id }, data: { name: input.name } });
}

/** Spec §4.3: delete is blocked while any product uses the category. */
export async function deleteCategory(id: number) {
  await getCategory(id);
  const inUse = await prisma.products.findFirst({ where: { category_id: id }, select: { id: true } });
  if (inUse) throw badRequest("Cannot delete category with existing products");
  await prisma.categories.delete({ where: { id } });
}
