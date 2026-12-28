import type { NextFunction, Request, Response } from 'express';
import { ApiError } from '../utils/apiError.js';
import { auditService } from '../modules/audit/audit.service.js';
import { extractClientIp, extractUserAgent } from '../utils/device.js';

export function requireSuperAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.auth) {
    next(ApiError.unauthorized('Authentication required', 'UNAUTHORIZED'));
    return;
  }

  if (!req.auth.isSuperAdmin) {
    void auditService.record({
      organizationId: req.auth.organizationId,
      actorId: req.auth.userId,
      action: 'UNAUTHORIZED_ACCESS_ATTEMPT',
      entityType: 'Route',
      entityId: req.originalUrl,
      requestId: res.locals.requestId,
      ipAddress: extractClientIp(req.ip),
      userAgent: extractUserAgent(req.header('user-agent')),
      metadata: { method: req.method, reason: 'super_admin_required' },
    });
    next(ApiError.forbidden('Super Admin privileges required', 'FORBIDDEN'));
    return;
  }

  next();
}
