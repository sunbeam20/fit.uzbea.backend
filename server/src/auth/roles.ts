/**
 * Role names, their aliases, and which roles may do what (spec §8).
 * Route guards and the frontend navigation both read from here,
 * so "who can do X" is decided in one place.
 */

export const SUPER_ADMIN = "Super Admin";

/** Given to public sign-ups. In no policy below, so it can read but never write. */
export const VIEW_ONLY = "View Only";

/** Each group lists names that mean the same role. */
const ALIAS_GROUPS: string[][] = [
  ["Admin", "Administrator", SUPER_ADMIN],
  ["Sales", "Sales Executive"],
  ["Sales Manager"],
  // Store Manager only — Purchase / Inventory / Sales managers are separate roles.
  ["Manager", "Store Manager"],
  ["Purchase", "Purchase Manager"],
  ["Inventory", "Inventory Manager"],
  ["Technician", "Service Technician"],
  ["Accountant"],
  ["Customer Support"],
];

/**
 * Expand role names to every alias they stand for.
 * "Super Admin" listed alone does not pull in Admin or Administrator.
 */
export function expandRoles(roles: readonly string[]): Set<string> {
  const allowed = new Set<string>();
  for (const role of roles) {
    allowed.add(role);
    if (role.toLowerCase() === SUPER_ADMIN.toLowerCase()) continue;
    const group = ALIAS_GROUPS.find((names) =>
      names.some((name) => name.toLowerCase() === role.toLowerCase()),
    );
    group?.forEach((name) => allowed.add(name));
  }
  return allowed;
}

/** True when the role may act. Super Admin may always act. */
export function roleAllowed(role: string | null | undefined, allowed: readonly string[]): boolean {
  if (!role) return false;
  if (role === SUPER_ADMIN) return true;
  return expandRoles(allowed).has(role);
}

const SALES = ["Sales", "Sales Manager"];
const PURCHASE = ["Purchase", "Inventory"];
const MANAGEMENT = ["Manager", "Admin"];

/** Named permissions for mutating routes (spec §8 "Role gate patterns"). */
export const POLICIES = {
  productWrite: ["Inventory", "Purchase", ...MANAGEMENT],
  productDelete: MANAGEMENT,
  inventoryReconcile: ["Admin"],
  salesWrite: [...SALES, ...MANAGEMENT],
  purchaseWrite: [...PURCHASE, ...MANAGEMENT],
  serviceWrite: ["Technician", ...SALES, ...MANAGEMENT],
  expenseWrite: ["Accountant", ...SALES, ...MANAGEMENT],
  customerWrite: [...SALES, "Customer Support", ...MANAGEMENT],
  masterDataWrite: [...PURCHASE, ...MANAGEMENT],
  recordDelete: MANAGEMENT,
  /** User accounts: Super Admin only (spec §8 lets us choose; this is the current rule). */
  usersAdmin: [SUPER_ADMIN],
  /** Reports and profit figures (cost prices, margins, dues). */
  reportsView: ["Accountant", ...MANAGEMENT],
  /** Role permission maps and per-user overrides. */
  permissionsAdmin: ["Admin"],
} as const satisfies Record<string, readonly string[]>;

export type PolicyName = keyof typeof POLICIES;
