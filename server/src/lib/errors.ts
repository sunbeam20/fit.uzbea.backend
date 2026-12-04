import type { ErrorRequestHandler, RequestHandler, Response } from "express";
import { ZodError } from "zod";
import { Prisma } from "../../generated/prisma";

/**
 * An error with a message that is safe to show the user.
 * Services throw these; the error handler turns them into responses
 * in the shape the API already uses: { success: false, message }.
 */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
    public readonly details?: unknown,
    /** Extra top-level response fields kept from the pre-redesign API (e.g. duplicates). */
    public readonly extra?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const badRequest = (message: string, details?: unknown) =>
  new AppError(400, message, "BAD_REQUEST", details);
export const notFound = (message: string) => new AppError(404, message, "NOT_FOUND");
export const conflict = (message: string) => new AppError(409, message, "CONFLICT");

/** Turn zod issues into "{field}: {message}" lines the UI can show. */
export function formatZodError(error: ZodError) {
  return error.issues.map((issue) => ({
    field: issue.path.join("."),
    message: issue.message,
  }));
}

/**
 * Error body. Older endpoints answered with { message } and others with
 * { error }; both carry the same user-facing text so every client keeps working.
 */
function send(res: Response, status: number, message: string, extra: Record<string, unknown> = {}) {
  res.status(status).json({ success: false, message, error: message, ...extra });
}

export const notFoundHandler: RequestHandler = (req, res) => {
  send(res, 404, `No route for ${req.method} ${req.path}`);
};

/**
 * Last middleware. Logs the raw error and sends a user-friendly message;
 * raw database text never reaches the client.
 */
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (res.headersSent) return;

  if (err instanceof AppError) {
    send(res, err.status, err.message, {
      ...(err.code ? { code: err.code } : {}),
      ...(err.details !== undefined ? { errors: err.details } : {}),
      ...err.extra,
    });
    return;
  }

  if (err instanceof ZodError) {
    const errors = formatZodError(err);
    // Field messages already name the field ("Category name is required").
    send(res, 400, errors[0]?.message ?? "Invalid request", { code: "VALIDATION", errors });
    return;
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") {
      send(res, 409, "A record with this value already exists", { code: "DUPLICATE" });
      return;
    }
    if (err.code === "P2025") {
      send(res, 404, "Record not found", { code: "NOT_FOUND" });
      return;
    }
    if (err.code === "P2003") {
      send(res, 409, "This record is still used by other records", { code: "IN_USE" });
      return;
    }
  }

  if (err?.type === "entity.parse.failed") {
    send(res, 400, "Request body is not valid JSON", { code: "BAD_JSON" });
    return;
  }

  console.error("Unhandled error:", err);
  send(res, 500, "Something went wrong. Try again.");
};
