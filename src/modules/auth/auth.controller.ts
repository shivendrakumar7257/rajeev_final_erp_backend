import type { Request, Response } from 'express';
import { env } from '../../config/env.js';
import { ApiError } from '../../utils/apiError.js';
import {
  clearCsrfTokenCookie,
  clearRefreshTokenCookie,
  setCsrfTokenCookie,
  setRefreshTokenCookie,
} from '../../utils/cookie.js';
import { extractClientIp, extractUserAgent } from '../../utils/device.js';
import { sendSuccess } from '../../utils/response.js';
import { authService } from './auth.service.js';
import type {
  ChangePasswordInput,
  FirstLoginChangePasswordInput,
  LoginHistoryQuery,
  LoginInput,
} from './auth.validation.js';

function getRequestMeta(req: Request, res: Response) {
  return {
    ipAddress: extractClientIp(req.ip),
    userAgent: extractUserAgent(req.header('user-agent')),
    requestId: res.locals.requestId,
  };
}

function getRefreshCookie(req: Request): string | undefined {
  const cookies = (req.cookies ?? {}) as Record<string, string | undefined>;
  const value = cookies[env.COOKIE_NAME];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

export async function loginController(req: Request, res: Response): Promise<void> {
  const body = (res.locals.validated?.body ?? req.body) as LoginInput;
  const result = await authService.login(body, getRequestMeta(req, res));

  if (result.requiresPasswordChange) {
    clearRefreshTokenCookie(res);
    clearCsrfTokenCookie(res);
    sendSuccess(res, 200, 'Password change required', result.data);
    return;
  }

  setRefreshTokenCookie(res, result.refreshToken, result.sessionExpiresAt);
  setCsrfTokenCookie(res, result.csrfToken, result.sessionExpiresAt);

  sendSuccess(res, 200, 'Login successful', result.data);
}

export async function firstLoginChangePasswordController(
  req: Request,
  res: Response,
): Promise<void> {
  const body = (res.locals.validated?.body ?? req.body) as FirstLoginChangePasswordInput;
  const data = await authService.firstLoginChangePassword(
    req.header('authorization'),
    body,
    getRequestMeta(req, res),
  );

  clearRefreshTokenCookie(res);
  clearCsrfTokenCookie(res);
  sendSuccess(res, 200, 'Password changed successfully. Please log in again.', data);
}

export async function refreshController(req: Request, res: Response): Promise<void> {
  const rawRefreshToken = getRefreshCookie(req);

  try {
    const result = await authService.refresh(rawRefreshToken, getRequestMeta(req, res));
    setRefreshTokenCookie(res, result.refreshToken, result.sessionExpiresAt);
    setCsrfTokenCookie(res, result.csrfToken, result.sessionExpiresAt);
    sendSuccess(res, 200, 'Token refreshed successfully', result.data);
  } catch (err) {
    // Clear invalid/reused cookies on refresh failure
    clearRefreshTokenCookie(res);
    clearCsrfTokenCookie(res);
    throw err;
  }
}

export async function logoutController(req: Request, res: Response): Promise<void> {
  await authService.logout(
    req.header('authorization'),
    getRefreshCookie(req),
    getRequestMeta(req, res),
  );

  clearRefreshTokenCookie(res);
  clearCsrfTokenCookie(res);
  sendSuccess(res, 200, 'Logged out successfully', { loggedOut: true });
}

export async function logoutAllController(req: Request, res: Response): Promise<void> {
  if (!req.auth) {
    throw ApiError.unauthorized();
  }

  const data = await authService.logoutAll(
    req.auth.userId,
    req.auth.organizationId,
    getRequestMeta(req, res),
  );

  clearRefreshTokenCookie(res);
  clearCsrfTokenCookie(res);
  sendSuccess(res, 200, 'Logged out from all devices successfully', data);
}

export async function changePasswordController(req: Request, res: Response): Promise<void> {
  if (!req.auth) {
    throw ApiError.unauthorized();
  }

  const body = (res.locals.validated?.body ?? req.body) as ChangePasswordInput;
  const data = await authService.changePassword(
    req.auth.userId,
    req.auth.organizationId,
    body,
    getRequestMeta(req, res),
  );

  clearRefreshTokenCookie(res);
  clearCsrfTokenCookie(res);
  sendSuccess(res, 200, 'Password changed successfully. Please log in again.', data);
}

export async function loginHistoryController(req: Request, res: Response): Promise<void> {
  if (!req.auth) {
    throw ApiError.unauthorized();
  }

  const query = (res.locals.validated?.query ?? req.query) as LoginHistoryQuery;
  const data = await authService.getLoginHistory(req.auth.userId, query);
  sendSuccess(res, 200, 'Login history fetched successfully', data);
}
