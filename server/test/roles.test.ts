import { describe, expect, it } from "vitest";
import { POLICIES, VIEW_ONLY, expandRoles, roleAllowed } from "../src/auth/roles";

describe("role aliases", () => {
  it("Admin covers Administrator and Super Admin", () => {
    expect([...expandRoles(["Admin"])].sort()).toEqual(["Admin", "Administrator", "Super Admin"]);
  });

  it("Super Admin listed alone does not pull in Admin", () => {
    expect([...expandRoles(["Super Admin"])]).toEqual(["Super Admin"]);
  });

  it("Sales covers Sales Executive but not Sales Manager", () => {
    expect(roleAllowed("Sales Executive", ["Sales"])).toBe(true);
    expect(roleAllowed("Sales Manager", ["Sales"])).toBe(false);
  });

  it("Manager covers Store Manager only", () => {
    expect(roleAllowed("Store Manager", ["Manager"])).toBe(true);
    expect(roleAllowed("Purchase Manager", ["Manager"])).toBe(false);
  });

  it("Super Admin passes every policy; missing role passes none", () => {
    for (const roles of Object.values(POLICIES)) {
      expect(roleAllowed("Super Admin", roles)).toBe(true);
      expect(roleAllowed(undefined, roles)).toBe(false);
    }
  });

  it("View Only passes no policy", () => {
    for (const roles of Object.values(POLICIES)) {
      expect(roleAllowed(VIEW_ONLY, roles)).toBe(false);
    }
  });

  it("policies follow spec §8", () => {
    expect(roleAllowed("Sales Executive", POLICIES.salesWrite)).toBe(true);
    expect(roleAllowed("Sales Executive", POLICIES.purchaseWrite)).toBe(false);
    expect(roleAllowed("Inventory Manager", POLICIES.productWrite)).toBe(true);
    expect(roleAllowed("Service Technician", POLICIES.serviceWrite)).toBe(true);
    expect(roleAllowed("Accountant", POLICIES.expenseWrite)).toBe(true);
    expect(roleAllowed("Store Manager", POLICIES.inventoryReconcile)).toBe(false);
  });
});
