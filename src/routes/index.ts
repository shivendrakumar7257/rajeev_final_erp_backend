import { Router } from 'express';
import type { RequestHandler } from 'express';
import { adminAccessRouter } from '../modules/admin-access/admin-access.routes.js';
import { adminRouter } from '../modules/admins/admin.routes.js';
import { createAuthRouter } from '../modules/auth/auth.routes.js';
import { branchRouter } from '../modules/branches/branch.routes.js';
import {
  branchModuleEmployeesRouter,
  employeeRouter,
} from '../modules/employees/employee.routes.js';
import { erpModuleRouter } from '../modules/erp-modules/erp-module.routes.js';
import { hrmsRouter } from '../modules/hrms/hrms.routes.js';
import { publicIdCardVerifyRouter } from '../modules/hrms/id-cards/id-card.routes.js';
import { publicCareersRouter } from '../modules/hrms/recruitment/public-careers.routes.js';
import { profileRouter } from '../modules/profile/profile.routes.js';
import { sessionRouter } from '../modules/sessions/session.routes.js';

export interface AuthRateLimiters {
  loginLimiter: RequestHandler;
  refreshLimiter: RequestHandler;
  changePasswordLimiter: RequestHandler;
}

export function createApiRouter(limiters: AuthRateLimiters): Router {
  const router = Router();
  const authRouter = createAuthRouter(limiters);

  authRouter.use(profileRouter);
  authRouter.use(sessionRouter);

  router.use('/auth', authRouter);
  router.use('/admins', adminAccessRouter);
  router.use('/admins', adminRouter);
  router.use('/employees', employeeRouter);
  // Mount branch/module employee directory BEFORE Super-Admin-only branchRouter
  router.use('/branches', branchModuleEmployeesRouter);
  router.use('/branches', branchRouter);
  router.use('/modules', erpModuleRouter);
  router.use('/hrms', hrmsRouter);
  router.use('/public', publicIdCardVerifyRouter);
  router.use('/public', publicCareersRouter);

  return router;
}
