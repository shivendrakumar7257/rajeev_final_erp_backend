import { Router } from 'express';
import { authenticate } from '../../../middlewares/authenticate.js';
import { requireSuperAdmin } from '../../../middlewares/requireSuperAdmin.js';
import { validate } from '../../../middlewares/validate.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import {
  configureHrmsController,
  getHrEmployeeByIdController,
  getHrmsConfigurationController,
  getMyHrmsAccessController,
  getUserHrmsAccessController,
  listHrEmployeesController,
  replaceUserHrmsAccessController,
  revokeUserBranchHrmsAccessController,
} from './hrms-access.controller.js';
import {
  configureHrmsBodySchema,
  hrmsEmployeeIdParamsSchema,
  hrmsUserBranchParamsSchema,
  hrmsUserIdParamsSchema,
  listHrEmployeesQuerySchema,
  replaceUserHrmsAccessBodySchema,
} from './hrms-access.validation.js';

export const hrmsAccessRouter = Router();

hrmsAccessRouter.use(authenticate, requireOnboardedUser);

// HRMS Configuration
hrmsAccessRouter.post(
  '/configuration',
  requireSuperAdmin,
  validate({ body: configureHrmsBodySchema }),
  configureHrmsController,
);
hrmsAccessRouter.get('/configuration', getHrmsConfigurationController);

// Self-service effective HRMS permissions
hrmsAccessRouter.get('/my-access', getMyHrmsAccessController);

// Super Admin HRMS granular capability grants
hrmsAccessRouter.get(
  '/access/users/:userId',
  requireSuperAdmin,
  validate({ params: hrmsUserIdParamsSchema }),
  getUserHrmsAccessController,
);
hrmsAccessRouter.put(
  '/access/users/:userId',
  requireSuperAdmin,
  validate({ params: hrmsUserIdParamsSchema, body: replaceUserHrmsAccessBodySchema }),
  replaceUserHrmsAccessController,
);
hrmsAccessRouter.delete(
  '/access/users/:userId/branches/:branchId',
  requireSuperAdmin,
  validate({ params: hrmsUserBranchParamsSchema }),
  revokeUserBranchHrmsAccessController,
);

// Centralized HR Employee Directory (cross-module visibility)
hrmsAccessRouter.get(
  '/employees',
  validate({ query: listHrEmployeesQuerySchema }),
  listHrEmployeesController,
);
hrmsAccessRouter.get(
  '/employees/:employeeId',
  validate({ params: hrmsEmployeeIdParamsSchema }),
  getHrEmployeeByIdController,
);
