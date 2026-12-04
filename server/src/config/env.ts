import dotenv from "dotenv";
import { z } from "zod";

dotenv.config();

const DEFAULT_ORIGINS =
  "http://localhost:3000,https://fit-uzbea-frontend.vercel.app,https://fit.uzbea.com";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  JWT_SECRET: z
    .string({ required_error: "JWT_SECRET is required" })
    .min(16, "JWT_SECRET must be at least 16 characters"),
  JWT_EXPIRES_IN: z.string().default("24h"),
  CORS_ORIGINS: z.string().default(DEFAULT_ORIGINS),
  PORT: z.coerce.number().int().positive().default(3001),
  HOST: z.string().default("0.0.0.0"),
  VERCEL: z.string().optional(),
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  const problems = parsed.error.issues
    .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
    .join("\n");
  // Refuse to start: a missing secret would otherwise let anyone forge tokens.
  throw new Error(`Invalid server configuration:\n${problems}`);
}

export const env = {
  ...parsed.data,
  corsOrigins: parsed.data.CORS_ORIGINS.split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
};
