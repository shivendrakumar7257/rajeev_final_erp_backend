import type { Request, Response } from 'express';
import { ApiError } from '../../utils/apiError.js';
import { clearCsrfTokenCookie, clearRefreshTokenCookie } from '../../utils/cookie.js';
import { extractClientIp, extractUserAgent } from '../../utils/device.js';
import { sendSuccess } from '../../utils/response.js';
import { sessionService } from './session.service.js';
import type { SessionIdParams } from './session.validation.js';

export async function listSessionsController(req: Request, res: Response): Promise<void> {
  if (!req.auth) {
    throw ApiError.unauthorized();
  }

  const data = await sessionService.listActiveSessions(req.auth.userId, req.auth.sessionId);
  sendSuccess(res, 200, 'Active sessions fetched successfully', data);
}

export async function revokeSessionController(req: Request, res: Response): Promise<void> {
  if (!req.auth) {
    throw ApiError.unauthorized();
  }

  const params = (res.locals.validated?.params ?? req.params) as SessionIdParams;
  const result = await sessionService.revokeSession(
    req.auth.userId,
    req.auth.organizationId,
    req.auth.sessionId,
    params.sessionId,
    {
      ipAddress: extractClientIp(req.ip),
      userAgent: extractUserAgent(req.header('user-agent')),
      requestId: res.locals.requestId,
    },
  );

  if (result.wasCurrent) {
    clearRefreshTokenCookie(res);
    clearCsrfTokenCookie(res);
  }

  sendSuccess(res, 200, 'Session revoked successfully', result);
}
