import type { RequestHandler } from 'express';
import type { ZodType } from 'zod';

interface Schemas {
  body?: ZodType;
  query?: ZodType;
  params?: ZodType;
}

/**
 * Validates and replaces req.body / req.query / req.params with the parsed (typed, coerced) values.
 * Failures are thrown as ZodError and rendered by the global error handler (400 with field messages).
 */
export function validate(schemas: Schemas): RequestHandler {
  return (req, _res, next) => {
    try {
      if (schemas.body) req.body = schemas.body.parse(req.body);
      if (schemas.query) Object.defineProperty(req, 'query', { value: schemas.query.parse(req.query), writable: true });
      if (schemas.params) Object.defineProperty(req, 'params', { value: schemas.params.parse(req.params), writable: true });
      next();
    } catch (err) {
      next(err);
    }
  };
}
