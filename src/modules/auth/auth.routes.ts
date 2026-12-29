import { Router, type RequestHandler } from 'express';
import { authenticate } from '../../middlewares/authenticate.js';
import { csrfProtection } from '../../middlewares/csrf.js';
import { validate } from '../../middlewares/validate.js';
import { requireOnboardedUser } from '../access/authorization.service.js';
import { getMyAccessController } from '../admin-access/admin-access.controller.js';
import {
  changePasswordController,
  firstLoginChangePasswordController,
  loginController,
  loginHistoryController,
  logoutAllController,
  logoutController,
  refreshController,
} from './auth.controller.js';
import {
  changePasswordSchema,
  firstLoginChangePasswordSchema,
  loginHistoryQuerySchema,
  loginSchema,
} from './auth.validation.js';

export interface AuthRouterLimiters {
  loginLimiter: RequestHandler;
  refreshLimiter: RequestHandler;
  changePasswordLimiter: RequestHandler;
}

export function createAuthRouter(limiters: AuthRouterLimiters): Router {
  const router = Router();
  const { loginLimiter, refreshLimiter, changePasswordLimiter } = limiters;

  router.post(
    '/login',
    csrfProtection({ requireCsrfToken: false }),
    loginLimiter,
    validate({ body: loginSchema }),
    loginController,
  );

  router.post(
    '/refresh',
    csrfProtection({ requireCsrfToken: true }),
    refreshLimiter,
    refreshController,
  );

  router.post(
    '/logout',
    csrfProtection({ requireCsrfToken: true }),
    logoutController,
  );

  router.post('/logout-all', authenticate, logoutAllController);

  router.patch(
    '/change-password',
    authenticate,
    changePasswordLimiter,
    validate({ body: changePasswordSchema }),
    changePasswordController,
  );

  router.post(
    '/first-login/change-password',
    csrfProtection({ requireCsrfToken: false }),
    changePasswordLimiter,
    validate({ body: firstLoginChangePasswordSchema }),
    firstLoginChangePasswordController,
  );

  router.get(
    '/login-history',
    authenticate,
    validate({ query: loginHistoryQuerySchema }),
    loginHistoryController,
  );

  router.get('/my-access', authenticate, requireOnboardedUser, getMyAccessController);

  return router;
}
