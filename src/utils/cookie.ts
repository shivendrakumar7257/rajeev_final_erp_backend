import type { CookieOptions, Response } from 'express';
import { env } from '../config/env.js';

function getBaseRefreshCookieOptions(): CookieOptions {
  const options: CookieOptions = {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAME_SITE,
    path: env.COOKIE_PATH,
  };
  if (env.COOKIE_DOMAIN) {
    options.domain = env.COOKIE_DOMAIN;
  }
  return options;
}

function getBaseCsrfCookieOptions(): CookieOptions {
  const options: CookieOptions = {
    // Readable by the trusted frontend SPA so it can mirror it into the X-CSRF-Token header
    httpOnly: false,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAME_SITE,
    path: '/',
  };
  if (env.COOKIE_DOMAIN) {
    options.domain = env.COOKIE_DOMAIN;
  }
  return options;
}

export function setRefreshTokenCookie(res: Response, rawToken: string, expiresAt: Date): void {
  const maxAge = Math.max(0, expiresAt.getTime() - Date.now());
  res.cookie(env.COOKIE_NAME, rawToken, {
    ...getBaseRefreshCookieOptions(),
    maxAge,
    expires: expiresAt,
  });
}

export function clearRefreshTokenCookie(res: Response): void {
  res.clearCookie(env.COOKIE_NAME, getBaseRefreshCookieOptions());
}

export function setCsrfTokenCookie(res: Response, csrfToken: string, expiresAt: Date): void {
  const maxAge = Math.max(0, expiresAt.getTime() - Date.now());
  res.cookie(env.CSRF_COOKIE_NAME, csrfToken, {
    ...getBaseCsrfCookieOptions(),
    maxAge,
    expires: expiresAt,
  });
}

export function clearCsrfTokenCookie(res: Response): void {
  res.clearCookie(env.CSRF_COOKIE_NAME, getBaseCsrfCookieOptions());
}
