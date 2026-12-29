import type { NextFunction, Request, Response } from 'express';
import { extractClientIp, extractUserAgent } from '../../utils/device.js';
import { sendSuccess } from '../../utils/response.js';
import type { RequestAuditMeta } from '../admins/admin.types.js';
import { employeeService } from './employee.service.js';
import type {
  CreateEmployeeInput,
  EmployeeAssignmentInput,
  EmployeeListQuery,
  UpdateEmployeeAssignmentInput,
  UpdateEmployeeInput,
} from './employee.types.js';
import { cleanupEmployeeTempFiles, extractUploadedEmployeeFiles } from './employee.upload.js';

function getAuditMeta(req: Request, res: Response): RequestAuditMeta {
  return {
    requestId: res.locals.requestId ?? null,
    ipAddress: extractClientIp(req.ip),
    userAgent: extractUserAgent(req.header('user-agent')),
  };
}

export async function createEmployeeController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const uploaded = extractUploadedEmployeeFiles(req);
  const allFiles = [
    ...(uploaded.profilePhoto ? [uploaded.profilePhoto] : []),
    ...uploaded.aadhaarDocuments,
  ];
  try {
    const body = res.locals.validated?.body as CreateEmployeeInput;
    const result = await employeeService.createEmployee(
      req.auth!,
      body,
      uploaded.profilePhoto,
      uploaded.aadhaarDocuments,
      getAuditMeta(req, res),
    );
    sendSuccess(res, 201, 'Employee created successfully', result);
  } catch (err) {
    next(err);
  } finally {
    await cleanupEmployeeTempFiles(allFiles);
  }
}

export async function listEmployeesController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const query = res.locals.validated?.query as EmployeeListQuery;
    const result = await employeeService.listEmployees(req.auth!, query);
    sendSuccess(res, 200, 'Employees fetched successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function listBranchModuleEmployeesController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const params = res.locals.validated?.params as { branchId: string; moduleId: string };
    const query = res.locals.validated?.query as EmployeeListQuery;
    const result = await employeeService.listBranchModuleEmployees(
      req.auth!,
      params.branchId,
      params.moduleId,
      query,
    );
    sendSuccess(res, 200, 'Employees fetched successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function getEmployeeByIdController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const params = res.locals.validated?.params as { id: string };
    const result = await employeeService.getEmployeeById(req.auth!, params.id);
    sendSuccess(res, 200, 'Employee fetched successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function updateEmployeeController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const params = res.locals.validated?.params as { id: string };
    const body = res.locals.validated?.body as UpdateEmployeeInput;
    const result = await employeeService.updateEmployee(
      req.auth!,
      params.id,
      body,
      getAuditMeta(req, res),
    );
    sendSuccess(res, 200, 'Employee updated successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function updateEmployeeStatusController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const params = res.locals.validated?.params as { id: string };
    const body = res.locals.validated?.body as { isActive: boolean };
    const result = await employeeService.updateEmployeeStatus(
      req.auth!,
      params.id,
      body.isActive,
      getAuditMeta(req, res),
    );
    sendSuccess(
      res,
      200,
      body.isActive ? 'Employee activated successfully' : 'Employee deactivated successfully',
      result,
    );
  } catch (err) {
    next(err);
  }
}

export async function getEmployeeAssignmentsController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const params = res.locals.validated?.params as { id: string };
    const result = await employeeService.getEmployeeAssignments(req.auth!, params.id);
    sendSuccess(res, 200, 'Employee assignments fetched successfully', { assignments: result });
  } catch (err) {
    next(err);
  }
}

export async function addEmployeeAssignmentController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const params = res.locals.validated?.params as { id: string };
    const body = res.locals.validated?.body as EmployeeAssignmentInput;
    const result = await employeeService.addEmployeeAssignment(
      req.auth!,
      params.id,
      body,
      getAuditMeta(req, res),
    );
    sendSuccess(res, 201, 'Employee assignment created successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function updateEmployeeAssignmentController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const params = res.locals.validated?.params as { id: string; assignmentId: string };
    const body = res.locals.validated?.body as UpdateEmployeeAssignmentInput;
    const result = await employeeService.updateEmployeeAssignment(
      req.auth!,
      params.id,
      params.assignmentId,
      body,
      getAuditMeta(req, res),
    );
    sendSuccess(res, 200, 'Employee assignment updated successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function revokeEmployeeAssignmentController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const params = res.locals.validated?.params as { id: string; assignmentId: string };
    await employeeService.revokeEmployeeAssignment(
      req.auth!,
      params.id,
      params.assignmentId,
      getAuditMeta(req, res),
    );
    sendSuccess(res, 200, 'Employee assignment revoked successfully', { revoked: true });
  } catch (err) {
    next(err);
  }
}

export async function resendEmployeeInvitationController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const params = res.locals.validated?.params as { id: string };
    const result = await employeeService.resendInvitation(
      req.auth!,
      params.id,
      getAuditMeta(req, res),
    );
    sendSuccess(res, 200, 'Employee invitation resent successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function getEmployeePhotoController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const params = res.locals.validated?.params as { id: string };
    const result = await employeeService.getEmployeePhoto(
      req.auth!,
      params.id,
      getAuditMeta(req, res),
    );
    res.setHeader('Content-Type', result.contentType);
    res.setHeader('Content-Length', String(result.contentLength));
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(200).send(result.buffer);
  } catch (err) {
    next(err);
  }
}

export async function getEmployeeDocumentController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const params = res.locals.validated?.params as { id: string; documentId: string };
    const result = await employeeService.getEmployeeDocument(
      req.auth!,
      params.id,
      params.documentId,
      getAuditMeta(req, res),
    );
    res.setHeader('Content-Type', result.contentType);
    res.setHeader('Content-Length', String(result.contentLength));
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(200).send(result.buffer);
  } catch (err) {
    next(err);
  }
}

export async function getMyEmployeeProfileController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const result = await employeeService.getMyProfile(req.auth!);
    sendSuccess(res, 200, 'Employee profile fetched successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function getMyEmployeeAssignmentsController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const result = await employeeService.getMyAssignments(req.auth!);
    sendSuccess(res, 200, 'Employee assignments fetched successfully', { assignments: result });
  } catch (err) {
    next(err);
  }
}

export async function getAssignmentOptionsController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const result = await employeeService.getAssignmentOptions(req.auth!);
    sendSuccess(res, 200, 'Assignment options fetched successfully', result);
  } catch (err) {
    next(err);
  }
}
