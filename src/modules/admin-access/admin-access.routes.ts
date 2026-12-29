import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireSuperAdmin } from '../../middlewares/requireSuperAdmin.js';
import { validate } from '../../middlewares/validate.js';
import {
  getAdminAccessController,
  replaceAdminAccessController,
  revokeAdminBranchAccessController,
  revokeAdminModuleAccessController,
} from './admin-access.controller.js';
import {
  adminAccessParamsSchema,
  adminBranchAccessParamsSchema,
  adminModuleAccessParamsSchema,
  replaceAdminAccessBodySchema,
} from './admin-access.validation.js';

export const adminAccessRouter = Router();

// All Admin Access Management routes require live authentication and Super Admin privileges
adminAccessRouter.use(authenticate, requireSuperAdmin);

adminAccessRouter.get(
  '/:id/access',
  validate({ params: adminAccessParamsSchema }),
  getAdminAccessController,
);

adminAccessRouter.put(
  '/:id/access',
  validate({ params: adminAccessParamsSchema, body: replaceAdminAccessBodySchema }),
  replaceAdminAccessController,
);

adminAccessRouter.delete(
  '/:id/access/branches/:branchId',
  validate({ params: adminBranchAccessParamsSchema }),
  revokeAdminBranchAccessController,
);

adminAccessRouter.delete(
  '/:id/access/branches/:branchId/modules/:moduleId',
  validate({ params: adminModuleAccessParamsSchema }),
  revokeAdminModuleAccessController,
);
