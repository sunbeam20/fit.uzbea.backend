import { z } from "zod";
import { positiveId, requiredText } from "../../lib/http";

const email = z.string({ required_error: "Email is required" }).trim().toLowerCase().email("Enter a valid email address");
const password = z.string({ required_error: "Password is required" }).min(6, "Password must be at least 6 characters long");
const optionalText = z.string().trim().optional();
const status = z.enum(["Active", "Inactive"]);

export const registerBody = z
  .object({
    name: requiredText("Name"),
    email,
    password,
    password_confirmation: z.string({ required_error: "Confirm your password" }),
  })
  .refine((b) => b.password === b.password_confirmation, { message: "Passwords do not match", path: ["password_confirmation"] });

export const loginBody = z.object({
  email: z.string({ required_error: "Email and password are required" }).trim().toLowerCase().min(1, "Email and password are required"),
  password: z.string({ required_error: "Email and password are required" }).min(1, "Email and password are required"),
});

export const profileUpdate = z
  .object({
    name: optionalText,
    email: email.optional(),
    phone: optionalText,
    address: optionalText,
    currentPassword: z.string().optional(),
    newPassword: password.optional(),
  })
  .refine((b) => !b.newPassword || Boolean(b.currentPassword), {
    message: "Current password is required to set new password",
    path: ["currentPassword"],
  });
export type ProfileUpdate = z.infer<typeof profileUpdate>;

export const userCreate = z.object({
  name: requiredText("Name"),
  email,
  password,
  role_id: positiveId,
  phone: optionalText,
  address: optionalText,
  status: status.default("Active"),
});
export type UserCreate = z.infer<typeof userCreate>;

export const userUpdate = z.object({
  name: optionalText,
  email: email.optional(),
  /** Admin password reset (optional). */
  password: password.optional(),
  role_id: positiveId.optional(),
  phone: optionalText,
  address: optionalText,
  status: status.optional(),
});
export type UserUpdate = z.infer<typeof userUpdate>;

export const userListQuery = z.object({
  page: z.coerce.number().int().min(1).catch(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).catch(10).default(10),
  search: z.string().trim().optional().default(""),
  role: z.string().trim().optional().default("all"),
  status: z.string().trim().optional().default("all"),
});

// ---- permissions ----

export const rolePermissionsBody = z.object({
  role_id: positiveId,
  permissions: z.array(
    z.object({
      permission_id: positiveId,
      can_view: z.boolean().optional().default(false),
      can_create: z.boolean().optional().default(false),
      can_edit: z.boolean().optional().default(false),
      can_delete: z.boolean().optional().default(false),
    }),
  ),
});

export const userOverridesBody = z.object({ overrides: z.unknown() });
export const roleIdParams = z.object({ roleId: positiveId });
export const userIdParams = z.object({ userId: positiveId });
