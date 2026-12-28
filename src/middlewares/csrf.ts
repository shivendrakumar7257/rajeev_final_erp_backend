import type { NextFunction, Request, Response } from 'express';
import { isOriginAllowed } from '../config/cors.js';
import { env } from '../config/env.js';
import { ApiError } from '../utils/apiError.js';
import { timingSafeEqualStrings } from '../utils/token.js';

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function extractOriginFromReferer(referer: string): string | null {
  try {
    return new URL(referer).origin;
  } catch {
    return null;
  }
}

/**
 * Protects cookie-authenticated endpoints against CSRF:
 * 1. Strict Origin/Referer allowlist check whenever Origin or Referer is present.
 * 2. Double-submit CSRF token validation for browser requests (when Origin/Referer is present
 *    or when a CSRF cookie exists alongside the refresh cookie).
 *
 * Non-browser API clients (curl, Postman, Supertest without browser headers) that do not
 * send Origin/Referer and do not send mismatched CSRF cookies remain usable for testing,
 * while browsers always send Origin on cross-origin/state-changing fetch requests.
 */
export function csrfProtection(options: { requireCsrfToken?: boolean } = {}) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!STATE_CHANGING_METHODS.has(req.method.toUpperCase())) {
      next();
      return;
    }

    const originHeader = req.header('origin');
    const refererHeader = req.header('referer');

    if (originHeader) {
      if (!isOriginAllowed(originHeader)) {
        next(ApiError.forbidden('Request origin is not permitted', 'CSRF_ORIGIN_DENIED'));
        return;
      }
    } else if (refererHeader) {
      const refererOrigin = extractOriginFromReferer(refererHeader);
      if (!refererOrigin || !isOriginAllowed(refererOrigin)) {
        next(ApiError.forbidden('Request referer is not permitted', 'CSRF_ORIGIN_DENIED'));
        return;
      }
    }

    const isBrowserContext = Boolean(originHeader || refererHeader);
    const cookies = (req.cookies ?? {}) as Record<string, string | undefined>;
    const hasRefreshCookie = Boolean(cookies[env.COOKIE_NAME]);
    const csrfCookie = cookies[env.CSRF_COOKIE_NAME];
    const csrfHeader = req.header(env.CSRF_HEADER_NAME);

    if (options.requireCsrfToken && hasRefreshCookie && (isBrowserContext || csrfCookie)) {
      if (!csrfCookie || !csrfHeader || !timingSafeEqualStrings(csrfCookie, csrfHeader)) {
        next(ApiError.forbidden('Invalid or missing CSRF token', 'CSRF_TOKEN_INVALID'));
        return;
      }
    }

    next();
  };
}
