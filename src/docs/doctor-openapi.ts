export function buildDoctorOpenApiTags(): Array<{ name: string; description: string }> {
  return [
    { name: 'Doctor Configuration', description: 'Dynamic ERP module binding, integration status, and granular capability grants' },
    { name: 'Doctor Profiles', description: 'Doctor professional profiles linked to existing Employee records' },
    { name: 'Doctor Qualifications', description: 'Multiple academic/professional qualifications per doctor' },
    { name: 'Doctor Documents', description: 'Encrypted private professional documents, signatures, and stamps' },
    { name: 'Doctor Specialisations', description: 'Dynamic hierarchical specialisation management' },
    { name: 'Doctor Branches', description: 'Multi-branch assignments, primary branch control, and history' },
    { name: 'Consultation Types', description: 'Dynamic consultation types and allowed modes' },
    { name: 'Consultation Fees', description: 'Effective-dated versioned consultation fees with Decimal arithmetic' },
    { name: 'Doctor Schedules', description: 'Recurring and date-specific schedules with travel-buffer conflict checks' },
    { name: 'Doctor Availability', description: 'Manual blocks and HRMS leave/holiday integration' },
    { name: 'Doctor Slots', description: 'Concurrency-safe automatic slot generation, holds, and releases' },
    { name: 'Doctor Dashboard', description: 'Authorized doctor operational dashboard' },
    { name: 'Doctor Queue', description: 'Doctor-facing queue transitions consuming central appointment references' },
    { name: 'Patient History', description: 'Care-relationship gated chronological clinical timeline' },
    { name: 'Clinical Encounters', description: 'Structured clinical encounters with optimistic locking and immutable versions' },
    { name: 'Homoeopathy Case Taking', description: 'Optional clinician-entered structured homoeopathy case-taking records' },
    { name: 'Prescriptions', description: 'Doctor-only prescription creation, signing, amendment, and A4 PDF generation' },
    { name: 'Investigation Requests', description: 'Doctor investigation ordering and lab report review' },
    { name: 'Follow-ups', description: 'Follow-up recommendations, tracking, and clinician progress notes' },
    { name: 'Doctor Templates', description: 'Versioned clinical and case-taking templates' },
    { name: 'Doctor Reports', description: 'Authorized analytics and CSV/XLSX formula-safe exports' },
    { name: 'Doctor Public Profiles', description: 'Allowlisted Website Hub public doctor profiles and slot availability' },
  ];
}

export function buildDoctorOpenApiPaths(apiPrefix: string): Record<string, unknown> {
  const sec = [{ bearerAuth: [] }];
  const ok = (description: string) => ({ description });
  const op = (tag: string, summary: string, auth = true) => ({
    tags: [tag],
    summary,
    ...(auth ? { security: sec } : {}),
    responses: {
      '200': ok('Success'),
      ...(auth ? { '401': ok('Unauthorized'), '403': ok('Forbidden') } : {}),
      '422': ok('Validation failed'),
    },
  });

  return {
    [`${apiPrefix}/doctors/configuration`]: {
      get: op('Doctor Configuration', 'Get Doctor module ERP binding and integration status'),
      put: op('Doctor Configuration', 'Bind Doctor Management module to an existing ERP module (Super Admin)'),
    },
    [`${apiPrefix}/doctors/my-access`]: {
      get: op('Doctor Configuration', 'Resolve current user effective doctor capabilities'),
    },
    [`${apiPrefix}/doctors/integrations/status`]: {
      get: op('Doctor Configuration', 'Inspect future ERP module integration availability'),
    },
    [`${apiPrefix}/doctors/access/{userId}`]: {
      get: op('Doctor Configuration', 'Get user doctor permission grants'),
      put: op('Doctor Configuration', 'Replace user doctor capability grants (Super Admin)'),
      delete: op('Doctor Configuration', 'Revoke user doctor capability grants (Super Admin)'),
    },
    [`${apiPrefix}/doctors/me`]: {
      get: op('Doctor Profiles', 'Fetch authenticated doctor self-profile'),
    },
    [`${apiPrefix}/doctors`]: {
      post: op('Doctor Profiles', 'Create doctor profile linked to existing employee'),
      get: op('Doctor Profiles', 'List and search doctors with pagination and filters'),
    },
    [`${apiPrefix}/doctors/{doctorId}`]: {
      get: op('Doctor Profiles', 'Get full doctor profile details'),
      patch: op('Doctor Profiles', 'Update doctor profile with optimistic locking'),
    },
    [`${apiPrefix}/doctors/{doctorId}/verify`]: {
      post: op('Doctor Profiles', 'Explicitly verify or reject doctor profile/registration'),
    },
    [`${apiPrefix}/doctors/{doctorId}/activate`]: { post: op('Doctor Profiles', 'Activate verified doctor') },
    [`${apiPrefix}/doctors/{doctorId}/suspend`]: { post: op('Doctor Profiles', 'Suspend doctor and block future slots') },
    [`${apiPrefix}/doctors/{doctorId}/deactivate`]: { post: op('Doctor Profiles', 'Deactivate doctor') },
    [`${apiPrefix}/doctors/{doctorId}/archive`]: { post: op('Doctor Profiles', 'Archive doctor profile') },
    [`${apiPrefix}/doctors/{doctorId}/restore`]: { post: op('Doctor Profiles', 'Restore archived doctor profile') },
    [`${apiPrefix}/doctors/{doctorId}/history`]: { get: op('Doctor Profiles', 'View doctor profile audit change history') },
    [`${apiPrefix}/doctors/{doctorId}/qualifications`]: {
      post: op('Doctor Qualifications', 'Add qualification to doctor'),
      get: op('Doctor Qualifications', 'List doctor qualifications'),
    },
    [`${apiPrefix}/doctors/{doctorId}/qualifications/{qualificationId}/verify`]: {
      post: op('Doctor Qualifications', 'Verify or reject doctor qualification'),
    },
    [`${apiPrefix}/doctors/{doctorId}/qualifications/{qualificationId}`]: {
      delete: op('Doctor Qualifications', 'Soft-archive doctor qualification'),
    },
    [`${apiPrefix}/doctors/{doctorId}/specialisations`]: {
      put: op('Doctor Specialisations', 'Assign primary and secondary specialisations to doctor'),
    },
    [`${apiPrefix}/doctor-specialisations`]: {
      post: op('Doctor Specialisations', 'Create dynamic specialisation'),
      get: op('Doctor Specialisations', 'List specialisations'),
    },
    [`${apiPrefix}/doctor-specialisations/{id}`]: {
      patch: op('Doctor Specialisations', 'Update specialisation with hierarchy cycle validation'),
    },
    [`${apiPrefix}/doctor-specialisations/{id}/archive`]: { post: op('Doctor Specialisations', 'Archive unused specialisation') },
    [`${apiPrefix}/doctor-specialisations/{id}/restore`]: { post: op('Doctor Specialisations', 'Restore archived specialisation') },
    [`${apiPrefix}/doctors/{doctorId}/documents`]: {
      post: op('Doctor Documents', 'Upload encrypted professional document, signature, or stamp'),
      get: op('Doctor Documents', 'List doctor professional documents'),
    },
    [`${apiPrefix}/doctor-documents/expiring`]: { get: op('Doctor Documents', 'List expiring doctor documents') },
    [`${apiPrefix}/doctor-documents/expired`]: { get: op('Doctor Documents', 'List expired doctor documents') },
    [`${apiPrefix}/doctor-documents/{documentId}/verify`]: { post: op('Doctor Documents', 'Verify or reject document version') },
    [`${apiPrefix}/doctor-documents/{documentId}/download`]: { get: op('Doctor Documents', 'Stream decrypted private document with access log') },
    [`${apiPrefix}/doctors/{doctorId}/branches`]: {
      post: op('Doctor Branches', 'Assign doctor to a branch'),
      get: op('Doctor Branches', 'List doctor branch assignments and history'),
    },
    [`${apiPrefix}/doctors/{doctorId}/branches/{assignmentId}`]: {
      patch: op('Doctor Branches', 'Update branch assignment or set primary branch'),
      delete: op('Doctor Branches', 'End branch assignment while preserving history'),
    },
    [`${apiPrefix}/consultation-types`]: {
      post: op('Consultation Types', 'Create dynamic consultation type'),
      get: op('Consultation Types', 'List consultation types'),
    },
    [`${apiPrefix}/consultation-types/{id}`]: { patch: op('Consultation Types', 'Update consultation type') },
    [`${apiPrefix}/consultation-types/{id}/archive`]: { post: op('Consultation Types', 'Archive consultation type') },
    [`${apiPrefix}/consultation-types/{id}/restore`]: { post: op('Consultation Types', 'Restore consultation type') },
    [`${apiPrefix}/consultation-fees`]: {
      post: op('Consultation Fees', 'Create effective-dated consultation fee'),
      get: op('Consultation Fees', 'List consultation fees'),
    },
    [`${apiPrefix}/consultation-fees/resolve`]: {
      get: op('Consultation Fees', 'Resolve applicable fee, advance requirement, and follow-up eligibility'),
    },
    [`${apiPrefix}/consultation-fees/{feeId}/versions`]: {
      post: op('Consultation Fees', 'Create new effective-dated fee version without mutating history'),
    },
    [`${apiPrefix}/doctors/{doctorId}/fees`]: { get: op('Consultation Fees', 'List fee history for doctor') },
    [`${apiPrefix}/doctor-schedules`]: {
      post: op('Doctor Schedules', 'Create doctor schedule with conflict checks'),
      get: op('Doctor Schedules', 'List doctor schedules'),
    },
    [`${apiPrefix}/doctor-schedules/{scheduleId}/publish`]: {
      post: op('Doctor Schedules', 'Publish schedule with concurrency-safe overlap and roster validation'),
    },
    [`${apiPrefix}/doctor-schedules/{scheduleId}/exceptions`]: {
      post: op('Doctor Schedules', 'Add schedule exception'),
    },
    [`${apiPrefix}/doctor-schedules/{scheduleId}/archive`]: { post: op('Doctor Schedules', 'Archive schedule') },
    [`${apiPrefix}/doctors/{doctorId}/schedules`]: { get: op('Doctor Schedules', 'List schedules for doctor') },
    [`${apiPrefix}/doctor-availability/blocks`]: {
      post: op('Doctor Availability', 'Block doctor availability window'),
      get: op('Doctor Availability', 'List active availability blocks'),
    },
    [`${apiPrefix}/doctor-availability/blocks/{blockId}/unblock`]: {
      post: op('Doctor Availability', 'Deactivate availability block'),
    },
    [`${apiPrefix}/doctor-availability/hrms-constraints`]: {
      get: op('Doctor Availability', 'Inspect HRMS approved leave and holiday constraints'),
    },
    [`${apiPrefix}/doctor-availability/sync-leaves`]: {
      post: op('Doctor Availability', 'Sync HRMS approved/cancelled leaves with doctor availability'),
    },
    [`${apiPrefix}/doctor-slots/generate`]: {
      post: op('Doctor Slots', 'Generate future non-overlapping slots respecting schedules, breaks, leaves, and holidays'),
    },
    [`${apiPrefix}/doctor-slots`]: { get: op('Doctor Slots', 'Query slots by doctor, branch, date, and status') },
    [`${apiPrefix}/doctor-slots/hold`]: { post: op('Doctor Slots', 'Hold slot temporarily with expiry token') },
    [`${apiPrefix}/doctor-slots/release`]: { post: op('Doctor Slots', 'Release active slot hold') },
    [`${apiPrefix}/doctor-slots/{slotId}/block`]: { post: op('Doctor Slots', 'Manually block unbooked slot') },
    [`${apiPrefix}/doctor-slots/{slotId}/unblock`]: { post: op('Doctor Slots', 'Unblock slot') },
    [`${apiPrefix}/doctor-slots/{slotId}/history`]: { get: op('Doctor Slots', 'View slot audit history') },
    [`${apiPrefix}/doctor-dashboard`]: { get: op('Doctor Dashboard', 'Fetch authorized doctor dashboard metrics') },
    [`${apiPrefix}/doctor-queue`]: { get: op('Doctor Queue', 'View doctor patient queue') },
    [`${apiPrefix}/doctor-queue/enqueue`]: { post: op('Doctor Queue', 'Enqueue checked-in central appointment') },
    [`${apiPrefix}/doctor-queue/{entryId}/call`]: { post: op('Doctor Queue', 'Call patient') },
    [`${apiPrefix}/doctor-queue/{entryId}/start`]: { post: op('Doctor Queue', 'Start consultation (assigned doctor only)') },
    [`${apiPrefix}/doctor-queue/{entryId}/complete`]: { post: op('Doctor Queue', 'Complete queue entry') },
    [`${apiPrefix}/doctor-queue/{entryId}/hold`]: { post: op('Doctor Queue', 'Hold queue entry') },
    [`${apiPrefix}/doctor-queue/{entryId}/skip`]: { post: op('Doctor Queue', 'Skip queue entry') },
    [`${apiPrefix}/doctor-queue/{entryId}/return-waiting`]: { post: op('Doctor Queue', 'Return patient to waiting state') },
    [`${apiPrefix}/doctor-queue/{entryId}/refer`]: { post: op('Doctor Queue', 'Refer patient to another active doctor') },
    [`${apiPrefix}/patient-history/{patientId}/timeline`]: {
      get: op('Patient History', 'Care-relationship gated chronological patient clinical timeline'),
    },
    [`${apiPrefix}/clinical-encounters`]: {
      post: op('Clinical Encounters', 'Start clinical encounter (requires verified Patient module integration)'),
      get: op('Clinical Encounters', 'List authorized doctor encounters'),
    },
    [`${apiPrefix}/clinical-encounters/{id}`]: {
      get: op('Clinical Encounters', 'Get encounter detail (authoring doctor only)'),
      patch: op('Clinical Encounters', 'Auto-save / update encounter draft with optimistic locking'),
    },
    [`${apiPrefix}/clinical-encounters/{id}/case-taking`]: {
      put: op('Homoeopathy Case Taking', 'Save optional structured homoeopathy case-taking record'),
      get: op('Homoeopathy Case Taking', 'Fetch homoeopathy case-taking record'),
    },
    [`${apiPrefix}/clinical-encounters/{id}/vitals`]: { post: op('Clinical Encounters', 'Record vitals with BMI calc or correction chain') },
    [`${apiPrefix}/clinical-encounters/{id}/diagnoses`]: { post: op('Clinical Encounters', 'Add diagnosis entry') },
    [`${apiPrefix}/clinical-encounters/{id}/attachments`]: { post: op('Clinical Encounters', 'Upload private encrypted clinical attachment') },
    [`${apiPrefix}/clinical-encounters/{id}/attachments/{attachmentId}/download`]: {
      get: op('Clinical Encounters', 'Stream decrypted clinical attachment'),
    },
    [`${apiPrefix}/clinical-encounters/{id}/finalize`]: { post: op('Clinical Encounters', 'Finalize encounter and snapshot immutable version') },
    [`${apiPrefix}/clinical-encounters/{id}/amendments`]: { post: op('Clinical Encounters', 'Amend finalized encounter with mandatory reason') },
    [`${apiPrefix}/prescriptions`]: {
      post: op('Prescriptions', 'Create draft prescription'),
      get: op('Prescriptions', 'List doctor prescriptions'),
    },
    [`${apiPrefix}/prescriptions/{id}/finalize`]: { post: op('Prescriptions', 'Sign prescription (active authoring doctor only)') },
    [`${apiPrefix}/prescriptions/{id}/amendments`]: { post: op('Prescriptions', 'Amend signed prescription with reason') },
    [`${apiPrefix}/prescriptions/{id}/cancel`]: { post: op('Prescriptions', 'Cancel prescription with reason') },
    [`${apiPrefix}/prescriptions/{id}/pdf`]: { get: op('Prescriptions', 'Generate A4 multi-page prescription PDF') },
    [`${apiPrefix}/investigation-requests`]: {
      post: op('Investigation Requests', 'Create lab investigation request'),
      get: op('Investigation Requests', 'List investigation requests'),
    },
    [`${apiPrefix}/investigation-requests/{id}/cancel`]: { post: op('Investigation Requests', 'Cancel investigation request') },
    [`${apiPrefix}/investigation-requests/{id}/items/{itemId}/review`]: {
      post: op('Investigation Requests', 'Record doctor review & acknowledgement for lab report'),
    },
    [`${apiPrefix}/doctor-follow-ups`]: {
      post: op('Follow-ups', 'Recommend patient follow-up'),
      get: op('Follow-ups', 'List due/upcoming/missed/completed follow-ups'),
    },
    [`${apiPrefix}/doctor-follow-ups/{id}`]: { patch: op('Follow-ups', 'Update follow-up progress notes or status') },
    [`${apiPrefix}/doctor-templates`]: {
      post: op('Doctor Templates', 'Create versioned clinical or case-taking template'),
      get: op('Doctor Templates', 'List templates'),
    },
    [`${apiPrefix}/doctor-templates/{id}/versions`]: { post: op('Doctor Templates', 'Create/publish new template version') },
    [`${apiPrefix}/doctor-templates/{id}/archive`]: { post: op('Doctor Templates', 'Archive template') },
    [`${apiPrefix}/doctor-templates/{id}/restore`]: { post: op('Doctor Templates', 'Restore template') },
    [`${apiPrefix}/doctor-reports/catalog`]: { get: op('Doctor Reports', 'List available report catalog') },
    [`${apiPrefix}/doctor-reports/{reportCode}`]: { get: op('Doctor Reports', 'Run or export doctor report (json|csv|xlsx)') },
    [`${apiPrefix}/doctors/{doctorId}/public-profile`]: { put: op('Doctor Public Profiles', 'Create or update draft public profile') },
    [`${apiPrefix}/doctors/{doctorId}/public-profile/publish`]: { post: op('Doctor Public Profiles', 'Publish verified active doctor profile') },
    [`${apiPrefix}/doctors/{doctorId}/public-profile/unpublish`]: { post: op('Doctor Public Profiles', 'Unpublish doctor profile') },
    [`${apiPrefix}/public/doctors`]: { get: op('Doctor Public Profiles', 'Public allowlisted doctor directory', false) },
    [`${apiPrefix}/public/doctors/{slug}`]: { get: op('Doctor Public Profiles', 'Public allowlisted doctor detail', false) },
    [`${apiPrefix}/public/doctors/{slug}/availability`]: { get: op('Doctor Public Profiles', 'Public available slot projection', false) },
  };
}
