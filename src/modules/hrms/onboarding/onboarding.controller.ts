import type { NextFunction, Request, Response } from 'express';
import { extractClientIp, extractUserAgent } from '../../../utils/device.js';
import { sendSuccess } from '../../../utils/response.js';
import type { RequestAuditMeta } from '../../admins/admin.types.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import { onboardingService } from './onboarding.service.js';

function getMeta(req: Request, res: Response): RequestAuditMeta {
  return {
    requestId: res.locals.requestId ?? null,
    ipAddress: extractClientIp(req.ip),
    userAgent: extractUserAgent(req.header('user-agent')),
  };
}

export async function createOnboardingTemplateController(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await onboardingService.createTemplate(req.auth!, res.locals.validated!.body as never, getMeta(req, res));
    sendSuccess(res, 201, 'Onboarding template created successfully', result);
  } catch (err) { next(err); }
}

export async function listOnboardingTemplatesController(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await onboardingService.listTemplates(req.auth!);
    sendSuccess(res, 200, 'Onboarding templates fetched successfully', result);
  } catch (err) { next(err); }
}

export async function getOnboardingTemplateController(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = res.locals.validated!.params as { id: string };
    const result = await onboardingService.getTemplateById(req.auth!, id);
    sendSuccess(res, 200, 'Onboarding template fetched successfully', result);
  } catch (err) { next(err); }
}

export async function updateOnboardingTemplateController(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = res.locals.validated!.params as { id: string };
    const result = await onboardingService.updateTemplate(req.auth!, id, res.locals.validated!.body as never, getMeta(req, res));
    sendSuccess(res, 200, 'Onboarding template updated successfully', result);
  } catch (err) { next(err); }
}

export async function updateOnboardingTemplateStatusController(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = res.locals.validated!.params as { id: string };
    const { isActive } = res.locals.validated!.body as { isActive: boolean };
    const result = await onboardingService.updateTemplateStatus(req.auth!, id, isActive, getMeta(req, res));
    sendSuccess(res, 200, 'Onboarding template status updated successfully', result);
  } catch (err) { next(err); }
}

export async function startEmployeeOnboardingController(req: Request, res: Response, next: NextFunction) {
  try {
    const { employeeId } = res.locals.validated!.params as { employeeId: string };
    const body = res.locals.validated!.body as { templateId?: string };
    const result = await onboardingService.startOnboarding(req.auth!, employeeId, body.templateId, getMeta(req, res));
    sendSuccess(res, 201, 'HR onboarding started successfully', result);
  } catch (err) { next(err); }
}

export async function getEmployeeOnboardingController(req: Request, res: Response, next: NextFunction) {
  try {
    const { employeeId } = res.locals.validated!.params as { employeeId: string };
    const result = await onboardingService.getEmployeeOnboarding(req.auth!, employeeId, 'HR');
    sendSuccess(res, 200, 'Employee HR onboarding fetched successfully', result);
  } catch (err) { next(err); }
}

export async function listOnboardingsController(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await onboardingService.listOnboardings(req.auth!, res.locals.validated!.query as never);
    sendSuccess(res, 200, 'HR onboardings fetched successfully', result);
  } catch (err) { next(err); }
}

export async function getOnboardingByIdController(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = res.locals.validated!.params as { id: string };
    const result = await onboardingService.getOnboardingById(req.auth!, id);
    sendSuccess(res, 200, 'HR onboarding fetched successfully', result);
  } catch (err) { next(err); }
}

export async function completeOnboardingTaskController(req: Request, res: Response, next: NextFunction) {
  try {
    const { id, taskId } = res.locals.validated!.params as { id: string; taskId: string };
    const { notes } = res.locals.validated!.body as { notes?: string };
    const result = await onboardingService.completeTask(req.auth!, id, taskId, notes, getMeta(req, res));
    sendSuccess(res, 200, 'Onboarding task completed successfully', result);
  } catch (err) { next(err); }
}

export async function reviewOnboardingTaskController(req: Request, res: Response, next: NextFunction) {
  try {
    const { id, taskId } = res.locals.validated!.params as { id: string; taskId: string };
    const { decision, reason } = res.locals.validated!.body as { decision: 'APPROVE' | 'REJECT'; reason?: string };
    const result = await onboardingService.reviewTask(req.auth!, id, taskId, decision, reason, getMeta(req, res));
    sendSuccess(res, 200, 'Onboarding task reviewed successfully', result);
  } catch (err) { next(err); }
}

export async function submitOnboardingController(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = res.locals.validated!.params as { id: string };
    const result = await onboardingService.submitOnboarding(req.auth!, id, getMeta(req, res));
    sendSuccess(res, 200, 'HR onboarding submitted for review', result);
  } catch (err) { next(err); }
}

export async function approveOnboardingController(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = res.locals.validated!.params as { id: string };
    const { expectedRowVersion } = res.locals.validated!.body as { expectedRowVersion?: number };
    const result = await onboardingService.approveOnboarding(req.auth!, id, expectedRowVersion, getMeta(req, res));
    sendSuccess(res, 200, 'HR onboarding approved successfully', result);
  } catch (err) { next(err); }
}

export async function requestOnboardingChangesController(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = res.locals.validated!.params as { id: string };
    const { reason, expectedRowVersion } = res.locals.validated!.body as { reason: string; expectedRowVersion?: number };
    const result = await onboardingService.requestChanges(req.auth!, id, reason, expectedRowVersion, getMeta(req, res));
    sendSuccess(res, 200, 'Onboarding corrections requested', result);
  } catch (err) { next(err); }
}

export async function completeOnboardingController(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = res.locals.validated!.params as { id: string };
    const result = await onboardingService.completeOnboarding(req.auth!, id, getMeta(req, res));
    sendSuccess(res, 200, 'HR onboarding completed successfully', result);
  } catch (err) { next(err); }
}

export async function getMyOnboardingController(req: Request, res: Response, next: NextFunction) {
  try {
    const own = await hrmsAccessService.requireOwnEmployeeProfile(req.auth!);
    const result = await onboardingService.getEmployeeOnboarding(req.auth!, own.id, 'SELF');
    sendSuccess(res, 200, 'HR onboarding fetched successfully', result);
  } catch (err) { next(err); }
}

export async function listMyPoliciesController(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await onboardingService.listMyApplicablePolicies(req.auth!);
    sendSuccess(res, 200, 'Applicable HR policies fetched successfully', result);
  } catch (err) { next(err); }
}

export async function acknowledgeMyPolicyController(req: Request, res: Response, next: NextFunction) {
  try {
    const { versionId } = res.locals.validated!.params as { versionId: string };
    const result = await onboardingService.acknowledgePolicyVersion(req.auth!, versionId, getMeta(req, res));
    sendSuccess(res, 201, 'HR policy acknowledged successfully', result);
  } catch (err) { next(err); }
}
