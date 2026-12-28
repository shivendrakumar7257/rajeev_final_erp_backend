import type { NextFunction, Request, Response } from 'express';
import { ApiError } from '../utils/apiError.js';

export function notFoundMiddleware(req: Request, _res: Response, next: NextFunction): void {
  next(ApiError.notFound(`Route ${req.method} ${req.originalUrl} not found`, 'ROUTE_NOT_FOUND'));
}
