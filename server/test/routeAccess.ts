import type { Express } from "express";
import { authenticate } from "../src/auth/middleware";
import { expandRoles } from "../src/auth/roles";

export type RouteAccess = {
  method: string;
  path: string;
  /** Requires a logged-in user. */
  auth: boolean;
  /** Roles allowed (aliases expanded, sorted), or null when any logged-in user may call it. */
  roles: string[] | null;
};

type Layer = {
  name?: string;
  handle: any;
  route?: { path: string; methods: Record<string, boolean>; stack: Layer[] };
  matchers?: unknown;
  regexp?: RegExp;
  path?: string;
};

function isAuthenticate(handle: unknown) {
  return handle === authenticate;
}

function rolesOf(handles: unknown[]): string[] | null {
  // Every authorize() in the chain must pass: intersect their expanded sets.
  const sets: Set<string>[] = handles
    .map((handle) => (handle as { allowedRoles?: string[] })?.allowedRoles)
    .filter((roles): roles is string[] => Array.isArray(roles))
    .map((roles) => expandRoles(roles));
  if (sets.length === 0) return null;
  const [first, ...rest] = sets;
  return [...first].filter((role) => rest.every((set) => set.has(role))).sort();
}

/** Walk the Express app and list each route with who may call it. */
export function collectRouteAccess(app: Express, mounts: Record<string, unknown>): RouteAccess[] {
  const result: RouteAccess[] = [];
  const appStack: Layer[] = (app as any).router?.stack ?? (app as any)._router?.stack ?? [];

  const prefixOf = new Map<unknown, string>();
  for (const [prefix, router] of Object.entries(mounts)) prefixOf.set(router, prefix);

  // App-level middleware before a mount (e.g. authenticate on a mount) applies to it.
  for (const layer of appStack) {
    const prefix = prefixOf.get(layer.handle);
    if (prefix === undefined) continue;

    const routerStack: Layer[] = layer.handle.stack;
    const before: unknown[] = [];
    for (const inner of routerStack) {
      if (!inner.route) {
        before.push(inner.handle);
        continue;
      }
      const chain = [...before, ...inner.route.stack.map((l) => l.handle)];
      for (const method of Object.keys(inner.route.methods)) {
        result.push({
          method: method.toUpperCase(),
          path: prefix + (inner.route.path === "/" ? "" : inner.route.path),
          auth: chain.some(isAuthenticate),
          roles: rolesOf(chain),
        });
      }
    }
  }
  return result.sort((a, b) => (a.path + a.method).localeCompare(b.path + b.method));
}
