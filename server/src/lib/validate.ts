import type { RequestHandler } from "express";
import type { ZodTypeAny, z } from "zod";

type Schemas = {
  body?: ZodTypeAny;
  query?: ZodTypeAny;
  params?: ZodTypeAny;
};

/**
 * Validate request parts with zod. Parsed (coerced, defaulted) values replace
 * the originals; failures go to the error handler as a 400 with field errors.
 *
 * Express 5 makes req.query a getter, so the parsed query is stored on
 * res.locals.query instead of being assigned back.
 */
export function validate(schemas: Schemas): RequestHandler {
  return (req, res, next) => {
    if (schemas.params) req.params = schemas.params.parse(req.params);
    if (schemas.query) res.locals.query = schemas.query.parse(req.query);
    if (schemas.body) req.body = schemas.body.parse(req.body ?? {});
    next();
  };
}

/** Read the query that validate() parsed. */
export function parsedQuery<S extends ZodTypeAny>(res: { locals: Record<string, unknown> }): z.infer<S> {
  return res.locals.query as z.infer<S>;
}
