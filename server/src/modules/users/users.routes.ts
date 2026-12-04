import { Router, type Request, type Response } from "express";
import { authenticate, requirePolicy, type AuthRequest } from "../../auth/middleware";
import { idParams } from "../../lib/http";
import { parsedQuery, validate } from "../../lib/validate";
import {
  loginBody,
  profileUpdate,
  registerBody,
  roleIdParams,
  rolePermissionsBody,
  userCreate,
  userIdParams,
  userListQuery,
  userOverridesBody,
  userUpdate,
} from "./users.schema";
import * as users from "./users.service";

// Response shapes are the pre-redesign ones.

const getProfile = async (req: AuthRequest, res: Response) => {
  res.json({ success: true, user: await users.getProfile(req.user.id) });
};
const putProfile = async (req: AuthRequest, res: Response) => {
  const user = await users.updateProfile(req.user.id, req.body);
  res.json({ success: true, user, message: "Profile updated successfully" });
};

/** /api/auth */
export const authRouter = Router();
authRouter.post("/register", validate({ body: registerBody }), async (req, res: Response) => {
  res.json(await users.register(req.body));
});
authRouter.post("/login", validate({ body: loginBody }), async (req, res: Response) => {
  res.json(await users.login(req.body.email, req.body.password));
});
// Tokens are stateless (24h); the client discards its copy.
authRouter.post("/logout", (_req, res: Response) => {
  res.json({ message: "Logged out successfully" });
});
authRouter.get("/me", authenticate, getProfile);
authRouter.put("/profile", authenticate, validate({ body: profileUpdate }), putProfile);

/** /api/users */
export const usersRouter = Router();
usersRouter.get("/profile", authenticate, getProfile);
usersRouter.put("/profile", authenticate, validate({ body: profileUpdate }), putProfile);

usersRouter.use(authenticate);
usersRouter.use(requirePolicy("usersAdmin"));

const id = (req: Request) => Number(req.params.id);
const byId = validate({ params: idParams });

usersRouter.get("/", validate({ query: userListQuery }), async (_req, res: Response) => {
  res.json({ success: true, ...(await users.listUsers(parsedQuery<typeof userListQuery>(res))) });
});
usersRouter.get("/stats", async (_req, res: Response) => {
  res.json({ success: true, stats: await users.userStats() });
});
usersRouter.get("/roles", async (_req, res: Response) => {
  res.json({ success: true, roles: await users.listRoles() });
});
usersRouter.get("/:id", byId, async (req, res: Response) => {
  res.json({ success: true, user: await users.getUser(id(req)) });
});
usersRouter.post("/", validate({ body: userCreate }), async (req, res: Response) => {
  res.status(201).json({ success: true, user: await users.createUser(req.body), message: "User created successfully" });
});
usersRouter.put("/:id", validate({ params: idParams, body: userUpdate }), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, user: await users.updateUser(id(req), req.body, req.user.id), message: "User updated successfully" });
});
usersRouter.delete("/:id", byId, async (req: AuthRequest, res: Response) => {
  await users.deleteUser(id(req), req.user.id);
  res.json({ success: true, message: "User deleted successfully" });
});
usersRouter.put("/:id/deactivate", byId, async (req: AuthRequest, res: Response) => {
  res.json({ success: true, user: await users.setUserStatus(id(req), "Inactive", req.user.id), message: "User deactivated successfully" });
});
usersRouter.put("/:id/activate", byId, async (req: AuthRequest, res: Response) => {
  res.json({ success: true, user: await users.setUserStatus(id(req), "Active", req.user.id), message: "User activated successfully" });
});

/** /api/permission */
export const permissionsRouter = Router();
permissionsRouter.use(authenticate);

// Roles for the permission editor (Admins edit permissions but can't open /users/roles).
permissionsRouter.get("/roles", requirePolicy("permissionsAdmin"), async (_req, res: Response) => {
  res.json({ success: true, roles: await users.listRoles() });
});
permissionsRouter.get("/permissions", requirePolicy("permissionsAdmin"), async (_req, res: Response) => {
  res.json({ success: true, permissions: await users.listPermissions() });
});
permissionsRouter.get("/roles/:roleId/permissions", requirePolicy("permissionsAdmin"), validate({ params: roleIdParams }), async (req, res: Response) => {
  res.json({ success: true, role: await users.rolePermissions(Number(req.params.roleId)) });
});
permissionsRouter.put("/roles/permissions", requirePolicy("permissionsAdmin"), validate({ body: rolePermissionsBody }), async (req, res: Response) => {
  await users.setRolePermissions(req.body.role_id, req.body.permissions);
  res.json({ success: true, message: "Role permissions updated successfully" });
});
// Readable by any logged-in user, as before (kept pending a decision; see REDESIGN_PLAN).
permissionsRouter.get("/users/:userId/permissions", validate({ params: userIdParams }), async (req, res: Response) => {
  res.json({ success: true, ...(await users.userPermissions(Number(req.params.userId))) });
});
permissionsRouter.put(
  "/users/:userId/permissions",
  requirePolicy("permissionsAdmin"),
  validate({ params: userIdParams, body: userOverridesBody }),
  async (req, res: Response) => {
    await users.setUserOverrides(Number(req.params.userId), req.body.overrides);
    res.json({ success: true, message: "User permission overrides updated successfully" });
  },
);
