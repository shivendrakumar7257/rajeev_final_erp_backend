import type { Response } from 'express';
import type { ValidationErrorDetail } from './apiError.js';

export interface SuccessEnvelope<T> {
  success: true;
  message: string;
  data: T;
  meta?: Record<string, unknown>;
  requestId: string;
}

export interface ErrorEnvelope {
  success: false;
  message: string;
  code: string;
  errors?: ValidationErrorDetail[];
  requestId: string;
}

export function sendSuccess<T>(
  res: Response,
  statusCode: number,
  message: string,
  data: T,
  meta?: Record<string, unknown>,
): Response {
  const requestId = res.locals.requestId ?? 'unknown';
  const payload: SuccessEnvelope<T> = {
    success: true,
    message,
    data,
    ...(meta !== undefined ? { meta } : {}),
    requestId,
  };
  return res.status(statusCode).json(payload);
}

export function sendError(
  res: Response,
  statusCode: number,
  code: string,
  message: string,
  errors?: ValidationErrorDetail[],
): Response {
  const requestId = res.locals.requestId ?? 'unknown';
  const payload: ErrorEnvelope = {
    success: false,
    message,
    code,
    ...(errors && errors.length > 0 ? { errors } : {}),
    requestId,
  };
  return res.status(statusCode).json(payload);
}
