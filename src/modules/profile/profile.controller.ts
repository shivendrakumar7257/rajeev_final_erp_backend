import type { Request, Response } from 'express';
import { ApiError } from '../../utils/apiError.js';
import { extractClientIp, extractUserAgent } from '../../utils/device.js';
import { sendSuccess } from '../../utils/response.js';
import { profileService } from './profile.service.js';
import type { UpdateProfileInput } from './profile.validation.js';

export async function getMeController(req: Request, res: Response): Promise<void> {
  if (!req.auth) {
    throw ApiError.unauthorized();
  }

  const data = await profileService.getMe(req.auth.userId, req.auth.sessionId);
  sendSuccess(res, 200, 'Profile fetched successfully', data);
}

export async function updateMeController(req: Request, res: Response): Promise<void> {
  if (!req.auth) {
    throw ApiError.unauthorized();
  }

  const body = (res.locals.validated?.body ?? req.body) as UpdateProfileInput;
  const data = await profileService.updateMe(req.auth.userId, req.auth.organizationId, body, {
    ipAddress: extractClientIp(req.ip),
    userAgent: extractUserAgent(req.header('user-agent')),
    requestId: res.locals.requestId,
  });

  sendSuccess(res, 200, 'Profile updated successfully', data);
}
