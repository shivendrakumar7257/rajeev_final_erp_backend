import type { NextFunction, Request, Response } from 'express';
import { extractClientIp, extractUserAgent } from '../../../utils/device.js';
import { sendSuccess } from '../../../utils/response.js';
import type { RequestAuditMeta } from '../../admins/admin.types.js';
import { hrmsAccessService } from './hrms-access.service.js';
import type {
  HrEmployeeDirectoryQuery,
  ReplaceUserHrmsAccessInput,
} from './hrms-access.types.js';

function getAuditMeta(req: Request, res: Response): RequestAuditMeta {
  return {
    requestId: res.locals.requestId ?? null,
    ipAddress: extractClientIp(req.ip),
    userAgent: extractUserAgent(req.header('user-agent')),
  };
}

export async function configureHrmsController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const body = res.locals.validated?.body as { erpModuleId: string; confirmRebind?: boolean };
    const result = await hrmsAccessService.configureHrmsModule(
      req.auth!,
      body.erpModuleId,
      body.confirmRebind,
      getAuditMeta(req, res),
    );
    sendSuccess(
      res,
      result.created ? 201 : 200,
      result.created
        ? 'HRMS module configured successfully'
        : 'HRMS module configuration updated',
      result.configuration,
    );
  } catch (err) {
    next(err);
  }
}

export async function getHrmsConfigurationController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const configuration = await hrmsAccessService.getHrmsConfiguration(req.auth!.organizationId);
    sendSuccess(res, 200, 'HRMS configuration fetched successfully', {
      configured: configuration !== null,
      status: configuration ? 'CONFIGURED' : 'HRMS_NOT_CONFIGURED',
      configuration,
    });
  } catch (err) {
    next(err);
  }
}

export async function getMyHrmsAccessController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const access = await hrmsAccessService.getEffectiveHrmsAccess(req.auth!.userId);
    sendSuccess(res, 200, 'Effective HRMS access fetched successfully', access);
  } catch (err) {
    next(err);
  }
}

export async function getUserHrmsAccessController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const params = res.locals.validated?.params as { userId: string };
    const result = await hrmsAccessService.getUserHrmsAccess(req.auth!, params.userId);
    sendSuccess(res, 200, 'User HRMS access fetched successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function replaceUserHrmsAccessController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const params = res.locals.validated?.params as { userId: string };
    const body = res.locals.validated?.body as ReplaceUserHrmsAccessInput;
    const result = await hrmsAccessService.replaceUserHrmsAccess(
      req.auth!,
      params.userId,
      body,
      getAuditMeta(req, res),
    );
    sendSuccess(res, 200, 'User HRMS permissions updated successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function revokeUserBranchHrmsAccessController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const params = res.locals.validated?.params as { userId: string; branchId: string };
    const result = await hrmsAccessService.revokeUserBranchHrmsAccess(
      req.auth!,
      params.userId,
      params.branchId,
      getAuditMeta(req, res),
    );
    sendSuccess(res, 200, 'User HRMS branch access revoked successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function listHrEmployeesController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const query = res.locals.validated?.query as HrEmployeeDirectoryQuery;
    const result = await hrmsAccessService.getAccessibleHrEmployees(req.auth!, query);
    sendSuccess(res, 200, 'HR employee directory fetched successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function getHrEmployeeByIdController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const params = res.locals.validated?.params as { employeeId: string };
    const result = await hrmsAccessService.getAccessibleHrEmployeeById(
      req.auth!,
      params.employeeId,
    );
    sendSuccess(res, 200, 'HR employee details fetched successfully', result);
  } catch (err) {
    next(err);
  }
}
