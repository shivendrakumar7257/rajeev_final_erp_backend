import type { NextFunction, Request, Response } from 'express';
import { type ZodType, ZodError } from 'zod';
import { ApiError } from '../utils/apiError.js';

export interface RequestSchemas {
  body?: ZodType;
  params?: ZodType;
  query?: ZodType;
}

export function validate(schemas: RequestSchemas) {
  return (req: Request, res: Response, next: NextFunction): void => {
    try {
      res.locals.validated = res.locals.validated ?? {};

      if (schemas.body) {
        const parsedBody = schemas.body.parse(req.body ?? {});
        req.body = parsedBody;
        res.locals.validated.body = parsedBody;
      }

      if (schemas.params) {
        const parsedParams = schemas.params.parse(req.params);
        res.locals.validated.params = parsedParams;
      }

      if (schemas.query) {
        const parsedQuery = schemas.query.parse(req.query);
        res.locals.validated.query = parsedQuery;
      }

      next();
    } catch (err) {
      if (err instanceof ZodError) {
        const errors = err.issues.map((issue) => {
          // Provide friendlier message for unrecognized keys in strict objects
          if (issue.code === 'unrecognized_keys') {
            return {
              field: issue.keys.join(', ') || 'body',
              message: `Unrecognized field(s): ${issue.keys.join(', ')}`,
            };
          }
          return {
            field: issue.path.join('.') || 'request',
            message: issue.message,
          };
        });
        next(ApiError.validation(errors));
        return;
      }
      next(err);
    }
  };
}
