export function buildPatientOpenApiTags(): Array<{ name: string; description: string }> {
  return [
    { name: 'Patient Configuration', description: 'Dynamic ERP module binding, UHID policy, RBAC capability grants, and integration status' },
    { name: 'Patient Registration', description: 'Full, quick, walk-in, provisional, emergency, and dependent patient registration with atomic UHID generation' },
    { name: 'Patient Directory', description: 'Paginated, normalized, branch-scoped and privacy-preserving cross-branch patient search' },
    { name: 'Patient Contacts', description: 'Multiple mobile, WhatsApp, and email contacts with verification reset on change' },
    { name: 'Patient Addresses', description: 'Multiple patient addresses with single active primary enforcement and history' },
    { name: 'Patient Verification', description: 'Single-use HMAC-hashed OTP verification with cooldown, attempt limits, and replay protection' },
    { name: 'Patient Family', description: 'Family relationships separate from medical record access' },
    { name: 'Patient Guardians', description: 'Scoped representative/guardian authorizations with live expiry and revocation enforcement' },
    { name: 'Patient Emergency Contacts', description: 'Multiple emergency contacts with single primary enforcement' },
    { name: 'Patient Documents', description: 'Private encrypted document storage with versioning, access logging, and stale-version protection' },
    { name: 'Patient Medical History', description: 'Structured versioned medical history separated by source and clinician review' },
    { name: 'Patient Allergies', description: 'Structured versioned allergy records with explicit clinical verification states' },
    { name: 'Patient Consent', description: 'Versioned consent templates, exact wording snapshots, withdrawal, and consent PDF' },
    { name: 'Patient ID Cards', description: 'CR80 front/back, A4, bulk PDF patient ID cards with opaque QR verification' },
    { name: 'Patient Timeline', description: 'Unified chronological cursor-paginated patient timeline (zero duplicate record store)' },
    { name: 'Patient Duplicate Management', description: 'Normalized duplicate detection and candidate review workflow' },
    { name: 'Patient Merge', description: 'Maker-checker patient record merge with impact preview, alias traceability, and conflict safety' },
    { name: 'Patient Import', description: 'CSV/XLSX bulk patient import template, dry-run preview, idempotent confirm, and error rows' },
    { name: 'Patient Export', description: 'Formula-safe CSV/XLSX/JSON directory export excluding sensitive clinical data' },
    { name: 'Patient Dashboard', description: 'Authorized patient KPI dashboard' },
    { name: 'Patient Reports', description: 'Registration, branch, source, demographic, duplicate, consent, and operational reports' },
  ];
}

export function buildPatientOpenApiPaths(apiPrefix: string): Record<string, unknown> {
  const sec = [{ bearerAuth: [] }];
  const op = (tag: string, summary: string, auth = true, status = '200', permission?: string) => ({
    tags: [tag],
    summary,
    description: permission ? `Required capability: \`${permission}\`` : summary,
    ...(auth ? { security: sec } : {}),
    responses: {
      [status]: { description: 'Success' },
      ...(auth ? { '401': { description: 'Unauthorized' }, '403': { description: 'Forbidden' } } : {}),
      '409': { description: 'Conflict / duplicate / optimistic lock' },
      '422': { description: 'Validation failed' },
    },
  });

  const patientIdParam = [{ in: 'path', name: 'patientId', required: true, schema: { type: 'string', format: 'uuid' } }];
  const idParam = [{ in: 'path', name: 'id', required: true, schema: { type: 'string', format: 'uuid' } }];

  return {
    [`${apiPrefix}/patients/configuration`]: {
      get: op('Patient Configuration', 'Get Patient Management module configuration'),
      put: op('Patient Configuration', 'Bind Patient Management to an existing ERP module (Super Admin)', true, '200', 'SUPER_ADMIN'),
    },
    [`${apiPrefix}/patients/my-access`]: {
      get: op('Patient Configuration', 'Resolve effective patient module capabilities for authenticated user'),
    },
    [`${apiPrefix}/patients/integrations/status`]: {
      get: op('Patient Configuration', 'Inspect messaging and cross-module integration status'),
    },
    [`${apiPrefix}/patients/access/{userId}`]: {
      put: op('Patient Configuration', 'Replace user granular patient capability grants (Super Admin)', true, '200', 'SUPER_ADMIN'),
      delete: op('Patient Configuration', 'Revoke user granular patient capability grants (Super Admin)', true, '200', 'SUPER_ADMIN'),
    },
    [`${apiPrefix}/patients`]: {
      post: op('Patient Registration', 'Register a new patient with atomic permanent UHID generation', true, '201', 'PATIENT_REGISTER'),
      get: op('Patient Directory', 'Paginated patient directory listing', true, '200', 'PATIENT_SEARCH'),
    },
    [`${apiPrefix}/patients/quick-register`]: {
      post: op('Patient Registration', 'Quick walk-in patient registration', true, '201', 'PATIENT_REGISTER'),
    },
    [`${apiPrefix}/patients/search`]: {
      get: op('Patient Directory', 'Search patients with normalized filters and cross-branch lookup', true, '200', 'PATIENT_SEARCH'),
    },
    [`${apiPrefix}/patients/by-uhid/{uhid}`]: {
      get: { ...op('Patient Directory', 'Lookup patient by permanent UHID (resolves merged aliases)', true, '200', 'PATIENT_SEARCH'), parameters: [{ in: 'path', name: 'uhid', required: true, schema: { type: 'string' } }] },
    },
    [`${apiPrefix}/patients/{patientId}`]: {
      get: { ...op('Patient Directory', 'Get patient profile details', true, '200', 'PATIENT_READ'), parameters: patientIdParam },
      patch: { ...op('Patient Registration', 'Update patient demographics (optimistic lock)', true, '200', 'PATIENT_UPDATE'), parameters: patientIdParam },
    },
    [`${apiPrefix}/patients/{patientId}/complete-registration`]: {
      post: { ...op('Patient Registration', 'Complete a provisional/emergency registration', true, '200', 'PATIENT_UPDATE'), parameters: patientIdParam },
    },
    [`${apiPrefix}/patients/{patientId}/archive`]: {
      post: { ...op('Patient Registration', 'Archive patient (preserves all historical records)', true, '200', 'PATIENT_ARCHIVE'), parameters: patientIdParam },
    },
    [`${apiPrefix}/patients/{patientId}/restore`]: {
      post: { ...op('Patient Registration', 'Restore archived patient to ACTIVE', true, '200', 'PATIENT_RESTORE'), parameters: patientIdParam },
    },
    [`${apiPrefix}/patients/{patientId}/status`]: {
      post: { ...op('Patient Registration', 'Transition patient lifecycle status', true, '200', 'PATIENT_UPDATE'), parameters: patientIdParam },
    },
    [`${apiPrefix}/patients/{patientId}/photo`]: {
      post: { ...op('Patient Registration', 'Upload encrypted patient photograph', true, '200', 'PATIENT_UPDATE'), parameters: patientIdParam },
      get: { ...op('Patient Directory', 'Stream decrypted patient photograph', true, '200', 'PATIENT_READ'), parameters: patientIdParam },
    },
    [`${apiPrefix}/patients/{patientId}/identifiers`]: {
      post: { ...op('Patient Registration', 'Store optional encrypted patient identifier (masked + blind index)', true, '201', 'PATIENT_UPDATE'), parameters: patientIdParam },
    },
    [`${apiPrefix}/patients/{patientId}/contacts`]: {
      get: { ...op('Patient Contacts', 'List patient contacts and history', true, '200', 'PATIENT_READ'), parameters: patientIdParam },
      post: { ...op('Patient Contacts', 'Add patient contact (primary-safe)', true, '201', 'PATIENT_CONTACT_UPDATE'), parameters: patientIdParam },
    },
    [`${apiPrefix}/patients/{patientId}/contacts/{id}`]: {
      patch: { ...op('Patient Contacts', 'Update patient contact (resets verification on value change)', true, '200', 'PATIENT_CONTACT_UPDATE'), parameters: [...patientIdParam, ...idParam] },
    },
    [`${apiPrefix}/patients/{patientId}/addresses`]: {
      get: { ...op('Patient Addresses', 'List patient addresses and history', true, '200', 'PATIENT_READ'), parameters: patientIdParam },
      post: { ...op('Patient Addresses', 'Add patient address (single active primary)', true, '201', 'PATIENT_UPDATE'), parameters: patientIdParam },
    },
    [`${apiPrefix}/patients/{patientId}/addresses/{id}`]: {
      patch: { ...op('Patient Addresses', 'Update or archive patient address', true, '200', 'PATIENT_UPDATE'), parameters: [...patientIdParam, ...idParam] },
    },
    [`${apiPrefix}/patients/{patientId}/emergency-contacts`]: {
      get: { ...op('Patient Emergency Contacts', 'List emergency contacts', true, '200', 'PATIENT_READ'), parameters: patientIdParam },
      post: { ...op('Patient Emergency Contacts', 'Add emergency contact', true, '201', 'PATIENT_UPDATE'), parameters: patientIdParam },
    },
    [`${apiPrefix}/patients/{patientId}/emergency-contacts/{id}`]: {
      patch: { ...op('Patient Emergency Contacts', 'Update or remove emergency contact', true, '200', 'PATIENT_UPDATE'), parameters: [...patientIdParam, ...idParam] },
    },
    [`${apiPrefix}/patients/{patientId}/branches`]: {
      get: { ...op('Patient Directory', 'List patient branch relationships', true, '200', 'PATIENT_READ'), parameters: patientIdParam },
      post: { ...op('Patient Directory', 'Link existing patient to another branch (same UHID)', true, '200', 'PATIENT_BRANCH_ACCESS'), parameters: patientIdParam },
    },
    [`${apiPrefix}/patients/{patientId}/care-relationships`]: {
      get: { ...op('Patient Directory', 'List authorized doctor-patient care relationships', true, '200', 'PATIENT_READ'), parameters: patientIdParam },
      post: { ...op('Patient Directory', 'Grant explicit doctor-patient care relationship', true, '201', 'PATIENT_BRANCH_ACCESS'), parameters: patientIdParam },
    },
    [`${apiPrefix}/patients/{patientId}/family`]: {
      get: { ...op('Patient Family', 'List family relationships', true, '200', 'PATIENT_READ'), parameters: patientIdParam },
      post: { ...op('Patient Family', 'Create family relationship (no auto medical access)', true, '201', 'PATIENT_FAMILY_MANAGE'), parameters: patientIdParam },
    },
    [`${apiPrefix}/patients/{patientId}/family/{id}`]: {
      patch: { ...op('Patient Family', 'Update or remove family relationship', true, '200', 'PATIENT_FAMILY_MANAGE'), parameters: [...patientIdParam, ...idParam] },
    },
    [`${apiPrefix}/patients/{patientId}/representatives`]: {
      get: { ...op('Patient Guardians', 'List guardian/representative authorizations', true, '200', 'PATIENT_READ'), parameters: patientIdParam },
      post: { ...op('Patient Guardians', 'Grant scoped representative/guardian authorization', true, '201', 'PATIENT_GUARDIAN_MANAGE'), parameters: patientIdParam },
    },
    [`${apiPrefix}/patients/{patientId}/representatives/{id}/check-scope`]: {
      post: { ...op('Patient Guardians', 'Verify live representative scope authorization', true, '200', 'PATIENT_READ'), parameters: [...patientIdParam, ...idParam] },
    },
    [`${apiPrefix}/patients/{patientId}/representatives/{id}/revoke`]: {
      post: { ...op('Patient Guardians', 'Immediately revoke representative authorization', true, '200', 'PATIENT_GUARDIAN_MANAGE'), parameters: [...patientIdParam, ...idParam] },
    },
    [`${apiPrefix}/patients/{patientId}/documents`]: {
      get: { ...op('Patient Documents', 'List encrypted patient documents and versions', true, '200', 'PATIENT_DOCUMENT_READ'), parameters: patientIdParam },
      post: { ...op('Patient Documents', 'Upload encrypted patient document or replacement version', true, '201', 'PATIENT_DOCUMENT_UPLOAD'), parameters: patientIdParam },
    },
    [`${apiPrefix}/patients/{patientId}/documents/{id}/download`]: {
      get: { ...op('Patient Documents', 'Download decrypted patient document (logged)', true, '200', 'PATIENT_DOCUMENT_READ'), parameters: [...patientIdParam, ...idParam] },
    },
    [`${apiPrefix}/patients/{patientId}/documents/{id}/verify`]: {
      post: { ...op('Patient Documents', 'Verify latest document version (stale-version safe)', true, '200', 'PATIENT_DOCUMENT_VERIFY'), parameters: [...patientIdParam, ...idParam] },
    },
    [`${apiPrefix}/patients/{patientId}/documents/{id}/reject`]: {
      post: { ...op('Patient Documents', 'Reject latest document version with reason', true, '200', 'PATIENT_DOCUMENT_VERIFY'), parameters: [...patientIdParam, ...idParam] },
    },
    [`${apiPrefix}/patients/{patientId}/medical-history`]: {
      get: { ...op('Patient Medical History', 'Get structured versioned medical history', true, '200', 'PATIENT_MEDICAL_HISTORY_READ'), parameters: patientIdParam },
      post: { ...op('Patient Medical History', 'Add medical history entry', true, '201', 'PATIENT_MEDICAL_HISTORY_WRITE'), parameters: patientIdParam },
    },
    [`${apiPrefix}/patients/{patientId}/medical-history/{id}`]: {
      patch: { ...op('Patient Medical History', 'Update/review medical history (versioned)', true, '200', 'PATIENT_MEDICAL_HISTORY_WRITE'), parameters: [...patientIdParam, ...idParam] },
    },
    [`${apiPrefix}/patients/{patientId}/allergies`]: {
      get: { ...op('Patient Allergies', 'Get structured allergy records', true, '200', 'PATIENT_ALLERGY_READ'), parameters: patientIdParam },
      post: { ...op('Patient Allergies', 'Add patient allergy entry', true, '201', 'PATIENT_ALLERGY_WRITE'), parameters: patientIdParam },
    },
    [`${apiPrefix}/patients/{patientId}/allergies/{id}`]: {
      patch: { ...op('Patient Allergies', 'Update, verify, or archive allergy (versioned)', true, '200', 'PATIENT_ALLERGY_WRITE'), parameters: [...patientIdParam, ...idParam] },
    },
    [`${apiPrefix}/patient-consent-templates`]: {
      get: op('Patient Consent', 'List organization consent templates'),
      post: op('Patient Consent', 'Create versioned consent template', true, '201', 'PATIENT_CONSENT_CREATE'),
    },
    [`${apiPrefix}/patients/{patientId}/consents`]: {
      get: { ...op('Patient Consent', 'List patient consents with live validity', true, '200', 'PATIENT_CONSENT_READ'), parameters: patientIdParam },
      post: { ...op('Patient Consent', 'Record patient consent with exact wording snapshot', true, '201', 'PATIENT_CONSENT_CREATE'), parameters: patientIdParam },
    },
    [`${apiPrefix}/patients/{patientId}/consents/{id}/withdraw`]: {
      post: { ...op('Patient Consent', 'Withdraw consent prospectively', true, '200', 'PATIENT_CONSENT_REVOKE'), parameters: [...patientIdParam, ...idParam] },
    },
    [`${apiPrefix}/patients/{patientId}/consents/{id}/pdf`]: {
      get: { ...op('Patient Consent', 'Download consent snapshot PDF', true, '200', 'PATIENT_CONSENT_READ'), parameters: [...patientIdParam, ...idParam] },
    },
    [`${apiPrefix}/patients/{patientId}/id-card`]: {
      post: { ...op('Patient ID Cards', 'Generate CR80/A4 patient ID card', true, '201', 'PATIENT_ID_CARD_GENERATE'), parameters: patientIdParam },
    },
    [`${apiPrefix}/patients/{patientId}/id-card/pdf`]: {
      get: { ...op('Patient ID Cards', 'Download active patient ID card PDF', true, '200', 'PATIENT_ID_CARD_GENERATE'), parameters: patientIdParam },
    },
    [`${apiPrefix}/patients/{patientId}/id-card/reissue`]: {
      post: { ...op('Patient ID Cards', 'Reissue patient ID card (invalidates old QR)', true, '201', 'PATIENT_ID_CARD_REISSUE'), parameters: patientIdParam },
    },
    [`${apiPrefix}/patients/{patientId}/id-card/revoke`]: {
      post: { ...op('Patient ID Cards', 'Revoke active patient ID card', true, '200', 'PATIENT_ID_CARD_REISSUE'), parameters: patientIdParam },
    },
    [`${apiPrefix}/patients/id-cards/bulk-pdf`]: {
      post: op('Patient ID Cards', 'Generate bulk A4 patient ID card PDF', true, '200', 'PATIENT_ID_CARD_GENERATE'),
    },
    [`${apiPrefix}/public/patient-cards/verify/{token}`]: {
      get: op('Patient ID Cards', 'Public non-PHI opaque QR card verification', false),
    },
    [`${apiPrefix}/patients/{patientId}/timeline`]: {
      get: { ...op('Patient Timeline', 'Unified chronological cursor-paginated timeline', true, '200', 'PATIENT_TIMELINE_READ'), parameters: patientIdParam },
    },
    [`${apiPrefix}/patient-verification/send-otp`]: {
      post: op('Patient Verification', 'Send contact verification OTP challenge', true, '200', 'PATIENT_CONTACT_VERIFY'),
    },
    [`${apiPrefix}/patient-verification/verify-otp`]: {
      post: op('Patient Verification', 'Verify single-use OTP challenge', true, '200', 'PATIENT_CONTACT_VERIFY'),
    },
    [`${apiPrefix}/patient-verification/resend-otp`]: {
      post: op('Patient Verification', 'Resend OTP challenge honoring cooldown', true, '200', 'PATIENT_CONTACT_VERIFY'),
    },
    [`${apiPrefix}/patients/check-duplicates`]: {
      post: op('Patient Duplicate Management', 'Check for duplicate patient candidates', true, '200', 'PATIENT_SEARCH'),
    },
    [`${apiPrefix}/patients/duplicate-candidates`]: {
      get: op('Patient Duplicate Management', 'List persisted duplicate candidates', true, '200', 'PATIENT_DUPLICATE_REVIEW'),
    },
    [`${apiPrefix}/patients/duplicate-candidates/{id}/review`]: {
      post: { ...op('Patient Duplicate Management', 'Review duplicate candidate', true, '200', 'PATIENT_DUPLICATE_REVIEW'), parameters: idParam },
    },
    [`${apiPrefix}/patients/merge-requests`]: {
      get: op('Patient Merge', 'List patient merge requests', true, '200', 'PATIENT_MERGE_REQUEST'),
      post: op('Patient Merge', 'Create patient merge request with impact preview', true, '201', 'PATIENT_MERGE_REQUEST'),
    },
    [`${apiPrefix}/patients/merge-requests/{id}`]: {
      get: { ...op('Patient Merge', 'Get merge request details', true, '200', 'PATIENT_MERGE_REQUEST'), parameters: idParam },
    },
    [`${apiPrefix}/patients/merge-requests/{id}/approve`]: {
      post: { ...op('Patient Merge', 'Approve and execute merge (no self-approval)', true, '200', 'PATIENT_MERGE_APPROVE'), parameters: idParam },
    },
    [`${apiPrefix}/patients/merge-requests/{id}/reject`]: {
      post: { ...op('Patient Merge', 'Reject merge request', true, '200', 'PATIENT_MERGE_APPROVE'), parameters: idParam },
    },
    [`${apiPrefix}/patient-import/template`]: {
      get: op('Patient Import', 'Download CSV/XLSX patient import template', true, '200', 'PATIENT_IMPORT'),
    },
    [`${apiPrefix}/patient-import/preview`]: {
      post: op('Patient Import', 'Upload and dry-run validate patient import batch', true, '201', 'PATIENT_IMPORT'),
    },
    [`${apiPrefix}/patient-import/{id}/confirm`]: {
      post: { ...op('Patient Import', 'Confirm validated patient import batch', true, '200', 'PATIENT_IMPORT'), parameters: idParam },
    },
    [`${apiPrefix}/patient-import/{id}/status`]: {
      get: { ...op('Patient Import', 'Get patient import batch status', true, '200', 'PATIENT_IMPORT'), parameters: idParam },
    },
    [`${apiPrefix}/patient-import/{id}/errors`]: {
      get: { ...op('Patient Import', 'Get patient import row errors and duplicate warnings', true, '200', 'PATIENT_IMPORT'), parameters: idParam },
    },
    [`${apiPrefix}/patient-export`]: {
      get: op('Patient Export', 'Export non-clinical formula-safe patient directory (CSV/XLSX/JSON)', true, '200', 'PATIENT_EXPORT'),
    },
    [`${apiPrefix}/patient-dashboard`]: {
      get: op('Patient Dashboard', 'Patient module KPI dashboard', true, '200', 'PATIENT_REPORT_VIEW'),
    },
    [`${apiPrefix}/patient-reports/registrations`]: {
      get: op('Patient Reports', 'Patient registration report', true, '200', 'PATIENT_REPORT_VIEW'),
    },
    [`${apiPrefix}/patient-reports/branches`]: {
      get: op('Patient Reports', 'Branch-wise patient report', true, '200', 'PATIENT_REPORT_VIEW'),
    },
    [`${apiPrefix}/patient-reports/sources`]: {
      get: op('Patient Reports', 'Registration source report', true, '200', 'PATIENT_REPORT_VIEW'),
    },
    [`${apiPrefix}/patient-reports/demographics`]: {
      get: op('Patient Reports', 'Age-group and gender summary report', true, '200', 'PATIENT_REPORT_VIEW'),
    },
    [`${apiPrefix}/patient-reports/duplicates`]: {
      get: op('Patient Reports', 'Duplicate and merge history report', true, '200', 'PATIENT_REPORT_VIEW'),
    },
    [`${apiPrefix}/patient-reports/consents`]: {
      get: op('Patient Reports', 'Consent status report', true, '200', 'PATIENT_REPORT_VIEW'),
    },
    [`${apiPrefix}/patient-reports/operations`]: {
      get: op('Patient Reports', 'Operational patient reports summary', true, '200', 'PATIENT_REPORT_VIEW'),
    },
  };
}
