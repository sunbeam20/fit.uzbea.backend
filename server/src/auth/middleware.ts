import type { NextFunction, Request, Response } from "express";
import { prisma } from "../lib/prisma";
import { bearerToken, verifyToken } from "./jwt";
import { POLICIES, roleAllowed, type PolicyName } from "./roles";

export interface AuthRequest extends Request {
  // The Users row with its Roles relation; controllers read req.user.id / req.user.Roles.name.
  user?: any;
}

/** Requires a valid Bearer token for an Active user; sets req.user. */
export const authenticate = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const token = bearerToken(req.header("Authorization"));
  if (!token) {
    res.status(401).json({ success: false, message: "No token provided" });
    return;
  }

  let userId: number;
  try {
    userId = verifyToken(token).userId;
  } catch {
    res.status(401).json({ success: false, message: "Invalid or expired token" });
    return;
  }

  try {
    const user = await prisma.users.findUnique({
      where: { id: userId },
      include: { Roles: true },
    });

    if (!user) {
      res.status(401).json({ success: false, message: "User not found" });
      return;
    }
    if (user.status !== "Active") {
      res.status(403).json({ success: false, message: "Account is inactive" });
      return;
    }

    req.user = user;
    next();
  } catch (error) {
    console.error("Authentication error:", error);
    res.status(500).json({ success: false, message: "Server error during authentication" });
  }
};

/** Allow only the listed roles (and their aliases). Super Admin always passes. */
export const authorize = (roles: readonly string[]) => {
  const guard = (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      res.status(401).json({ success: false, message: "Authentication required" });
      return;
    }
    if (!roleAllowed(req.user.Roles?.name, roles)) {
      res.status(403).json({ success: false, message: "Insufficient permissions" });
      return;
    }
    next();
  };
  // Read by test/routeAccess to check who may call each route.
  return Object.assign(guard, { allowedRoles: [...roles] });
};

/** authorize() by policy name, e.g. requirePolicy("salesWrite"). */
export const requirePolicy = (policy: PolicyName) => authorize(POLICIES[policy]);
