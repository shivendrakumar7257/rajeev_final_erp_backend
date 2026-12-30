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
import { mountDoctorManagementRoutes } from '../modules/doctor-management/doctor.routes.js';
import { mountPatientManagementRoutes } from '../modules/patient-management/patient.routes.js';
import { receptionRouter } from '../modules/receptionist-management/reception.routes.js';
import { mountAppointmentRoutes } from '../modules/appointment-management/appointment.routes.js';
import { publicBookingRouter } from '../modules/appointment-management/public-booking.routes.js';
import { mountBillingRoutes } from '../modules/billing-management/billing.routes.js';
import { mountCommunicationRoutes } from '../modules/communication-management/communication.routes.js';
import { mountLaboratoryRoutes } from '../modules/laboratory-management/lab.routes.js';
import { patientPortalRouter } from '../modules/patient-portal/portal.routes.js';
import { publicIdCardVerifyRouter } from '../modules/hrms/id-cards/id-card.routes.js';
import { publicCareersRouter } from '../modules/hrms/recruitment/public-careers.routes.js';
import { mountWebsiteHubRoutes } from '../modules/website-hub/website-hub.routes.js';
import { mountMedicineStoreRoutes } from '../modules/medicine-store/store.routes.js';
import { mountWellnessAcademyRoutes } from '../modules/wellness-academy/academy.routes.js';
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
  mountDoctorManagementRoutes(router);
  mountPatientManagementRoutes(router);
  router.use('/reception', receptionRouter);
  mountAppointmentRoutes(router);
  mountBillingRoutes(router);
  mountCommunicationRoutes(router);
  mountLaboratoryRoutes(router);
  router.use('/patient-portal', patientPortalRouter);
  router.use('/public/booking', publicBookingRouter);
  mountWebsiteHubRoutes(router);
  mountMedicineStoreRoutes(router);
  mountWellnessAcademyRoutes(router);
  router.use('/public', publicIdCardVerifyRouter);
  router.use('/public', publicCareersRouter);

  return router;
}
