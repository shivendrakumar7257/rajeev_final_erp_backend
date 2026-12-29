import type { NextFunction, Request, Response } from 'express';
import { extractClientIp, extractUserAgent } from '../../../utils/device.js';
import { sendSuccess } from '../../../utils/response.js';
import type { RequestAuditMeta } from '../../admins/admin.types.js';
import type { DepartmentListFilters } from './department.repository.js';
import {
  type CreateDepartmentInput,
  departmentService,
  type UpdateDepartmentInput,
} from './department.service.js';

function getAuditMeta(req: Request, res: Response): RequestAuditMeta {
  return {
    requestId: res.locals.requestId ?? null,
    ipAddress: extractClientIp(req.ip),
    userAgent: extractUserAgent(req.header('user-agent')),
  };
}

export async function createDepartmentController(req: Request, res: Response, next: NextFunction) {
  try {
    const body = res.locals.validated?.body as CreateDepartmentInput;
    const result = await departmentService.createDepartment(req.auth!, body, getAuditMeta(req, res));
    sendSuccess(res, 201, 'Department created successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function listDepartmentsController(req: Request, res: Response, next: NextFunction) {
  try {
    const query = res.locals.validated?.query as DepartmentListFilters;
    const result = await departmentService.listDepartments(req.auth!, query);
    sendSuccess(res, 200, 'Departments fetched successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function getDepartmentByIdController(req: Request, res: Response, next: NextFunction) {
  try {
    const params = res.locals.validated?.params as { id: string };
    const result = await departmentService.getDepartmentById(req.auth!, params.id);
    sendSuccess(res, 200, 'Department fetched successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function updateDepartmentController(req: Request, res: Response, next: NextFunction) {
  try {
    const params = res.locals.validated?.params as { id: string };
    const body = res.locals.validated?.body as UpdateDepartmentInput;
    const result = await departmentService.updateDepartment(
      req.auth!,
      params.id,
      body,
      getAuditMeta(req, res),
    );
    sendSuccess(res, 200, 'Department updated successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function updateDepartmentStatusController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const params = res.locals.validated?.params as { id: string };
    const body = res.locals.validated?.body as { isActive: boolean };
    const result = await departmentService.updateDepartmentStatus(
      req.auth!,
      params.id,
      body.isActive,
      getAuditMeta(req, res),
    );
    sendSuccess(
      res,
      200,
      body.isActive ? 'Department activated successfully' : 'Department deactivated successfully',
      result,
    );
  } catch (err) {
    next(err);
  }
}

export async function deleteDepartmentController(req: Request, res: Response, next: NextFunction) {
  try {
    const params = res.locals.validated?.params as { id: string };
    const result = await departmentService.deleteDepartment(
      req.auth!,
      params.id,
      getAuditMeta(req, res),
    );
    sendSuccess(res, 200, 'Department deleted successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function restoreDepartmentController(req: Request, res: Response, next: NextFunction) {
  try {
    const params = res.locals.validated?.params as { id: string };
    const result = await departmentService.restoreDepartment(
      req.auth!,
      params.id,
      getAuditMeta(req, res),
    );
    sendSuccess(res, 200, 'Department restored successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function assignDepartmentBranchesController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const params = res.locals.validated?.params as { id: string };
    const body = res.locals.validated?.body as { branchIds: string[] };
    const result = await departmentService.assignBranches(
      req.auth!,
      params.id,
      body.branchIds,
      getAuditMeta(req, res),
    );
    sendSuccess(res, 200, 'Branches assigned to department successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function removeDepartmentBranchController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const params = res.locals.validated?.params as { id: string; branchId: string };
    const result = await departmentService.removeBranch(
      req.auth!,
      params.id,
      params.branchId,
      getAuditMeta(req, res),
    );
    sendSuccess(res, 200, 'Branch removed from department successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function setDepartmentHeadController(req: Request, res: Response, next: NextFunction) {
  try {
    const params = res.locals.validated?.params as { id: string; branchId: string };
    const body = res.locals.validated?.body as {
      employeeProfileId: string;
      effectiveFrom?: string;
    };
    const result = await departmentService.setDepartmentHead(
      req.auth!,
      params.id,
      params.branchId,
      body.employeeProfileId,
      body.effectiveFrom,
      getAuditMeta(req, res),
    );
    sendSuccess(res, 200, 'Department Head assigned successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function removeDepartmentHeadController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const params = res.locals.validated?.params as { id: string; branchId: string };
    const result = await departmentService.removeDepartmentHead(
      req.auth!,
      params.id,
      params.branchId,
      getAuditMeta(req, res),
    );
    sendSuccess(res, 200, 'Department Head removed successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function listDepartmentEmployeesController(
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
    const result = await departmentService.listDepartmentEmployees(req.auth!, params.id, query);
    sendSuccess(res, 200, 'Department employees fetched successfully', result);
  } catch (err) {
    next(err);
  }
}
