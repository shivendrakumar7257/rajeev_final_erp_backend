import type { HrPolicyScope, HrPolicyVersionStatus } from '@prisma/client';
import type { NextFunction, Request, Response } from 'express';
import { extractClientIp, extractUserAgent } from '../../../utils/device.js';
import { sendSuccess } from '../../../utils/response.js';
import type { RequestAuditMeta } from '../../admins/admin.types.js';
import { type CreatePolicyInput, policyService, type UpdatePolicyInput } from './policy.service.js';
import type { HrPolicySettingsInput } from './policy.validation.js';

function getAuditMeta(req: Request, res: Response): RequestAuditMeta {
  return {
    requestId: res.locals.requestId ?? null,
    ipAddress: extractClientIp(req.ip),
    userAgent: extractUserAgent(req.header('user-agent')),
  };
}

export async function createPolicyController(req: Request, res: Response, next: NextFunction) {
  try {
    const body = res.locals.validated?.body as CreatePolicyInput;
    const result = await policyService.createDraftPolicy(req.auth!, body, getAuditMeta(req, res));
    sendSuccess(res, 201, 'HR policy draft created successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function listPoliciesController(req: Request, res: Response, next: NextFunction) {
  try {
    const query = res.locals.validated?.query as {
      page: number;
      limit: number;
      policyScope?: HrPolicyScope;
      branchId?: string;
      status?: HrPolicyVersionStatus;
      search?: string;
    };
    const result = await policyService.listPolicies(req.auth!, query);
    sendSuccess(res, 200, 'HR policies fetched successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function getEffectivePolicyController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const query = res.locals.validated?.query as { branchId?: string; date?: string };
    const result = await policyService.getEffectivePolicy(req.auth!, query.branchId, query.date);
    sendSuccess(res, 200, 'Effective HR policy resolved successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function getPolicyByIdController(req: Request, res: Response, next: NextFunction) {
  try {
    const params = res.locals.validated?.params as { id: string };
    const result = await policyService.getPolicyById(req.auth!, params.id);
    sendSuccess(res, 200, 'HR policy fetched successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function updatePolicyController(req: Request, res: Response, next: NextFunction) {
  try {
    const params = res.locals.validated?.params as { id: string };
    const body = res.locals.validated?.body as UpdatePolicyInput;
    const result = await policyService.updatePolicy(
      req.auth!,
      params.id,
      body,
      getAuditMeta(req, res),
    );
    sendSuccess(res, 200, 'HR policy updated successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function createPolicyVersionController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const params = res.locals.validated?.params as { id: string };
    const body = res.locals.validated?.body as {
      effectiveFrom: string;
      effectiveTo?: string | null;
      settings?: HrPolicySettingsInput;
    };
    const result = await policyService.createPolicyVersion(
      req.auth!,
      params.id,
      body,
      getAuditMeta(req, res),
    );
    sendSuccess(res, 201, 'HR policy version created successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function publishPolicyVersionController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const params = res.locals.validated?.params as { id: string; versionId: string };
    const body = res.locals.validated?.body as { closePrevious: boolean };
    const result = await policyService.publishPolicyVersion(
      req.auth!,
      params.id,
      params.versionId,
      body?.closePrevious ?? false,
      getAuditMeta(req, res),
    );
    sendSuccess(res, 200, 'HR policy version published successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function listPolicyVersionsController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const params = res.locals.validated?.params as { id: string };
    const result = await policyService.listPolicyVersions(req.auth!, params.id);
    sendSuccess(res, 200, 'HR policy versions fetched successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function getPolicyVersionByIdController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const params = res.locals.validated?.params as { id: string; versionId: string };
    const result = await policyService.getPolicyVersionById(
      req.auth!,
      params.id,
      params.versionId,
    );
    sendSuccess(res, 200, 'HR policy version fetched successfully', result);
  } catch (err) {
    next(err);
  }
}
