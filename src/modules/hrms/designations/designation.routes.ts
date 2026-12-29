import { Router } from 'express';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import {
  createDesignationController,
  deleteDesignationController,
  getDesignationByIdController,
  listDesignationEmployeesController,
  listDesignationsController,
  restoreDesignationController,
  updateDesignationController,
  updateDesignationStatusController,
} from './designation.controller.js';
import {
  createDesignationBodySchema,
  designationIdParamsSchema,
  listDesignationEmployeesQuerySchema,
  listDesignationsQuerySchema,
  updateDesignationBodySchema,
  updateDesignationStatusBodySchema,
} from './designation.validation.js';

export const designationRouter = Router();

designationRouter.use(authenticate, requireOnboardedUser);

designationRouter.post(
  '/',
  validate({ body: createDesignationBodySchema }),
  createDesignationController,
);
designationRouter.get(
  '/',
  validate({ query: listDesignationsQuerySchema }),
  listDesignationsController,
);
designationRouter.get(
  '/:id',
  validate({ params: designationIdParamsSchema }),
  getDesignationByIdController,
);
designationRouter.patch(
  '/:id',
  validate({ params: designationIdParamsSchema, body: updateDesignationBodySchema }),
  updateDesignationController,
);
designationRouter.patch(
  '/:id/status',
  validate({ params: designationIdParamsSchema, body: updateDesignationStatusBodySchema }),
  updateDesignationStatusController,
);
designationRouter.delete(
  '/:id',
  validate({ params: designationIdParamsSchema }),
  deleteDesignationController,
);
designationRouter.patch(
  '/:id/restore',
  validate({ params: designationIdParamsSchema }),
  restoreDesignationController,
);
designationRouter.get(
  '/:id/employees',
  validate({ params: designationIdParamsSchema, query: listDesignationEmployeesQuerySchema }),
  listDesignationEmployeesController,
);
