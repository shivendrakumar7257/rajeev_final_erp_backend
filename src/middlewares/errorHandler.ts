import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { env } from '../config/env.js';
import { logger, redactVerificationUrl, sanitizeForLog } from '../config/logger.js';
import { ApiError } from '../utils/apiError.js';
import { sendError } from '../utils/response.js';

interface NodeBodyParserError extends Error {
  status?: number;
  statusCode?: number;
  type?: string;
}

interface PrismaLikeError extends Error {
  code?: string;
  meta?: Record<string, unknown>;
}

function isBodyParserError(err: unknown): err is NodeBodyParserError {
  return (
    err instanceof SyntaxError ||
    (typeof err === 'object' &&
      err !== null &&
      'type' in err &&
      typeof (err as NodeBodyParserError).type === 'string')
  );
}

function isPrismaKnownError(err: unknown): err is PrismaLikeError {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    typeof (err as PrismaLikeError).code === 'string' &&
    /^P\d{4}$/.test((err as PrismaLikeError).code ?? '')
  );
}

export function errorHandlerMiddleware(
  err: unknown,
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (res.headersSent) {
    next(err);
    return;
  }

  const requestId = res.locals.requestId ?? 'unknown';

  if (err instanceof ApiError) {
    if (!err.isOperational || err.statusCode >= 500) {
      logger.error(
        { requestId, err: { name: err.name, message: err.message, code: err.code } },
        'Operational server error',
      );
    } else if (err.statusCode === 401 || err.statusCode === 403 || err.statusCode === 429) {
      logger.warn(
        { requestId, method: req.method, path: redactVerificationUrl(req.originalUrl), code: err.code },
        err.message,
      );
    }
    sendError(res, err.statusCode, err.code, err.message, err.errors);
    return;
  }

  if (err instanceof ZodError) {
    const errors = err.issues.map((issue) => ({
      field: issue.path.join('.') || 'body',
      message: issue.message,
    }));
    sendError(res, 422, 'VALIDATION_ERROR', 'Validation failed', errors);
    return;
  }

  if (isBodyParserError(err)) {
    if (err.type === 'entity.too.large' || err.status === 413) {
      sendError(res, 413, 'PAYLOAD_TOO_LARGE', 'Request payload exceeds the maximum allowed size');
      return;
    }
    if (err instanceof SyntaxError && (err.status === 400 || err.statusCode === 400)) {
      sendError(res, 400, 'INVALID_JSON', 'Malformed JSON in request body');
      return;
    }
  }

  if (isPrismaKnownError(err)) {
    logger.error(
      { requestId, prismaCode: err.code, meta: sanitizeForLog(err.meta) },
      'Database request error',
    );
    if (err.code === 'P2002') {
      sendError(res, 409, 'RESOURCE_CONFLICT', 'A record with the provided value already exists');
      return;
    }
    if (err.code === 'P2025') {
      sendError(res, 404, 'RESOURCE_NOT_FOUND', 'Requested record was not found');
      return;
    }
    sendError(res, 500, 'DATABASE_ERROR', 'A database error occurred');
    return;
  }

  // Fallback: never expose stack traces, connection strings, or internal details in production
  const errorObj = err instanceof Error ? err : new Error(String(err));
  logger.error(
    {
      requestId,
      method: req.method,
      path: redactVerificationUrl(req.originalUrl),
      err: {
        name: errorObj.name,
        message: sanitizeForLog(errorObj.message),
        ...(env.IS_PRODUCTION ? {} : { stack: errorObj.stack }),
      },
    },
    'Unhandled application error',
  );

  sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error');
}
