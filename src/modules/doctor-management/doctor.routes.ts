import { Router } from 'express';
import { consultationFeesRouter, doctorFeesNestedRouter } from './consultation-fees/consultation-fees.routes.js';
import { consultationTypesRouter } from './consultation-types/consultation-types.routes.js';
import { caseTakingNestedRouter } from './case-taking/case-taking.routes.js';
import { clinicalEncountersRouter } from './clinical-encounters/clinical-encounters.routes.js';
import { doctorAccessRouter } from './doctor-access/doctor-access.routes.js';
import { doctorAvailabilityRouter } from './doctor-availability/doctor-availability.routes.js';
import { doctorBranchesNestedRouter } from './doctor-branches/doctor-branches.routes.js';
import { doctorDashboardRouter } from './doctor-dashboard/doctor-dashboard.routes.js';
import {
  doctorDocumentsNestedRouter,
  doctorDocumentsRouter,
} from './doctor-documents/doctor-documents.routes.js';
import { doctorProfilesRouter } from './doctor-profiles/doctor-profiles.routes.js';
import {
  doctorPublicProfileAdminRouter,
  publicDoctorsRouter,
} from './doctor-public-profile/doctor-public-profile.routes.js';
import { doctorQueueRouter } from './doctor-queue/doctor-queue.routes.js';
import { doctorReportsRouter } from './doctor-reports/doctor-reports.routes.js';
import {
  doctorSchedulesNestedRouter,
  doctorSchedulesRouter,
} from './doctor-schedules/doctor-schedules.routes.js';
import { doctorSlotsRouter } from './doctor-slots/doctor-slots.routes.js';
import {
  doctorSpecialisationsNestedRouter,
  doctorSpecialisationsRouter,
} from './doctor-specialisations/doctor-specialisations.routes.js';
import { doctorTemplatesRouter } from './doctor-templates/doctor-templates.routes.js';
import { doctorFollowUpsRouter } from './follow-ups/follow-ups.routes.js';
import { investigationRequestsRouter } from './investigations/investigations.routes.js';
import { patientHistoryRouter } from './patient-history/patient-history.routes.js';
import { prescriptionsRouter } from './prescriptions/prescriptions.routes.js';

export function mountDoctorManagementRoutes(apiRouter: Router): void {
  // Composite /doctors router (static paths /configuration, /my-access, /me mounted BEFORE /:doctorId)
  const doctorsComposite = Router();
  doctorsComposite.use('/', doctorAccessRouter);
  doctorsComposite.use('/', doctorSpecialisationsNestedRouter);
  doctorsComposite.use('/', doctorDocumentsNestedRouter);
  doctorsComposite.use('/', doctorBranchesNestedRouter);
  doctorsComposite.use('/', doctorFeesNestedRouter);
  doctorsComposite.use('/', doctorSchedulesNestedRouter);
  doctorsComposite.use('/', doctorPublicProfileAdminRouter);
  doctorsComposite.use('/', doctorProfilesRouter);

  apiRouter.use('/doctors', doctorsComposite);
  apiRouter.use('/doctor-specialisations', doctorSpecialisationsRouter);
  apiRouter.use('/doctor-documents', doctorDocumentsRouter);
  apiRouter.use('/consultation-types', consultationTypesRouter);
  apiRouter.use('/consultation-fees', consultationFeesRouter);
  apiRouter.use('/doctor-schedules', doctorSchedulesRouter);
  apiRouter.use('/doctor-availability', doctorAvailabilityRouter);
  apiRouter.use('/doctor-slots', doctorSlotsRouter);
  apiRouter.use('/doctor-dashboard', doctorDashboardRouter);
  apiRouter.use('/doctor-queue', doctorQueueRouter);
  apiRouter.use('/patient-history', patientHistoryRouter);

  // Clinical encounters + homoeopathy case-taking nested under /:id/case-taking
  const encountersComposite = Router();
  encountersComposite.use('/', caseTakingNestedRouter);
  encountersComposite.use('/', clinicalEncountersRouter);
  apiRouter.use('/clinical-encounters', encountersComposite);

  apiRouter.use('/prescriptions', prescriptionsRouter);
  apiRouter.use('/investigation-requests', investigationRequestsRouter);
  apiRouter.use('/doctor-follow-ups', doctorFollowUpsRouter);
  apiRouter.use('/doctor-templates', doctorTemplatesRouter);
  apiRouter.use('/doctor-reports', doctorReportsRouter);

  // Public Website Hub allowlisted endpoints (unauthenticated)
  apiRouter.use('/public', publicDoctorsRouter);
}
