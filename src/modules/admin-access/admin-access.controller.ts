import type { NextFunction, Request, Response } from 'express';
import { extractClientIp, extractUserAgent } from '../../utils/device.js';
import { sendSuccess } from '../../utils/response.js';
import type { RequestAuditMeta } from '../admins/admin.types.js';
import { authorizationService } from '../access/authorization.service.js';
import { adminAccessService } from './admin-access.service.js';
import type { ReplaceAdminAccessInput } from './admin-access.types.js';

function getAuditMeta(req: Request, res: Response): RequestAuditMeta {
  return {
    requestId: res.locals.requestId ?? null,
    ipAddress: extractClientIp(req.ip),
    userAgent: extractUserAgent(req.header('user-agent')),
  };
}

export async function getAdminAccessController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const params = res.locals.validated?.params as { id: string };
    const result = await adminAccessService.getAdminAccess(req.auth!, params.id);
    sendSuccess(res, 200, 'Admin access fetched successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function replaceAdminAccessController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const params = res.locals.validated?.params as { id: string };
    const body = res.locals.validated?.body as ReplaceAdminAccessInput;
    const result = await adminAccessService.replaceAdminAccess(
      req.auth!,
      params.id,
      body,
      getAuditMeta(req, res),
    );
    sendSuccess(res, 200, 'Admin access updated successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function revokeAdminBranchAccessController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const params = res.locals.validated?.params as { id: string; branchId: string };
    const result = await adminAccessService.revokeBranchAccess(
      req.auth!,
      params.id,
      params.branchId,
      getAuditMeta(req, res),
    );
    sendSuccess(res, 200, 'Admin branch access revoked successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function revokeAdminModuleAccessController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const params = res.locals.validated?.params as {
      id: string;
      branchId: string;
      moduleId: string;
    };
    const result = await adminAccessService.revokeModuleAccess(
      req.auth!,
      params.id,
      params.branchId,
      params.moduleId,
      getAuditMeta(req, res),
    );
    sendSuccess(res, 200, 'Admin module access revoked successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function getMyAccessController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const result = await authorizationService.getEffectiveAccess(req.auth!.userId);
    sendSuccess(res, 200, 'Effective access fetched successfully', result);
  } catch (err) {
    next(err);
  }
}
