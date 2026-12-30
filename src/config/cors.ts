import type { CorsOptions } from 'cors';
import { env } from './env.js';
import { ApiError } from '../utils/apiError.js';

const allowedOriginsSet = new Set(env.CORS_ORIGINS);

export function isOriginAllowed(origin: string | undefined): boolean {
  if (!origin) return true;
  return allowedOriginsSet.has(origin);
}

export const corsOptions: CorsOptions = {
  origin(origin, callback) {
    // Non-browser clients (curl, server-to-server, mobile apps) omit Origin header
    if (!origin) {
      callback(null, true);
      return;
    }
    if (allowedOriginsSet.has(origin)) {
      callback(null, true);
      return;
    }
    callback(
      new ApiError({
        statusCode: 403,
        code: 'CORS_ORIGIN_DENIED',
        message: 'Origin is not allowed by CORS policy',
      }),
    );
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'X-Request-Id',
    'X-CSRF-Token',
    'X-Website-Code',
    'X-Website-Api-Key',
    'X-Guest-Token',
    'Idempotency-Key',
    'X-Idempotency-Key',
    env.CSRF_HEADER_NAME,
  ],
  exposedHeaders: ['X-Request-Id', 'Retry-After'],
  maxAge: 600,
};
