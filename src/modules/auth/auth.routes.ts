import { Router, type RequestHandler } from 'express';
import { authenticate } from '../../middlewares/authenticate.js';
import { csrfProtection } from '../../middlewares/csrf.js';
import { validate } from '../../middlewares/validate.js';
import { prisma } from '../../config/database.js';
import { sendSuccess } from '../../utils/response.js';
import { authorizationService, requireOnboardedUser } from '../access/authorization.service.js';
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

  // Phase 25.2 — Unified Workspace Resolver (no role selector required during login)
  router.get('/workspaces', authenticate, requireOnboardedUser, async (req, res, next) => {
    try {
      const auth = req.auth!;
      const [access, employee, doctor, receptionist, labStaff] = await Promise.all([
        authorizationService.getEffectiveAccess(auth.userId),
        prisma.employeeProfile.findFirst({
          where: { userId: auth.userId, organizationId: auth.organizationId },
          select: { id: true, employeeCode: true, onboardingCompletedAt: true },
        }),
        prisma.doctorProfile.findFirst({
          where: { employee: { userId: auth.userId }, organizationId: auth.organizationId, profileStatus: 'ACTIVE' },
          select: { id: true, doctorCode: true, professionalDisplayName: true },
        }),
        prisma.receptionistProfile.findFirst({
          where: { employee: { userId: auth.userId }, organizationId: auth.organizationId, status: 'ACTIVE' },
          select: { id: true, receptionistCode: true },
        }),
        prisma.labStaffProfile.findFirst({
          where: { employeeProfile: { userId: auth.userId }, organizationId: auth.organizationId, status: 'ACTIVE' },
          select: { id: true, labStaffCode: true, operationalRole: true, canSignReports: true },
        }),
      ]);

      const workspaces: string[] = [];
      if (access.isSuperAdmin) workspaces.push('SUPER_ADMIN');
      if (access.accountType === 'ADMIN') workspaces.push('ADMIN');
      if (doctor) workspaces.push('DOCTOR');
      if (receptionist) workspaces.push('RECEPTIONIST');
      if (labStaff) workspaces.push('LABORATORY');
      if (employee) workspaces.push('EMPLOYEE_SELF_SERVICE');
      if (workspaces.length === 0) workspaces.push('BASIC');

      const defaultWorkspace =
        workspaces.find((w) => w !== 'EMPLOYEE_SELF_SERVICE') ?? workspaces[0] ?? 'BASIC';

      sendSuccess(res, 200, 'Workspaces resolved successfully', {
        userId: auth.userId,
        organizationId: auth.organizationId,
        accountType: access.accountType,
        isSuperAdmin: access.isSuperAdmin,
        employeeIdentity: employee,
        professionalProfiles: {
          doctor,
          receptionist,
          laboratory: labStaff,
        },
        accessibleBranches: access.accessibleBranches,
        availableWorkspaces: workspaces,
        employeeSelfServiceEligible: Boolean(employee),
        defaultWorkspace,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
