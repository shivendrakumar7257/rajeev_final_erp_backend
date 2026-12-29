import { Router } from 'express';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import {
  assignDepartmentBranchesController,
  createDepartmentController,
  deleteDepartmentController,
  getDepartmentByIdController,
  listDepartmentEmployeesController,
  listDepartmentsController,
  removeDepartmentBranchController,
  removeDepartmentHeadController,
  restoreDepartmentController,
  setDepartmentHeadController,
  updateDepartmentController,
  updateDepartmentStatusController,
} from './department.controller.js';
import {
  assignDepartmentBranchesBodySchema,
  createDepartmentBodySchema,
  departmentBranchParamsSchema,
  departmentIdParamsSchema,
  listDepartmentEmployeesQuerySchema,
  listDepartmentsQuerySchema,
  setDepartmentHeadBodySchema,
  updateDepartmentBodySchema,
  updateDepartmentStatusBodySchema,
} from './department.validation.js';

export const departmentRouter = Router();

departmentRouter.use(authenticate, requireOnboardedUser);

departmentRouter.post(
  '/',
  validate({ body: createDepartmentBodySchema }),
  createDepartmentController,
);
departmentRouter.get(
  '/',
  validate({ query: listDepartmentsQuerySchema }),
  listDepartmentsController,
);
departmentRouter.get(
  '/:id',
  validate({ params: departmentIdParamsSchema }),
  getDepartmentByIdController,
);
departmentRouter.patch(
  '/:id',
  validate({ params: departmentIdParamsSchema, body: updateDepartmentBodySchema }),
  updateDepartmentController,
);
departmentRouter.patch(
  '/:id/status',
  validate({ params: departmentIdParamsSchema, body: updateDepartmentStatusBodySchema }),
  updateDepartmentStatusController,
);
departmentRouter.delete(
  '/:id',
  validate({ params: departmentIdParamsSchema }),
  deleteDepartmentController,
);
departmentRouter.patch(
  '/:id/restore',
  validate({ params: departmentIdParamsSchema }),
  restoreDepartmentController,
);
departmentRouter.post(
  '/:id/branches',
  validate({ params: departmentIdParamsSchema, body: assignDepartmentBranchesBodySchema }),
  assignDepartmentBranchesController,
);
departmentRouter.delete(
  '/:id/branches/:branchId',
  validate({ params: departmentBranchParamsSchema }),
  removeDepartmentBranchController,
);
departmentRouter.put(
  '/:id/branches/:branchId/head',
  validate({ params: departmentBranchParamsSchema, body: setDepartmentHeadBodySchema }),
  setDepartmentHeadController,
);
departmentRouter.delete(
  '/:id/branches/:branchId/head',
  validate({ params: departmentBranchParamsSchema }),
  removeDepartmentHeadController,
);
departmentRouter.get(
  '/:id/employees',
  validate({ params: departmentIdParamsSchema, query: listDepartmentEmployeesQuerySchema }),
  listDepartmentEmployeesController,
);
