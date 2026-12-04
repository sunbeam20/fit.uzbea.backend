import jwt, { type SignOptions } from "jsonwebtoken";
import { env } from "../config/env";

export type TokenPayload = {
  userId: number;
  email: string;
  role?: string | null;
};

export function signToken(payload: TokenPayload): string {
  return jwt.sign(payload, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN as SignOptions["expiresIn"],
  });
}

/** Throws if the token is invalid or expired. */
export function verifyToken(token: string): TokenPayload {
  return jwt.verify(token, env.JWT_SECRET) as TokenPayload;
}

/** Bearer token from the Authorization header, or null. */
export function bearerToken(header: string | undefined): string | null {
  if (!header || !header.startsWith("Bearer ")) return null;
  const token = header.slice("Bearer ".length).trim();
  return token || null;
}
