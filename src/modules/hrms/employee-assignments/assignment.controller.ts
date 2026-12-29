import type { NextFunction, Request, Response } from 'express';
import { extractClientIp, extractUserAgent } from '../../../utils/device.js';
import { sendSuccess } from '../../../utils/response.js';
import type { RequestAuditMeta } from '../../admins/admin.types.js';
import {
  type CreateEmployeeDeptAssignmentInput,
  employeeDepartmentAssignmentService,
  type UpdateEmployeeDeptAssignmentInput,
} from './assignment.service.js';

function getAuditMeta(req: Request, res: Response): RequestAuditMeta {
  return {
    requestId: res.locals.requestId ?? null,
    ipAddress: extractClientIp(req.ip),
    userAgent: extractUserAgent(req.header('user-agent')),
  };
}

export async function createEmployeeDeptAssignmentController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const params = res.locals.validated?.params as { employeeId: string };
    const body = res.locals.validated?.body as CreateEmployeeDeptAssignmentInput;
    const result = await employeeDepartmentAssignmentService.createAssignment(
      req.auth!,
      params.employeeId,
      body,
      getAuditMeta(req, res),
    );
    sendSuccess(res, 201, 'Employee department assignment created successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function listEmployeeDeptAssignmentsController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const params = res.locals.validated?.params as { employeeId: string };
    const query = res.locals.validated?.query as { includeHistory: boolean };
    const result = await employeeDepartmentAssignmentService.listAssignments(
      req.auth!,
      params.employeeId,
      query.includeHistory,
    );
    sendSuccess(res, 200, 'Employee department assignments fetched successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function updateEmployeeDeptAssignmentController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const params = res.locals.validated?.params as { employeeId: string; assignmentId: string };
    const body = res.locals.validated?.body as UpdateEmployeeDeptAssignmentInput;
    const result = await employeeDepartmentAssignmentService.updateAssignment(
      req.auth!,
      params.employeeId,
      params.assignmentId,
      body,
      getAuditMeta(req, res),
    );
    sendSuccess(res, 200, 'Employee department assignment updated successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function endEmployeeDeptAssignmentController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const params = res.locals.validated?.params as { employeeId: string; assignmentId: string };
    const body = res.locals.validated?.body as { effectiveTo?: string };
    const result = await employeeDepartmentAssignmentService.endAssignment(
      req.auth!,
      params.employeeId,
      params.assignmentId,
      body.effectiveTo,
      getAuditMeta(req, res),
    );
    sendSuccess(res, 200, 'Employee department assignment ended successfully', result);
  } catch (err) {
    next(err);
  }
}
