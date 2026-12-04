import bcrypt from "bcryptjs";
import type { Prisma } from "../../../generated/prisma";
import { signToken } from "../../auth/jwt";
import { SUPER_ADMIN } from "../../auth/roles";
import { nextDocNumber } from "../../lib/docNumber";
import { AppError, badRequest, notFound } from "../../lib/errors";
import { prisma } from "../../lib/prisma";
import type { ProfileUpdate, UserCreate, UserUpdate } from "./users.schema";

/** Everything about a user except the password hash. */
const publicUser = {
  id: true,
  userId: true,
  name: true,
  email: true,
  phone: true,
  address: true,
  status: true,
  role_id: true,
  permissionOverrides: true,
  createdAt: true,
  updatedAt: true,
  Roles: true,
} satisfies Prisma.UsersSelect;

async function assertEmailFree(email: string | undefined, exceptId?: number) {
  if (!email) return;
  const existing = await prisma.users.findFirst({
    where: { email: { equals: email, mode: "insensitive" }, ...(exceptId ? { NOT: { id: exceptId } } : {}) },
    select: { id: true },
  });
  if (existing) throw badRequest(exceptId ? "Email already in use" : "User with this email already exists");
}

async function assertRole(roleId: number | undefined) {
  if (!roleId) return;
  const role = await prisma.roles.findUnique({ where: { id: roleId }, select: { id: true } });
  if (!role) throw badRequest("Invalid role");
}

// ---- auth (spec §6.1) ----

function authResponse(user: { id: number; email: string; Roles: { name: string } | null } & Record<string, unknown>) {
  const role = user.Roles?.name;
  return { user: { ...user, role }, token: signToken({ userId: user.id, email: user.email, role }) };
}

/** Public sign-up: Active, with a sales-like role (spec §6.1). */
export async function register(input: { name: string; email: string; password: string }) {
  const existing = await prisma.users.findFirst({ where: { email: { equals: input.email, mode: "insensitive" } }, select: { id: true } });
  if (existing) throw badRequest("User already exists");

  const role =
    (await prisma.roles.findFirst({ where: { name: "Sales Executive" } })) ||
    (await prisma.roles.findFirst({ where: { name: { contains: "Sales" } } })) ||
    (await prisma.roles.findFirst());
  if (!role) throw new AppError(500, "Default role not found");

  const password = await bcrypt.hash(input.password, 10);
  const user = await prisma.$transaction(async (tx) =>
    tx.users.create({
      data: { userId: await nextDocNumber("users", tx), name: input.name, email: input.email, password, role_id: role.id, status: "Active" },
      select: publicUser,
    }),
  );
  return authResponse(user);
}

/** Inactive users can't log in; the same message is used for every failure. */
export async function login(email: string, password: string) {
  const user = await prisma.users.findFirst({
    where: { email: { equals: email, mode: "insensitive" }, status: "Active" },
    select: { ...publicUser, password: true },
  });
  const ok = user ? await bcrypt.compare(password, user.password) : false;
  if (!user || !ok) throw new AppError(401, "Email or password is incorrect", "INVALID_CREDENTIALS");
  const { password: _hash, ...rest } = user;
  return authResponse(rest);
}

// ---- own profile ----

/** Always the logged-in user (the old X-User-Id header let anyone read or edit any profile). */
export async function getProfile(userId: number) {
  const user = await prisma.users.findUnique({ where: { id: userId }, select: publicUser });
  if (!user) throw notFound("User not found");
  return user;
}

export async function updateProfile(userId: number, input: ProfileUpdate) {
  const user = await prisma.users.findUnique({ where: { id: userId }, select: { id: true, password: true } });
  if (!user) throw notFound("User not found");
  await assertEmailFree(input.email, userId);

  let password: string | undefined;
  if (input.newPassword) {
    if (!(await bcrypt.compare(input.currentPassword ?? "", user.password))) {
      throw badRequest("Current password is incorrect");
    }
    password = await bcrypt.hash(input.newPassword, 10);
  }

  return prisma.users.update({
    where: { id: userId },
    data: {
      ...(input.name ? { name: input.name } : {}),
      ...(input.email ? { email: input.email } : {}),
      // "" clears phone / address; leaving them out keeps them.
      ...(input.phone !== undefined ? { phone: input.phone || null } : {}),
      ...(input.address !== undefined ? { address: input.address || null } : {}),
      ...(password ? { password } : {}),
    },
    select: publicUser,
  });
}

// ---- user administration (Super Admin) ----

export async function listUsers(q: { page: number; limit: number; search: string; role: string; status: string }) {
  const where: Prisma.UsersWhereInput = {
    ...(q.search
      ? {
          OR: [
            { name: { contains: q.search, mode: "insensitive" } },
            { email: { contains: q.search, mode: "insensitive" } },
            { userId: { contains: q.search, mode: "insensitive" } },
          ],
        }
      : {}),
    ...(q.role !== "all" ? { Roles: { name: q.role } } : {}),
    ...(q.status !== "all" ? { status: q.status as "Active" | "Inactive" } : {}),
  };
  const skip = (q.page - 1) * q.limit;
  const [users, total] = await Promise.all([
    prisma.users.findMany({ where, select: publicUser, skip, take: q.limit, orderBy: { id: "desc" } }),
    prisma.users.count({ where }),
  ]);
  return {
    users,
    totalCount: total,
    currentPage: q.page,
    totalPages: Math.ceil(total / q.limit),
    hasNext: skip + q.limit < total,
    hasPrev: q.page > 1,
  };
}

export async function getUser(id: number) {
  const user = await prisma.users.findUnique({
    where: { id },
    select: {
      ...publicUser,
      Sales: { take: 5, orderBy: { id: "desc" }, select: { id: true, saleNo: true, totalAmount: true, createdAt: true } },
      Purchases: { take: 5, orderBy: { id: "desc" }, select: { id: true, purchaseNo: true, totalAmount: true, createdAt: true } },
    },
  });
  if (!user) throw notFound("User not found");
  return user;
}

export async function createUser(input: UserCreate) {
  await assertEmailFree(input.email);
  await assertRole(input.role_id);
  const password = await bcrypt.hash(input.password, 10);
  return prisma.$transaction(async (tx) =>
    tx.users.create({
      data: {
        userId: await nextDocNumber("users", tx),
        name: input.name,
        email: input.email,
        password,
        role_id: input.role_id,
        phone: input.phone || undefined,
        address: input.address || undefined,
        status: input.status,
      },
      select: publicUser,
    }),
  );
}

/** Keep at least one active Super Admin, and don't let admins lock themselves out. */
async function assertNotLastSuperAdmin(targetId: number, actingUserId: number, change: { roleId?: number; status?: string; deleting?: boolean }) {
  const target = await prisma.users.findUnique({ where: { id: targetId }, select: { status: true, Roles: { select: { name: true } } } });
  if (!target || target.Roles?.name !== SUPER_ADMIN || target.status !== "Active") return;

  const losesSuperAdmin =
    change.deleting ||
    change.status === "Inactive" ||
    (change.roleId !== undefined && (await prisma.roles.findUnique({ where: { id: change.roleId } }))?.name !== SUPER_ADMIN);
  if (!losesSuperAdmin) return;

  if (targetId === actingUserId) {
    throw new AppError(409, "You can't deactivate, delete or demote your own Super Admin account", "SELF_LOCKOUT");
  }
  const others = await prisma.users.count({ where: { id: { not: targetId }, status: "Active", Roles: { name: SUPER_ADMIN } } });
  if (others === 0) throw new AppError(409, "At least one active Super Admin must remain", "LAST_SUPER_ADMIN");
}

export async function updateUser(id: number, input: UserUpdate, actingUserId: number) {
  const existing = await prisma.users.findUnique({ where: { id }, select: { id: true } });
  if (!existing) throw notFound("User not found");
  await assertEmailFree(input.email, id);
  await assertRole(input.role_id);
  await assertNotLastSuperAdmin(id, actingUserId, { roleId: input.role_id, status: input.status });

  return prisma.users.update({
    where: { id },
    data: {
      ...(input.name ? { name: input.name } : {}),
      ...(input.email ? { email: input.email } : {}),
      ...(input.role_id ? { role_id: input.role_id } : {}),
      ...(input.phone !== undefined ? { phone: input.phone || null } : {}),
      ...(input.address !== undefined ? { address: input.address || null } : {}),
      ...(input.status ? { status: input.status } : {}),
      ...(input.password ? { password: await bcrypt.hash(input.password, 10) } : {}),
    },
    select: publicUser,
  });
}

/** Spec §4.3: hard delete only when the user has no records; otherwise deactivate. */
export async function deleteUser(id: number, actingUserId: number) {
  const user = await prisma.users.findUnique({
    where: { id },
    select: {
      _count: {
        select: { Sales: true, Purchases: true, Services: true, SalesReturn: true, Exchanges: true, PurchasesReturn: true, expenses: true },
      },
    },
  });
  if (!user) throw notFound("User not found");
  await assertNotLastSuperAdmin(id, actingUserId, { deleting: true });

  const products = await prisma.products.count({ where: { OR: [{ created_by: id }, { updated_by: id }] } });
  const records = Object.values(user._count).reduce((a, b) => a + b, 0) + products;
  if (records > 0) throw badRequest("Cannot delete user with existing records. Deactivate instead.");
  await prisma.users.delete({ where: { id } });
}

export async function setUserStatus(id: number, status: "Active" | "Inactive", actingUserId: number) {
  const existing = await prisma.users.findUnique({ where: { id }, select: { id: true } });
  if (!existing) throw notFound("User not found");
  await assertNotLastSuperAdmin(id, actingUserId, { status });
  return prisma.users.update({ where: { id }, data: { status }, select: publicUser });
}

export async function userStats() {
  const byRoles = (names: string[]) => prisma.users.count({ where: { Roles: { name: { in: names } } } });
  const [totalUsers, activeUsers, inactiveUsers, adminUsers, salesUsers, managerUsers] = await Promise.all([
    prisma.users.count(),
    prisma.users.count({ where: { status: "Active" } }),
    prisma.users.count({ where: { status: "Inactive" } }),
    byRoles(["Admin", "Administrator", SUPER_ADMIN]),
    byRoles(["Sales", "Sales Executive"]),
    byRoles(["Manager", "Store Manager"]),
  ]);
  return {
    totalUsers,
    activeUsers,
    inactiveUsers,
    adminUsers,
    salesUsers,
    managerUsers,
    otherUsers: totalUsers - adminUsers - salesUsers - managerUsers,
  };
}

export function listRoles() {
  return prisma.roles.findMany({ orderBy: { id: "asc" } });
}

// ---- permissions ----

export function listPermissions() {
  return prisma.permissions.findMany({ orderBy: { id: "asc" } });
}

export async function rolePermissions(roleId: number) {
  const role = await prisma.roles.findUnique({
    where: { id: roleId },
    include: { rolePermissions: { include: { Permissions: true } } },
  });
  if (!role) throw notFound("Role not found");
  return role;
}

/** Replace a role's permission map in one transaction (it used to delete first, outside one). */
export async function setRolePermissions(
  roleId: number,
  permissions: { permission_id: number; can_view: boolean; can_create: boolean; can_edit: boolean; can_delete: boolean }[],
) {
  await rolePermissions(roleId);
  await prisma.$transaction([
    prisma.rolePermissions.deleteMany({ where: { role_id: roleId } }),
    prisma.rolePermissions.createMany({ data: permissions.map((p) => ({ role_id: roleId, ...p })) }),
  ]);
}

export async function userPermissions(userId: number) {
  const user = await prisma.users.findUnique({
    where: { id: userId },
    select: { permissionOverrides: true, Roles: { include: { rolePermissions: { include: { Permissions: true } } } } },
  });
  if (!user) throw notFound("User not found");
  let userOverrides = null;
  if (user.permissionOverrides) {
    try {
      userOverrides = typeof user.permissionOverrides === "string" ? JSON.parse(user.permissionOverrides) : user.permissionOverrides;
    } catch (error) {
      console.error("Error parsing permissionOverrides:", error);
    }
  }
  return { rolePermissions: user.Roles?.rolePermissions ?? [], userOverrides };
}

export async function setUserOverrides(userId: number, overrides: unknown) {
  const user = await prisma.users.findUnique({ where: { id: userId }, select: { id: true } });
  if (!user) throw notFound("User not found");
  await prisma.users.update({ where: { id: userId }, data: { permissionOverrides: JSON.stringify(overrides ?? null) } });
}
