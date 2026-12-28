import { Router } from 'express';
import type { RequestHandler } from 'express';
import { adminRouter } from '../modules/admins/admin.routes.js';
import { createAuthRouter } from '../modules/auth/auth.routes.js';
import { branchRouter } from '../modules/branches/branch.routes.js';
import { erpModuleRouter } from '../modules/erp-modules/erp-module.routes.js';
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
  router.use('/admins', adminRouter);
  router.use('/branches', branchRouter);
  router.use('/modules', erpModuleRouter);

  return router;
}
