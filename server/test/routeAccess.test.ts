import fs from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import app, { apiRoutes } from "../src/app";
import { prisma } from "../src/lib/prisma";
import { collectRouteAccess } from "./routeAccess";

/**
 * Who may call each route. The snapshot was recorded before the phase 3
 * module rewrite; any change to access must be deliberate and show up here.
 * Re-record with: UPDATE_ROUTE_SNAPSHOT=1 npx vitest run test/routeAccess.test.ts
 */
const SNAPSHOT = path.join(__dirname, "fixtures", "route-access.json");

afterAll(() => prisma.$disconnect());

describe("route access", () => {
  const current = collectRouteAccess(app, apiRoutes);

  it("finds the routes", () => {
    expect(current.length).toBeGreaterThan(80);
  });

  it("every route except public auth endpoints requires login", () => {
    const publicRoutes = current.filter((r) => !r.auth).map((r) => `${r.method} ${r.path}`);
    expect(publicRoutes).toEqual([
      "POST /api/auth/login",
      "POST /api/auth/logout",
      "POST /api/auth/register",
    ]);
  });

  it("matches the recorded access snapshot", () => {
    if (process.env.UPDATE_ROUTE_SNAPSHOT) {
      fs.mkdirSync(path.dirname(SNAPSHOT), { recursive: true });
      fs.writeFileSync(SNAPSHOT, JSON.stringify(current, null, 1) + "\n");
    }
    const recorded = JSON.parse(fs.readFileSync(SNAPSHOT, "utf8"));
    expect(current).toEqual(recorded);
  });
});
