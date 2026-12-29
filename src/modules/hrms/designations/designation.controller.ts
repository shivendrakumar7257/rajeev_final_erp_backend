import type { NextFunction, Request, Response } from 'express';
import { extractClientIp, extractUserAgent } from '../../../utils/device.js';
import { sendSuccess } from '../../../utils/response.js';
import type { RequestAuditMeta } from '../../admins/admin.types.js';
import type { DesignationListFilters } from './designation.repository.js';
import {
  type CreateDesignationInput,
  designationService,
  type UpdateDesignationInput,
} from './designation.service.js';

function getAuditMeta(req: Request, res: Response): RequestAuditMeta {
  return {
    requestId: res.locals.requestId ?? null,
    ipAddress: extractClientIp(req.ip),
    userAgent: extractUserAgent(req.header('user-agent')),
  };
}

export async function createDesignationController(req: Request, res: Response, next: NextFunction) {
  try {
    const body = res.locals.validated?.body as CreateDesignationInput;
    const result = await designationService.createDesignation(
      req.auth!,
      body,
      getAuditMeta(req, res),
    );
    sendSuccess(res, 201, 'Designation created successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function listDesignationsController(req: Request, res: Response, next: NextFunction) {
  try {
    const query = res.locals.validated?.query as DesignationListFilters;
    const result = await designationService.listDesignations(req.auth!, query);
    sendSuccess(res, 200, 'Designations fetched successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function getDesignationByIdController(req: Request, res: Response, next: NextFunction) {
  try {
    const params = res.locals.validated?.params as { id: string };
    const result = await designationService.getDesignationById(req.auth!, params.id);
    sendSuccess(res, 200, 'Designation fetched successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function updateDesignationController(req: Request, res: Response, next: NextFunction) {
  try {
    const params = res.locals.validated?.params as { id: string };
    const body = res.locals.validated?.body as UpdateDesignationInput;
    const result = await designationService.updateDesignation(
      req.auth!,
      params.id,
      body,
      getAuditMeta(req, res),
    );
    sendSuccess(res, 200, 'Designation updated successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function updateDesignationStatusController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const params = res.locals.validated?.params as { id: string };
    const body = res.locals.validated?.body as { isActive: boolean };
    const result = await designationService.updateDesignationStatus(
      req.auth!,
      params.id,
      body.isActive,
      getAuditMeta(req, res),
    );
    sendSuccess(
      res,
      200,
      body.isActive ? 'Designation activated successfully' : 'Designation deactivated successfully',
      result,
    );
  } catch (err) {
    next(err);
  }
}

export async function deleteDesignationController(req: Request, res: Response, next: NextFunction) {
  try {
    const params = res.locals.validated?.params as { id: string };
    const result = await designationService.deleteDesignation(
      req.auth!,
      params.id,
      getAuditMeta(req, res),
    );
    sendSuccess(res, 200, 'Designation deleted successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function restoreDesignationController(req: Request, res: Response, next: NextFunction) {
  try {
    const params = res.locals.validated?.params as { id: string };
    const result = await designationService.restoreDesignation(
      req.auth!,
      params.id,
      getAuditMeta(req, res),
    );
    sendSuccess(res, 200, 'Designation restored successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function listDesignationEmployeesController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const params = res.locals.validated?.params as { id: string };
    const query = res.locals.validated?.query as {
      page: number;
      limit: number;
      branchId?: string;
      search?: string;
    };
    const result = await designationService.listDesignationEmployees(req.auth!, params.id, query);
    sendSuccess(res, 200, 'Designation employees fetched successfully', result);
  } catch (err) {
    next(err);
  }
}
