import { Router } from 'express';
import { patientAccessRouter } from './patient-access/patient-access.routes.js';
import { patientAddressesNestedRouter } from './patient-addresses/patient-addresses.routes.js';
import { patientAllergiesNestedRouter } from './patient-allergies/patient-allergies.routes.js';
import { patientBranchesNestedRouter } from './patient-branches/patient-branches.routes.js';
import {
  patientConsentsNestedRouter,
  patientConsentTemplatesRouter,
} from './patient-consents/patient-consents.routes.js';
import { patientContactsNestedRouter } from './patient-contacts/patient-contacts.routes.js';
import {
  patientDocumentCategoriesRouter,
  patientDocumentsNestedRouter,
} from './patient-documents/patient-documents.routes.js';
import { patientDuplicatesRouter } from './patient-duplicates/patient-duplicates.routes.js';
import { patientEmergencyContactsNestedRouter } from './patient-emergency-contacts/patient-emergency-contacts.routes.js';
import { patientExportRouter } from './patient-export/patient-export.routes.js';
import { patientFamilyNestedRouter } from './patient-family/patient-family.routes.js';
import { patientGuardiansNestedRouter } from './patient-guardians/patient-guardians.routes.js';
import {
  patientIdCardsBulkRouter,
  patientIdCardsNestedRouter,
  publicPatientCardVerifyRouter,
} from './patient-id-cards/patient-id-cards.routes.js';
import { patientImportRouter } from './patient-import/patient-import.routes.js';
import { patientMedicalHistoryNestedRouter } from './patient-medical-history/patient-medical-history.routes.js';
import { patientMergeRouter } from './patient-merge/patient-merge.routes.js';
import { patientProfilesRouter } from './patient-profiles/patient-profiles.routes.js';
import { patientDashboardRouter, patientReportsRouter } from './patient-reports/patient-reports.routes.js';
import { patientTimelineNestedRouter } from './patient-timeline/patient-timeline.routes.js';
import { patientVerificationRouter } from './patient-verification/patient-verification.routes.js';

export function mountPatientManagementRoutes(apiRouter: Router): void {
  // Composite /patients router — STATIC routes MUST be mounted BEFORE dynamic /:patientId routes!
  const patientsComposite = Router();

  // 1. Static / configuration / access / integration status
  patientsComposite.use('/', patientAccessRouter);

  // 2. Static duplicate & merge routes (/check-duplicates, /duplicate-candidates, /merge-requests)
  patientsComposite.use('/', patientDuplicatesRouter);
  patientsComposite.use('/merge-requests', patientMergeRouter);

  // 3. Static bulk ID card route
  patientsComposite.use('/id-cards', patientIdCardsBulkRouter);

  // 4. Nested patient sub-resources (/:patientId/*)
  patientsComposite.use('/', patientContactsNestedRouter);
  patientsComposite.use('/', patientAddressesNestedRouter);
  patientsComposite.use('/', patientEmergencyContactsNestedRouter);
  patientsComposite.use('/', patientBranchesNestedRouter);
  patientsComposite.use('/', patientFamilyNestedRouter);
  patientsComposite.use('/', patientGuardiansNestedRouter);
  patientsComposite.use('/', patientDocumentsNestedRouter);
  patientsComposite.use('/', patientMedicalHistoryNestedRouter);
  patientsComposite.use('/', patientAllergiesNestedRouter);
  patientsComposite.use('/', patientConsentsNestedRouter);
  patientsComposite.use('/', patientIdCardsNestedRouter);
  patientsComposite.use('/', patientTimelineNestedRouter);

  // 5. Core patient registration / search / by-uhid / /:patientId CRUD
  patientsComposite.use('/', patientProfilesRouter);

  apiRouter.use('/patients', patientsComposite);
  apiRouter.use('/patient-verification', patientVerificationRouter);
  apiRouter.use('/patient-document-categories', patientDocumentCategoriesRouter);
  apiRouter.use('/patient-consent-templates', patientConsentTemplatesRouter);
  apiRouter.use('/patient-import', patientImportRouter);
  apiRouter.use('/patient-export', patientExportRouter);
  apiRouter.use('/patient-dashboard', patientDashboardRouter);
  apiRouter.use('/patient-reports', patientReportsRouter);

  // Public opaque QR verification endpoint (strictly non-PHI & rate-limited)
  apiRouter.use('/public', publicPatientCardVerifyRouter);
}
