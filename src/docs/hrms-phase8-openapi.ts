export function buildHrmsPhase8OpenApiTags() {
  return [
    { name: 'HR Employee Profiles', description: 'Consolidated employee profile management, completion tracking, emergency contacts, and dependents' },
    { name: 'HR Employee Qualifications', description: 'Employee educational qualification records and certificate attachments' },
    { name: 'HR Work Experience', description: 'Previous employment records with non-overlapping experience calculations' },
    { name: 'HR Professional Registrations', description: 'Healthcare professional registration/licence tracking, internal HR verification, expiry, and renewal chains' },
    { name: 'HR Document Categories', description: 'Dynamic organization-scoped document category definitions with applicability rules' },
    { name: 'HR Employee Documents', description: 'Versioned private employee document uploads, encrypted storage, downloads, soft delete/restore, and expiry lists' },
    { name: 'HR Document Verification', description: 'Action-specific document verification, rejection, and re-upload request workflows' },
    { name: 'HR ID Card Settings', description: 'Organization-level ID card branding, colors, validity, privacy toggles, logo and protected signature uploads' },
    { name: 'HR Employee ID Cards', description: 'Double-sided CR80 and A4 print-ready employee ID card generation, revocation, loss marking, replacement, and bulk jobs' },
    { name: 'Public ID Card Verification', description: 'Optional rate-limited public QR verification endpoint returning minimal non-sensitive fields' },
    { name: 'HR Onboarding Templates', description: 'Dynamic versioned onboarding checklist templates with applicability rules' },
    { name: 'HR Employee Onboarding', description: 'Employee HR joining lifecycle separate from login onboarding, task completion/review, submission, approval, and completion' },
    { name: 'HR Letters', description: 'Allowlisted offer and appointment letter templates, previews, PDF issuance, downloads, and revocation' },
    { name: 'HR Employee Self-Service', description: 'Authenticated employee /hrms/me/* self-service endpoints' },
  ];
}

export function buildHrmsPhase8OpenApiPaths(apiPrefix: string) {
  const bearer = [{ bearerAuth: [] }];
  const ok = (description: string) => ({
    description,
    content: {
      'application/json': {
        schema: {
          type: 'object',
          properties: {
            success: { type: 'boolean', enum: [true] },
            message: { type: 'string' },
            data: { type: 'object' },
            requestId: { type: 'string', format: 'uuid' },
          },
        },
      },
    },
  });
  const pdfResp = (description: string) => ({
    description,
    content: { 'application/pdf': { schema: { type: 'string', format: 'binary' } } },
  });
  const fileResp = (description: string) => ({
    description,
    content: { 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } },
  });
  const errRef = (description: string) => ({
    description,
    content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
  });
  const commonErrors = {
    '401': errRef('Unauthorized'),
    '403': errRef('Forbidden — missing required role or explicit HRMS capability'),
    '404': errRef('Not found'),
    '409': errRef('Conflict or invalid state transition'),
    '422': errRef('Validation failed'),
  };
  const uuidParam = (name: string) => ({ in: 'path', name, required: true, schema: { type: 'string', format: 'uuid' } });
  const multipartSchema = {
    required: true,
    content: {
      'multipart/form-data': {
        schema: {
          type: 'object',
          properties: {
            file: { type: 'string', format: 'binary' },
          },
        },
      },
    },
  };

  return {
    // Summary
    [`${apiPrefix}/hrms/employee-management/summary`]: {
      get: {
        tags: ['HR Employee Profiles'],
        summary: 'Phase 8 operational aggregate summary',
        security: bearer,
        parameters: [
          { in: 'query', name: 'branchId', schema: { type: 'string', format: 'uuid' } },
          { in: 'query', name: 'departmentId', schema: { type: 'string', format: 'uuid' } },
        ],
        responses: { '200': ok('Summary fetched'), ...commonErrors },
      },
    },
    // Profiles
    [`${apiPrefix}/hrms/employees/{employeeId}/profile`]: {
      get: { tags: ['HR Employee Profiles'], summary: 'Get consolidated employee profile (HR_EMPLOYEE_PROFILE READ)', security: bearer, parameters: [uuidParam('employeeId')], responses: { '200': ok('Profile fetched'), ...commonErrors } },
      patch: { tags: ['HR Employee Profiles'], summary: 'Update employee profile (HR_EMPLOYEE_PROFILE WRITE, multi-branch safe)', security: bearer, parameters: [uuidParam('employeeId')], responses: { '200': ok('Profile updated'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/employees/{employeeId}/profile/completion`]: {
      get: { tags: ['HR Employee Profiles'], summary: 'Get profile completion calculation and missing fields', security: bearer, parameters: [uuidParam('employeeId')], responses: { '200': ok('Completion fetched'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/employees/{employeeId}/emergency-contacts`]: {
      get: { tags: ['HR Employee Profiles'], summary: 'List emergency contacts', security: bearer, parameters: [uuidParam('employeeId')], responses: { '200': ok('Listed'), ...commonErrors } },
      post: { tags: ['HR Employee Profiles'], summary: 'Create emergency contact', security: bearer, parameters: [uuidParam('employeeId')], responses: { '201': ok('Created'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/employees/{employeeId}/emergency-contacts/{itemId}`]: {
      patch: { tags: ['HR Employee Profiles'], summary: 'Update emergency contact', security: bearer, parameters: [uuidParam('employeeId'), uuidParam('itemId')], responses: { '200': ok('Updated'), ...commonErrors } },
      delete: { tags: ['HR Employee Profiles'], summary: 'Soft-delete emergency contact', security: bearer, parameters: [uuidParam('employeeId'), uuidParam('itemId')], responses: { '200': ok('Deleted'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/employees/{employeeId}/dependents`]: {
      get: { tags: ['HR Employee Profiles'], summary: 'List dependents (requires HR_SENSITIVE_DOCUMENTS READ)', security: bearer, parameters: [uuidParam('employeeId')], responses: { '200': ok('Listed'), ...commonErrors } },
      post: { tags: ['HR Employee Profiles'], summary: 'Create dependent', security: bearer, parameters: [uuidParam('employeeId')], responses: { '201': ok('Created'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/employees/{employeeId}/dependents/{itemId}`]: {
      patch: { tags: ['HR Employee Profiles'], summary: 'Update dependent', security: bearer, parameters: [uuidParam('employeeId'), uuidParam('itemId')], responses: { '200': ok('Updated'), ...commonErrors } },
      delete: { tags: ['HR Employee Profiles'], summary: 'Soft-delete dependent', security: bearer, parameters: [uuidParam('employeeId'), uuidParam('itemId')], responses: { '200': ok('Deleted'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/employees/{employeeId}/qualifications`]: {
      get: { tags: ['HR Employee Qualifications'], summary: 'List qualifications', security: bearer, parameters: [uuidParam('employeeId')], responses: { '200': ok('Listed'), ...commonErrors } },
      post: { tags: ['HR Employee Qualifications'], summary: 'Create qualification', security: bearer, parameters: [uuidParam('employeeId')], responses: { '201': ok('Created'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/employees/{employeeId}/qualifications/{itemId}`]: {
      patch: { tags: ['HR Employee Qualifications'], summary: 'Update qualification', security: bearer, parameters: [uuidParam('employeeId'), uuidParam('itemId')], responses: { '200': ok('Updated'), ...commonErrors } },
      delete: { tags: ['HR Employee Qualifications'], summary: 'Soft-delete qualification', security: bearer, parameters: [uuidParam('employeeId'), uuidParam('itemId')], responses: { '200': ok('Deleted'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/employees/{employeeId}/work-experiences`]: {
      get: { tags: ['HR Work Experience'], summary: 'List work experiences with non-overlapping total summary', security: bearer, parameters: [uuidParam('employeeId')], responses: { '200': ok('Listed'), ...commonErrors } },
      post: { tags: ['HR Work Experience'], summary: 'Create work experience', security: bearer, parameters: [uuidParam('employeeId')], responses: { '201': ok('Created'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/employees/{employeeId}/work-experiences/{itemId}`]: {
      patch: { tags: ['HR Work Experience'], summary: 'Update work experience', security: bearer, parameters: [uuidParam('employeeId'), uuidParam('itemId')], responses: { '200': ok('Updated'), ...commonErrors } },
      delete: { tags: ['HR Work Experience'], summary: 'Soft-delete work experience', security: bearer, parameters: [uuidParam('employeeId'), uuidParam('itemId')], responses: { '200': ok('Deleted'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/employees/{employeeId}/professional-registrations`]: {
      get: { tags: ['HR Professional Registrations'], summary: 'List professional registrations with expiry metadata', security: bearer, parameters: [uuidParam('employeeId')], responses: { '200': ok('Listed'), ...commonErrors } },
      post: { tags: ['HR Professional Registrations'], summary: 'Create professional registration', security: bearer, parameters: [uuidParam('employeeId')], responses: { '201': ok('Created'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/employees/{employeeId}/professional-registrations/{itemId}`]: {
      patch: { tags: ['HR Professional Registrations'], summary: 'Update professional registration', security: bearer, parameters: [uuidParam('employeeId'), uuidParam('itemId')], responses: { '200': ok('Updated'), ...commonErrors } },
      delete: { tags: ['HR Professional Registrations'], summary: 'Soft-delete professional registration', security: bearer, parameters: [uuidParam('employeeId'), uuidParam('itemId')], responses: { '200': ok('Deleted'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/employees/{employeeId}/professional-registrations/{itemId}/verify`]: {
      post: { tags: ['HR Professional Registrations'], summary: 'Internal HR review verification (HR_DOCUMENT_VERIFICATION WRITE)', security: bearer, parameters: [uuidParam('employeeId'), uuidParam('itemId')], responses: { '200': ok('Verified'), ...commonErrors } },
    },
    // Document Categories
    [`${apiPrefix}/hrms/document-categories`]: {
      post: { tags: ['HR Document Categories'], summary: 'Create dynamic document category (HR_DOCUMENT_CATEGORIES WRITE)', security: bearer, responses: { '201': ok('Created'), ...commonErrors } },
      get: { tags: ['HR Document Categories'], summary: 'List document categories', security: bearer, responses: { '200': ok('Listed'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/document-categories/{id}`]: {
      get: { tags: ['HR Document Categories'], summary: 'Get document category', security: bearer, parameters: [uuidParam('id')], responses: { '200': ok('Fetched'), ...commonErrors } },
      patch: { tags: ['HR Document Categories'], summary: 'Update document category', security: bearer, parameters: [uuidParam('id')], responses: { '200': ok('Updated'), ...commonErrors } },
      delete: { tags: ['HR Document Categories'], summary: 'Soft-delete document category', security: bearer, parameters: [uuidParam('id')], responses: { '200': ok('Deleted'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/document-categories/{id}/status`]: {
      patch: { tags: ['HR Document Categories'], summary: 'Activate or deactivate document category', security: bearer, parameters: [uuidParam('id')], responses: { '200': ok('Updated'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/document-categories/{id}/restore`]: {
      patch: { tags: ['HR Document Categories'], summary: 'Restore soft-deleted document category', security: bearer, parameters: [uuidParam('id')], responses: { '200': ok('Restored'), ...commonErrors } },
    },
    // Employee Documents
    [`${apiPrefix}/hrms/employees/{employeeId}/documents`]: {
      post: { tags: ['HR Employee Documents'], summary: 'Upload versioned employee document (PDF/JPG/JPEG/PNG/WEBP, max 10MB)', security: bearer, parameters: [uuidParam('employeeId')], requestBody: multipartSchema, responses: { '201': ok('Uploaded'), ...commonErrors } },
      get: { tags: ['HR Employee Documents'], summary: 'List employee documents and protected Aadhaar reference metadata', security: bearer, parameters: [uuidParam('employeeId')], responses: { '200': ok('Listed'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/documents/expiring`]: {
      get: { tags: ['HR Employee Documents'], summary: 'List upcoming expiring documents', security: bearer, responses: { '200': ok('Listed'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/documents/expired`]: {
      get: { tags: ['HR Employee Documents'], summary: 'List expired documents', security: bearer, responses: { '200': ok('Listed'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/documents/{documentId}`]: {
      get: { tags: ['HR Employee Documents'], summary: 'Get document details and version history', security: bearer, parameters: [uuidParam('documentId')], responses: { '200': ok('Fetched'), ...commonErrors } },
      delete: { tags: ['HR Employee Documents'], summary: 'Soft-delete document', security: bearer, parameters: [uuidParam('documentId')], responses: { '200': ok('Deleted'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/documents/{documentId}/restore`]: {
      patch: { tags: ['HR Employee Documents'], summary: 'Restore soft-deleted document', security: bearer, parameters: [uuidParam('documentId')], responses: { '200': ok('Restored'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/documents/{documentId}/download`]: {
      get: { tags: ['HR Employee Documents'], summary: 'Stream current document version privately (private, no-store, nosniff)', security: bearer, parameters: [uuidParam('documentId')], responses: { '200': fileResp('Document stream'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/documents/{documentId}/versions`]: {
      post: { tags: ['HR Employee Documents'], summary: 'Upload replacement document version (resets verification)', security: bearer, parameters: [uuidParam('documentId')], requestBody: multipartSchema, responses: { '201': ok('Version uploaded'), ...commonErrors } },
      get: { tags: ['HR Employee Documents'], summary: 'List document version history', security: bearer, parameters: [uuidParam('documentId')], responses: { '200': ok('Versions fetched'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/documents/{documentId}/versions/{versionId}/download`]: {
      get: { tags: ['HR Employee Documents'], summary: 'Download specific historical document version', security: bearer, parameters: [uuidParam('documentId'), uuidParam('versionId')], responses: { '200': fileResp('Document stream'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/documents/{documentId}/versions/{versionId}/verify`]: {
      post: { tags: ['HR Document Verification'], summary: 'Verify current document version (explicit HR_DOCUMENT_VERIFICATION WRITE, no self-approval)', security: bearer, parameters: [uuidParam('documentId'), uuidParam('versionId')], responses: { '200': ok('Verified'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/documents/{documentId}/versions/{versionId}/reject`]: {
      post: { tags: ['HR Document Verification'], summary: 'Reject document version with mandatory reason', security: bearer, parameters: [uuidParam('documentId'), uuidParam('versionId')], responses: { '200': ok('Rejected'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/documents/{documentId}/versions/{versionId}/request-reupload`]: {
      post: { tags: ['HR Document Verification'], summary: 'Request re-upload of document version with mandatory reason', security: bearer, parameters: [uuidParam('documentId'), uuidParam('versionId')], responses: { '200': ok('Re-upload requested'), ...commonErrors } },
    },
    // ID Cards
    [`${apiPrefix}/hrms/id-card-settings`]: {
      get: { tags: ['HR ID Card Settings'], summary: 'Get ID card settings (HR_ID_CARD_SETTINGS READ)', security: bearer, responses: { '200': ok('Fetched'), ...commonErrors } },
      put: { tags: ['HR ID Card Settings'], summary: 'Save ID card settings (HR_ID_CARD_SETTINGS WRITE)', security: bearer, responses: { '200': ok('Saved'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/id-card-settings/logo`]: {
      post: { tags: ['HR ID Card Settings'], summary: 'Upload organization logo for ID cards/letters', security: bearer, requestBody: multipartSchema, responses: { '200': ok('Logo uploaded'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/id-card-settings/signature`]: {
      post: { tags: ['HR ID Card Settings'], summary: 'Upload private authorized signature image', security: bearer, requestBody: multipartSchema, responses: { '200': ok('Signature uploaded'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/employees/{employeeId}/id-cards`]: {
      post: { tags: ['HR Employee ID Cards'], summary: 'Generate CR80 front/back employee ID card PDF', security: bearer, parameters: [uuidParam('employeeId')], responses: { '201': ok('Generated'), ...commonErrors } },
      get: { tags: ['HR Employee ID Cards'], summary: 'List employee ID card history', security: bearer, parameters: [uuidParam('employeeId')], responses: { '200': ok('Listed'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/id-cards/bulk-generate`]: {
      post: { tags: ['HR Employee ID Cards'], summary: 'Bulk generate employee ID cards (bounded batch, per-employee auth)', security: bearer, responses: { '201': ok('Bulk job completed'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/id-cards/bulk-jobs/{jobId}`]: {
      get: { tags: ['HR Employee ID Cards'], summary: 'Get bulk ID card generation job status and counts', security: bearer, parameters: [uuidParam('jobId')], responses: { '200': ok('Fetched'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/id-cards/bulk-jobs/{jobId}/download`]: {
      get: { tags: ['HR Employee ID Cards'], summary: 'Download bulk A4 printable ID cards PDF', security: bearer, parameters: [uuidParam('jobId')], responses: { '200': pdfResp('Bulk PDF'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/id-cards/{cardId}`]: {
      get: { tags: ['HR Employee ID Cards'], summary: 'Get ID card details', security: bearer, parameters: [uuidParam('cardId')], responses: { '200': ok('Fetched'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/id-cards/{cardId}/download`]: {
      get: { tags: ['HR Employee ID Cards'], summary: 'Download CR80 front/back ID card PDF', security: bearer, parameters: [uuidParam('cardId')], responses: { '200': pdfResp('CR80 PDF'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/id-cards/{cardId}/regenerate`]: {
      post: { tags: ['HR Employee ID Cards'], summary: 'Controlled ID card regeneration with new verification token', security: bearer, parameters: [uuidParam('cardId')], responses: { '200': ok('Regenerated'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/id-cards/{cardId}/revoke`]: {
      post: { tags: ['HR Employee ID Cards'], summary: 'Revoke active ID card', security: bearer, parameters: [uuidParam('cardId')], responses: { '200': ok('Revoked'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/id-cards/{cardId}/mark-lost`]: {
      post: { tags: ['HR Employee ID Cards'], summary: 'Mark active ID card as lost', security: bearer, parameters: [uuidParam('cardId')], responses: { '200': ok('Marked lost'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/id-cards/{cardId}/replace`]: {
      post: { tags: ['HR Employee ID Cards'], summary: 'Replace ID card and issue fresh QR token', security: bearer, parameters: [uuidParam('cardId')], responses: { '201': ok('Replaced'), ...commonErrors } },
    },
    [`${apiPrefix}/public/employee-cards/verify/{token}`]: {
      get: {
        tags: ['Public ID Card Verification'],
        summary: 'Verify opaque QR verification token (disabled by default, rate-limited, zero PII leak)',
        parameters: [{ in: 'path', name: 'token', required: true, schema: { type: 'string' } }],
        responses: { '200': ok('Card valid'), '403': errRef('Public verification disabled'), '404': errRef('Card invalid/expired/revoked') },
      },
    },
    // Onboarding
    [`${apiPrefix}/hrms/onboarding-templates`]: {
      post: { tags: ['HR Onboarding Templates'], summary: 'Create onboarding checklist template', security: bearer, responses: { '201': ok('Created'), ...commonErrors } },
      get: { tags: ['HR Onboarding Templates'], summary: 'List onboarding templates', security: bearer, responses: { '200': ok('Listed'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/onboarding-templates/{id}`]: {
      get: { tags: ['HR Onboarding Templates'], summary: 'Get onboarding template', security: bearer, parameters: [uuidParam('id')], responses: { '200': ok('Fetched'), ...commonErrors } },
      patch: { tags: ['HR Onboarding Templates'], summary: 'Update onboarding template (increments versionNumber)', security: bearer, parameters: [uuidParam('id')], responses: { '200': ok('Updated'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/onboarding-templates/{id}/status`]: {
      patch: { tags: ['HR Onboarding Templates'], summary: 'Activate or deactivate onboarding template', security: bearer, parameters: [uuidParam('id')], responses: { '200': ok('Updated'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/employees/{employeeId}/onboarding/start`]: {
      post: { tags: ['HR Employee Onboarding'], summary: 'Start HR onboarding workflow from template snapshot', security: bearer, parameters: [uuidParam('employeeId')], responses: { '201': ok('Started'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/employees/{employeeId}/onboarding`]: {
      get: { tags: ['HR Employee Onboarding'], summary: 'Get employee HR onboarding status and tasks', security: bearer, parameters: [uuidParam('employeeId')], responses: { '200': ok('Fetched'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/onboarding`]: {
      get: { tags: ['HR Employee Onboarding'], summary: 'List HR onboardings', security: bearer, responses: { '200': ok('Listed'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/onboarding/{id}`]: {
      get: { tags: ['HR Employee Onboarding'], summary: 'Get onboarding detail', security: bearer, parameters: [uuidParam('id')], responses: { '200': ok('Fetched'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/onboarding/{id}/tasks/{taskId}/complete`]: {
      post: { tags: ['HR Employee Onboarding'], summary: 'Complete onboarding task (DB-verified evidence)', security: bearer, parameters: [uuidParam('id'), uuidParam('taskId')], responses: { '200': ok('Completed'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/onboarding/{id}/tasks/{taskId}/review`]: {
      post: { tags: ['HR Employee Onboarding'], summary: 'Review onboarding task (HR_ONBOARDING_APPROVAL WRITE)', security: bearer, parameters: [uuidParam('id'), uuidParam('taskId')], responses: { '200': ok('Reviewed'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/onboarding/{id}/submit`]: {
      post: { tags: ['HR Employee Onboarding'], summary: 'Submit onboarding for HR approval', security: bearer, parameters: [uuidParam('id')], responses: { '200': ok('Submitted'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/onboarding/{id}/approve`]: {
      post: { tags: ['HR Employee Onboarding'], summary: 'Approve submitted onboarding (no self-approval)', security: bearer, parameters: [uuidParam('id')], responses: { '200': ok('Approved'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/onboarding/{id}/request-changes`]: {
      post: { tags: ['HR Employee Onboarding'], summary: 'Request onboarding corrections with reason', security: bearer, parameters: [uuidParam('id')], responses: { '200': ok('Changes requested'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/onboarding/{id}/complete`]: {
      post: { tags: ['HR Employee Onboarding'], summary: 'Mark approved onboarding as completed', security: bearer, parameters: [uuidParam('id')], responses: { '200': ok('Completed'), ...commonErrors } },
    },
    // Letters
    [`${apiPrefix}/hrms/letter-templates`]: {
      post: { tags: ['HR Letters'], summary: 'Create offer/appointment letter template (allowlisted placeholders only)', security: bearer, responses: { '201': ok('Created'), ...commonErrors } },
      get: { tags: ['HR Letters'], summary: 'List letter templates', security: bearer, responses: { '200': ok('Listed'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/letter-templates/{id}`]: {
      get: { tags: ['HR Letters'], summary: 'Get letter template', security: bearer, parameters: [uuidParam('id')], responses: { '200': ok('Fetched'), ...commonErrors } },
      patch: { tags: ['HR Letters'], summary: 'Update letter template', security: bearer, parameters: [uuidParam('id')], responses: { '200': ok('Updated'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/employees/{employeeId}/letters/preview`]: {
      post: { tags: ['HR Letters'], summary: 'Preview rendered offer/appointment letter', security: bearer, parameters: [uuidParam('employeeId')], responses: { '200': ok('Preview generated'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/employees/{employeeId}/letters/issue`]: {
      post: { tags: ['HR Letters'], summary: 'Issue offer/appointment letter PDF', security: bearer, parameters: [uuidParam('employeeId')], responses: { '201': ok('Issued'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/employees/{employeeId}/letters`]: {
      get: { tags: ['HR Letters'], summary: 'List employee letters', security: bearer, parameters: [uuidParam('employeeId')], responses: { '200': ok('Listed'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/letters/{id}/download`]: {
      get: { tags: ['HR Letters'], summary: 'Download issued letter PDF', security: bearer, parameters: [uuidParam('id')], responses: { '200': pdfResp('Letter PDF'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/letters/{id}/revoke`]: {
      post: { tags: ['HR Letters'], summary: 'Revoke issued letter', security: bearer, parameters: [uuidParam('id')], responses: { '200': ok('Revoked'), ...commonErrors } },
    },
    // Self-Service
    [`${apiPrefix}/hrms/me/profile`]: {
      get: { tags: ['HR Employee Self-Service'], summary: 'Get own profile', security: bearer, responses: { '200': ok('Fetched'), ...commonErrors } },
      patch: { tags: ['HR Employee Self-Service'], summary: 'Update own permitted self-service fields', security: bearer, responses: { '200': ok('Updated'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/me/documents`]: {
      get: { tags: ['HR Employee Self-Service'], summary: 'List own documents', security: bearer, responses: { '200': ok('Listed'), ...commonErrors } },
      post: { tags: ['HR Employee Self-Service'], summary: 'Upload own permitted document', security: bearer, requestBody: multipartSchema, responses: { '201': ok('Uploaded'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/me/documents/{documentId}/download`]: {
      get: { tags: ['HR Employee Self-Service'], summary: 'Download own permitted document', security: bearer, parameters: [uuidParam('documentId')], responses: { '200': fileResp('Document stream'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/me/id-card`]: {
      get: { tags: ['HR Employee Self-Service'], summary: 'Get own active ID card metadata', security: bearer, responses: { '200': ok('Fetched'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/me/id-card/download`]: {
      get: { tags: ['HR Employee Self-Service'], summary: 'Download own active ID card PDF', security: bearer, responses: { '200': pdfResp('CR80 PDF'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/me/onboarding`]: {
      get: { tags: ['HR Employee Self-Service'], summary: 'Get own HR onboarding status and checklist', security: bearer, responses: { '200': ok('Fetched'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/me/policies`]: {
      get: { tags: ['HR Employee Self-Service'], summary: 'List own applicable published HR policies', security: bearer, responses: { '200': ok('Listed'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/me/policies/{versionId}/acknowledge`]: {
      post: { tags: ['HR Employee Self-Service'], summary: 'Acknowledge published HR policy version', security: bearer, parameters: [uuidParam('versionId')], responses: { '201': ok('Acknowledged'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/me/letters`]: {
      get: { tags: ['HR Employee Self-Service'], summary: 'List own issued letters', security: bearer, responses: { '200': ok('Listed'), ...commonErrors } },
    },
    [`${apiPrefix}/hrms/me/letters/{id}/download`]: {
      get: { tags: ['HR Employee Self-Service'], summary: 'Download own issued letter PDF', security: bearer, parameters: [uuidParam('id')], responses: { '200': pdfResp('Letter PDF'), ...commonErrors } },
    },
  };
}
