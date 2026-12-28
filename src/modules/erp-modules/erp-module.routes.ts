import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireSuperAdmin } from '../../middlewares/requireSuperAdmin.js';
import { validate } from '../../middlewares/validate.js';
import {
  createErpModuleController,
  listErpModulesController,
} from './erp-module.controller.js';
import {
  createErpModuleBodySchema,
  listErpModulesQuerySchema,
} from './erp-module.validation.js';

export const erpModuleRouter = Router();

// All Module Management routes require live authentication and Super Admin privileges
erpModuleRouter.use(authenticate, requireSuperAdmin);

erpModuleRouter.post(
  '/',
  validate({ body: createErpModuleBodySchema }),
  createErpModuleController,
);

erpModuleRouter.get(
  '/',
  validate({ query: listErpModulesQuerySchema }),
  listErpModulesController,
);
