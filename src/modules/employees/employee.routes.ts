import { Router, type NextFunction, type Request, type Response } from 'express';
import { authenticate } from '../../middlewares/authenticate.js';
import { validate } from '../../middlewares/validate.js';
import { requireOnboardedUser } from '../access/authorization.service.js';
import {
  addEmployeeAssignmentController,
  createEmployeeController,
  getAssignmentOptionsController,
  getEmployeeAssignmentsController,
  getEmployeeByIdController,
  getEmployeeDocumentController,
  getEmployeePhotoController,
  getMyEmployeeAssignmentsController,
  getMyEmployeeProfileController,
  listBranchModuleEmployeesController,
  listEmployeesController,
  resendEmployeeInvitationController,
  revokeEmployeeAssignmentController,
  updateEmployeeAssignmentController,
  updateEmployeeController,
  updateEmployeeStatusController,
} from './employee.controller.js';
import {
  cleanupEmployeeTempFiles,
  employeeUploadMiddleware,
  extractUploadedEmployeeFiles,
} from './employee.upload.js';
import {
  addEmployeeAssignmentBodySchema,
  branchModuleEmployeesParamsSchema,
  createEmployeeBodySchema,
  employeeAssignmentParamsSchema,
  employeeDocumentParamsSchema,
  employeeIdParamsSchema,
  listEmployeesQuerySchema,
  updateEmployeeAssignmentBodySchema,
  updateEmployeeBodySchema,
  updateEmployeeStatusBodySchema,
} from './employee.validation.js';

function validateWithTempCleanup(schemas: Parameters<typeof validate>[0]) {
  const middleware = validate(schemas);
  return (req: Request, res: Response, next: NextFunction): void => {
    middleware(req, res, (err?: unknown) => {
      if (err) {
        const uploaded = extractUploadedEmployeeFiles(req);
        void cleanupEmployeeTempFiles([
          ...(uploaded.profilePhoto ? [uploaded.profilePhoto] : []),
          ...uploaded.aadhaarDocuments,
        ]);
      }
      next(err);
    });
  };
}

export const employeeRouter = Router();

// All employee routes require live authentication and completed onboarding
employeeRouter.use(authenticate, requireOnboardedUser);

// Static routes MUST be registered BEFORE dynamic /:id routes
employeeRouter.get('/me', getMyEmployeeProfileController);
employeeRouter.get('/me/assignments', getMyEmployeeAssignmentsController);
employeeRouter.get('/assignment-options', getAssignmentOptionsController);

employeeRouter.post(
  '/',
  employeeUploadMiddleware,
  validateWithTempCleanup({ body: createEmployeeBodySchema }),
  createEmployeeController,
);

employeeRouter.get(
  '/',
  validate({ query: listEmployeesQuerySchema }),
  listEmployeesController,
);

employeeRouter.get(
  '/:id',
  validate({ params: employeeIdParamsSchema }),
  getEmployeeByIdController,
);

employeeRouter.patch(
  '/:id',
  validate({ params: employeeIdParamsSchema, body: updateEmployeeBodySchema }),
  updateEmployeeController,
);

employeeRouter.patch(
  '/:id/status',
  validate({ params: employeeIdParamsSchema, body: updateEmployeeStatusBodySchema }),
  updateEmployeeStatusController,
);

employeeRouter.get(
  '/:id/assignments',
  validate({ params: employeeIdParamsSchema }),
  getEmployeeAssignmentsController,
);

employeeRouter.post(
  '/:id/assignments',
  validate({ params: employeeIdParamsSchema, body: addEmployeeAssignmentBodySchema }),
  addEmployeeAssignmentController,
);

employeeRouter.patch(
  '/:id/assignments/:assignmentId',
  validate({ params: employeeAssignmentParamsSchema, body: updateEmployeeAssignmentBodySchema }),
  updateEmployeeAssignmentController,
);

employeeRouter.delete(
  '/:id/assignments/:assignmentId',
  validate({ params: employeeAssignmentParamsSchema }),
  revokeEmployeeAssignmentController,
);

employeeRouter.post(
  '/:id/resend-invitation',
  validate({ params: employeeIdParamsSchema }),
  resendEmployeeInvitationController,
);

employeeRouter.get(
  '/:id/photo',
  validate({ params: employeeIdParamsSchema }),
  getEmployeePhotoController,
);

employeeRouter.get(
  '/:id/documents/:documentId',
  validate({ params: employeeDocumentParamsSchema }),
  getEmployeeDocumentController,
);

// Shared branch/module-level employee directory router (mounted BEFORE requireSuperAdmin branchRouter)
export const branchModuleEmployeesRouter = Router();
branchModuleEmployeesRouter.get(
  '/:branchId/modules/:moduleId/employees',
  authenticate,
  requireOnboardedUser,
  validate({ params: branchModuleEmployeesParamsSchema, query: listEmployeesQuerySchema }),
  listBranchModuleEmployeesController,
);
