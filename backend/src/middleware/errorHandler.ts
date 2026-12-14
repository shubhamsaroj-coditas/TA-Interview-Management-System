import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { AppError, type FieldError } from '../errors/AppError.js';

export interface ErrorBody {
  timestamp: string;
  status: number;
  code: string;
  message: string;
  details?: FieldError[];
  path: string;
}

function body(status: number, code: string, message: string, path: string, details?: FieldError[]): ErrorBody {
  return { timestamp: new Date().toISOString(), status, code, message, ...(details ? { details } : {}), path };
}

export const notFoundHandler: RequestHandler = (req, res) => {
  res.status(404).json(body(404, 'NOT_FOUND', `No route for ${req.method} ${req.path}`, req.originalUrl));
};

/** Single place that turns any error into a safe JSON response. Never leaks stack traces or SQL. */
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  const path = req.originalUrl;

  if (err instanceof AppError) {
    res.status(err.status).json(body(err.status, err.code, err.message, path, err.details));
    return;
  }
  if (err instanceof ZodError) {
    const details = err.issues.map((i) => ({ field: i.path.join('.') || '(root)', message: i.message }));
    res.status(400).json(body(400, 'VALIDATION_ERROR', 'Validation failed', path, details));
    return;
  }
  if (err?.type === 'entity.parse.failed') {
    res.status(400).json(body(400, 'BAD_REQUEST', 'Request body is not valid JSON', path));
    return;
  }
  if (err?.type === 'entity.too.large') {
    res.status(413).json(body(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large', path));
    return;
  }
  // better-sqlite3 constraint failures
  if (typeof err?.code === 'string' && err.code.startsWith('SQLITE_CONSTRAINT')) {
    const unique = err.code === 'SQLITE_CONSTRAINT_UNIQUE' || err.code === 'SQLITE_CONSTRAINT_PRIMARYKEY';
    res
      .status(409)
      .json(
        body(
          409,
          'CONFLICT',
          unique ? 'A record with the same unique value already exists' : 'The change violates a data integrity rule',
          path,
        ),
      );
    return;
  }

  console.error('[unhandled error]', err);
  res.status(500).json(body(500, 'INTERNAL_ERROR', 'An unexpected error occurred', path));
};
