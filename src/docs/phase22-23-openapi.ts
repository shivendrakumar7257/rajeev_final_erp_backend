export function buildPhase22To23OpenApiTags(): Array<{ name: string; description: string }> {
  return [
    {
      name: 'Phase 22 — Laboratory Management',
      description:
        'Administrative laboratory catalogue, effective-dated pricing, packages, employee-linked lab staff, granular RBAC, external partners, orders, private report document workflow (review/approve/release/correct/withdraw), billing/communication integration, dashboard & exports',
    },
    {
      name: 'Phase 23 — Patient Portal',
      description:
        'Dedicated patient-facing authentication context (separate JWT audience, OTP login, refresh rotation), dashboard, profile preferences & change requests, explicit family authorization & live expiry checks, appointments, own queue status, prescriptions, released lab reports, invoices/payments/Razorpay, follow-ups, ID card PDF, consents & notifications',
    },
    {
      name: 'Phase 25 — Unified Workspaces',
      description:
        'Single ERP login workspace resolver exposing professional workspaces (Doctor, Receptionist, Laboratory, HR, Billing) and Employee Self-Service eligibility',
    },
  ];
}

export function buildPhase22To23OpenApiPaths(apiPrefix: string): Record<string, unknown> {
  const secured = [{ bearerAuth: [] }];
  const portalSecured = [{ patientPortalBearerAuth: [] }];
  const ok = (description: string) => ({ description });

  return {
    // Unified Workspaces (Phase 25.2)
    [`${apiPrefix}/auth/workspaces`]: {
      get: {
        tags: ['Phase 25 — Unified Workspaces'],
        security: secured,
        summary: 'Resolve authenticated staff user workspaces, employee identity, and ESS eligibility',
        responses: { '200': ok('OK'), '401': ok('Unauthorized') },
      },
    },

    // Phase 22 — Laboratory Management
    [`${apiPrefix}/lab/configuration`]: {
      get: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'Get laboratory module configuration', responses: { '200': ok('OK') } },
      put: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'Bind ERP module and configure laboratory settings', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/lab/permissions/grants`]: {
      post: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'Grant or deny granular laboratory capability', responses: { '201': ok('Created') } },
    },
    [`${apiPrefix}/lab/staff`]: {
      post: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'Assign existing ERP employee to laboratory staff role', responses: { '201': ok('Created') } },
      get: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'List laboratory staff profiles', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/lab/staff/{id}/status`]: {
      patch: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'Update laboratory staff status (suspension revokes access immediately)', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/lab/categories`]: {
      post: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'Create dynamic test category', responses: { '201': ok('Created') } },
      get: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'List test categories', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/lab/categories/{id}`]: {
      patch: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'Update or archive test category', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/lab/tests`]: {
      post: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'Create laboratory test master entry', responses: { '201': ok('Created') } },
      get: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'Search and filter laboratory test catalogue', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/lab/tests/bulk-import`]: {
      post: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'Bulk administrative import of laboratory tests', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/lab/tests/{id}`]: {
      patch: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'Update, archive, or restore laboratory test', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/lab/prices`]: {
      post: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'Record effective-dated org/branch test price', responses: { '201': ok('Created') } },
    },
    [`${apiPrefix}/lab/prices/preview`]: {
      post: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'Preview backend-authoritative pricing (deduplicates tests included in packages)', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/lab/packages`]: {
      post: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'Create laboratory service package', responses: { '201': ok('Created') } },
      get: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'List active laboratory packages', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/lab/external-partners`]: {
      post: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'Register external laboratory partner', responses: { '201': ok('Created') } },
      get: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'List external laboratory partners', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/lab/external-partners/{id}`]: {
      patch: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'Update external laboratory partner', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/lab/investigation-requests`]: {
      get: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'List doctor investigation requests available to laboratory staff', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/lab/orders`]: {
      post: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'Create laboratory order (doctor referral idempotent, walk-in, optional billing invoice)', responses: { '201': ok('Created') } },
      get: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'List laboratory orders', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/lab/orders/{id}`]: {
      get: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'Get laboratory order details, items, history, and reports', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/lab/orders/{id}/status`]: {
      post: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'Transition laboratory order status with audit trail', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/lab/orders/{id}/cancel`]: {
      post: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'Cancel laboratory order with mandatory reason', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/lab/orders/{id}/label-pdf`]: {
      get: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'Download administrative laboratory order reference slip PDF', responses: { '200': ok('PDF') } },
    },
    [`${apiPrefix}/lab/orders/{id}/reports`]: {
      post: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'Upload private laboratory report PDF/image', responses: { '201': ok('Created') } },
    },
    [`${apiPrefix}/lab/reports/{id}`]: {
      get: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'Get laboratory report metadata & access logs', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/lab/reports/{id}/submit`]: {
      post: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'Submit draft report for review', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/lab/reports/{id}/review`]: {
      post: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'Review laboratory report', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/lab/reports/{id}/reject`]: {
      post: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'Reject laboratory report with reason', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/lab/reports/{id}/approve`]: {
      post: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'Approve laboratory report (requires authorized signing credentials)', responses: { '200': ok('OK'), '403': ok('Signing rights required') } },
    },
    [`${apiPrefix}/lab/reports/{id}/release`]: {
      post: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'Release approved report to doctor & patient portal', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/lab/reports/{id}/correct`]: {
      post: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'Upload corrected report version (preserves previous version as SUPERSEDED)', responses: { '201': ok('Created') } },
    },
    [`${apiPrefix}/lab/reports/{id}/withdraw`]: {
      post: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'Withdraw report with mandatory reason', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/lab/reports/{id}/download`]: {
      get: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'Stream private report file with audit logging', responses: { '200': ok('Binary stream') } },
    },
    [`${apiPrefix}/lab/dashboard`]: {
      get: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'Laboratory operational dashboard', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/lab/analytics/{reportType}`]: {
      get: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'Generate laboratory analytics report (15 report types)', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/lab/analytics/{reportType}/export`]: {
      get: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'Export laboratory report as CSV, XLSX, or PDF', responses: { '200': ok('File') } },
    },
    [`${apiPrefix}/lab/audit-logs`]: {
      get: { tags: ['Phase 22 — Laboratory Management'], security: secured, summary: 'Get laboratory audit logs', responses: { '200': ok('OK') } },
    },

    // Phase 23 — Patient Portal
    [`${apiPrefix}/patient-portal/auth/request-otp`]: {
      post: { tags: ['Phase 23 — Patient Portal'], summary: 'Request patient portal OTP challenge (generic anti-enumeration response)', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/patient-portal/auth/resend-otp`]: {
      post: { tags: ['Phase 23 — Patient Portal'], summary: 'Resend OTP challenge with cooldown enforcement', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/patient-portal/auth/verify-otp`]: {
      post: { tags: ['Phase 23 — Patient Portal'], summary: 'Verify OTP and establish separate Patient Portal session', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/patient-portal/auth/refresh`]: {
      post: { tags: ['Phase 23 — Patient Portal'], summary: 'Rotate patient portal refresh token with replay detection', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/patient-portal/auth/logout`]: {
      post: { tags: ['Phase 23 — Patient Portal'], security: portalSecured, summary: 'Logout current patient portal session', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/patient-portal/auth/logout-all`]: {
      post: { tags: ['Phase 23 — Patient Portal'], security: portalSecured, summary: 'Revoke all patient portal sessions', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/patient-portal/sessions`]: {
      get: { tags: ['Phase 23 — Patient Portal'], security: portalSecured, summary: 'List active patient portal sessions', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/patient-portal/sessions/{id}`]: {
      delete: { tags: ['Phase 23 — Patient Portal'], security: portalSecured, summary: 'Revoke a specific portal session', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/patient-portal/login-history`]: {
      get: { tags: ['Phase 23 — Patient Portal'], security: portalSecured, summary: 'Get portal login history', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/patient-portal/dashboard`]: {
      get: { tags: ['Phase 23 — Patient Portal'], security: portalSecured, summary: 'Consolidated patient portal dashboard', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/patient-portal/profile`]: {
      get: { tags: ['Phase 23 — Patient Portal'], security: portalSecured, summary: 'Get permitted patient profile details', responses: { '200': ok('OK') } },
      patch: { tags: ['Phase 23 — Patient Portal'], security: portalSecured, summary: 'Update safe preferences or request sensitive field correction', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/patient-portal/family`]: {
      get: { tags: ['Phase 23 — Patient Portal'], security: portalSecured, summary: 'List verified authorized family/guardian records', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/patient-portal/family/link-request`]: {
      post: { tags: ['Phase 23 — Patient Portal'], security: portalSecured, summary: 'Submit family/guardian link request (pending verification)', responses: { '201': ok('Created') } },
    },
    [`${apiPrefix}/patient-portal/family/switch`]: {
      post: { tags: ['Phase 23 — Patient Portal'], security: portalSecured, summary: 'Switch active patient context for this session', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/patient-portal/family/{linkId}`]: {
      delete: { tags: ['Phase 23 — Patient Portal'], security: portalSecured, summary: 'Revoke family/guardian authorization link', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/patient-portal/appointments`]: {
      get: { tags: ['Phase 23 — Patient Portal'], security: portalSecured, summary: 'List own/authorized appointments', responses: { '200': ok('OK') } },
      post: { tags: ['Phase 23 — Patient Portal'], security: portalSecured, summary: 'Book appointment via shared Phase 19 engine', responses: { '201': ok('Created') } },
    },
    [`${apiPrefix}/patient-portal/appointments/{id}`]: {
      get: { tags: ['Phase 23 — Patient Portal'], security: portalSecured, summary: 'Get appointment details', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/patient-portal/appointments/{id}/reschedule`]: {
      post: { tags: ['Phase 23 — Patient Portal'], security: portalSecured, summary: 'Reschedule appointment', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/patient-portal/appointments/{id}/cancel`]: {
      post: { tags: ['Phase 23 — Patient Portal'], security: portalSecured, summary: 'Cancel appointment', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/patient-portal/queue`]: {
      get: { tags: ['Phase 23 — Patient Portal'], security: portalSecured, summary: 'View own token and queue status only', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/patient-portal/prescriptions`]: {
      get: { tags: ['Phase 23 — Patient Portal'], security: portalSecured, summary: 'List finalized (SIGNED/AMENDED) prescriptions', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/patient-portal/prescriptions/{id}/pdf`]: {
      get: { tags: ['Phase 23 — Patient Portal'], security: portalSecured, summary: 'Download finalized prescription PDF', responses: { '200': ok('PDF') } },
    },
    [`${apiPrefix}/patient-portal/lab-reports`]: {
      get: { tags: ['Phase 23 — Patient Portal'], security: portalSecured, summary: 'List lab orders and released current reports only', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/patient-portal/lab-reports/{id}/pdf`]: {
      get: { tags: ['Phase 23 — Patient Portal'], security: portalSecured, summary: 'Download released current lab report PDF with access audit', responses: { '200': ok('PDF') } },
    },
    [`${apiPrefix}/patient-portal/invoices`]: {
      get: { tags: ['Phase 23 — Patient Portal'], security: portalSecured, summary: 'List issued patient invoices', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/patient-portal/invoices/{id}/pdf`]: {
      get: { tags: ['Phase 23 — Patient Portal'], security: portalSecured, summary: 'Download invoice PDF', responses: { '200': ok('PDF') } },
    },
    [`${apiPrefix}/patient-portal/payments`]: {
      get: { tags: ['Phase 23 — Patient Portal'], security: portalSecured, summary: 'List patient payment history', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/patient-portal/payments/{id}/receipt`]: {
      get: { tags: ['Phase 23 — Patient Portal'], security: portalSecured, summary: 'Download payment receipt PDF', responses: { '200': ok('PDF') } },
    },
    [`${apiPrefix}/patient-portal/payments/order`]: {
      post: { tags: ['Phase 23 — Patient Portal'], security: portalSecured, summary: 'Create Razorpay order for owned invoice (backend-authoritative amount)', responses: { '201': ok('Created') } },
    },
    [`${apiPrefix}/patient-portal/payments/verify`]: {
      post: { tags: ['Phase 23 — Patient Portal'], security: portalSecured, summary: 'Verify Razorpay payment signature and settle invoice', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/patient-portal/refunds`]: {
      get: { tags: ['Phase 23 — Patient Portal'], security: portalSecured, summary: 'List patient refunds', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/patient-portal/follow-ups`]: {
      get: { tags: ['Phase 23 — Patient Portal'], security: portalSecured, summary: 'List recommended/upcoming follow-ups and eligibility', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/patient-portal/documents`]: {
      get: { tags: ['Phase 23 — Patient Portal'], security: portalSecured, summary: 'List patient documents', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/patient-portal/id-card/pdf`]: {
      get: { tags: ['Phase 23 — Patient Portal'], security: portalSecured, summary: 'Download Patient ID Card CR80 PDF (non-PHI QR)', responses: { '200': ok('PDF') } },
    },
    [`${apiPrefix}/patient-portal/consents`]: {
      get: { tags: ['Phase 23 — Patient Portal'], security: portalSecured, summary: 'List patient consents', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/patient-portal/notifications`]: {
      get: { tags: ['Phase 23 — Patient Portal'], security: portalSecured, summary: 'List patient portal notifications & unread count', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/patient-portal/notifications/{id}/read`]: {
      post: { tags: ['Phase 23 — Patient Portal'], security: portalSecured, summary: 'Mark portal notification as read', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/patient-portal/notifications/read-all`]: {
      post: { tags: ['Phase 23 — Patient Portal'], security: portalSecured, summary: 'Mark all portal notifications as read', responses: { '200': ok('OK') } },
    },
  };
}
