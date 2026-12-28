import type { NextFunction, Request, Response } from 'express';
import { ApiError } from '../../utils/apiError.js';
import { extractClientIp, extractUserAgent } from '../../utils/device.js';
import { sendSuccess } from '../../utils/response.js';
import { erpModuleService } from './erp-module.service.js';
import type {
  CreateErpModuleInput,
  ErpModuleAuthorizationContext,
  ListErpModulesQuery,
  RequestAuditMeta,
} from './erp-module.types.js';

function getAuthContext(req: Request): ErpModuleAuthorizationContext {
  if (!req.auth) {
    throw ApiError.unauthorized('Authentication required', 'UNAUTHORIZED');
  }
  return {
    userId: req.auth.userId,
    organizationId: req.auth.organizationId,
    isSuperAdmin: req.auth.isSuperAdmin,
  };
}

function getAuditMeta(req: Request, res: Response): RequestAuditMeta {
  return {
    requestId: res.locals.requestId ?? null,
    ipAddress: extractClientIp(req.ip),
    userAgent: extractUserAgent(req.header('user-agent')),
  };
}

export async function createErpModuleController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const auth = getAuthContext(req);
    const body = res.locals.validated?.body as CreateErpModuleInput;

    const data = await erpModuleService.createModule(auth, body, getAuditMeta(req, res));

    sendSuccess(res, 201, 'Module created successfully', data);
  } catch (err) {
    next(err);
  }
}

export async function listErpModulesController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const auth = getAuthContext(req);
    const query = (res.locals.validated?.query ?? {}) as ListErpModulesQuery;

    const data = await erpModuleService.listModules(auth, query);

    sendSuccess(res, 200, 'Modules fetched successfully', data);
  } catch (err) {
    next(err);
  }
}
