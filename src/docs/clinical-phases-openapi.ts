export function buildClinicalPhasesOpenApiTags(): Array<{ name: string; description: string }> {
  return [
    { name: 'Phase 18 — Receptionist Management', description: 'Dynamic reception module binding, employee-linked receptionists, counters, operational sessions, cash drawer reconciliation, handovers, dashboard & reports' },
    { name: 'Phase 19 — Appointments, Tokens & Queue', description: 'Centralized multi-channel appointments, state machine, slot lock integration, rescheduling, cancellation policies, check-in, atomic tokens, queue management, waitlist & reports' },
    { name: 'Phase 20 — Billing, Invoices & Razorpay', description: 'Backend-authoritative fee resolution, versioned invoices, cash/manual/Razorpay payments, raw-body webhooks, partial payments, separation-of-duties refunds, credit notes, PDFs & reconciliation' },
    { name: 'Phase 21 — Communications & Notifications', description: 'Multi-channel transactional outbox (Email, Meta WhatsApp Cloud API, SMS), templates, retries, webhooks, authenticated Socket.IO real-time updates & in-app notification center' },
    { name: 'Public Website Booking (drrajeevclinic.com)', description: 'Trusted server-side context public booking endpoints prepared for Website Hub integration' },
  ];
}

export function buildClinicalPhasesOpenApiPaths(apiPrefix: string): Record<string, unknown> {
  const secured = [{ bearerAuth: [] }];
  const ok = (description: string) => ({ description });

  return {
    // Phase 18
    [`${apiPrefix}/reception/configuration`]: {
      get: { tags: ['Phase 18 — Receptionist Management'], security: secured, summary: 'Get reception configuration and capabilities', responses: { '200': ok('OK') } },
      put: { tags: ['Phase 18 — Receptionist Management'], security: secured, summary: 'Bind ERP module & configure reception settings', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/reception/permissions/grants`]: {
      post: { tags: ['Phase 18 — Receptionist Management'], security: secured, summary: 'Grant or explicitly deny reception capability', responses: { '201': ok('Created') } },
    },
    [`${apiPrefix}/reception/receptionists`]: {
      post: { tags: ['Phase 18 — Receptionist Management'], security: secured, summary: 'Create receptionist profile linked to existing employee', responses: { '201': ok('Created') } },
      get: { tags: ['Phase 18 — Receptionist Management'], security: secured, summary: 'List receptionist profiles', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/reception/receptionists/{id}`]: {
      get: { tags: ['Phase 18 — Receptionist Management'], security: secured, summary: 'Get receptionist profile by ID', responses: { '200': ok('OK') } },
      patch: { tags: ['Phase 18 — Receptionist Management'], security: secured, summary: 'Update receptionist profile', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/reception/counters`]: {
      post: { tags: ['Phase 18 — Receptionist Management'], security: secured, summary: 'Create reception counter', responses: { '201': ok('Created') } },
      get: { tags: ['Phase 18 — Receptionist Management'], security: secured, summary: 'List authorized reception counters', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/reception/counters/{id}`]: {
      patch: { tags: ['Phase 18 — Receptionist Management'], security: secured, summary: 'Update reception counter', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/reception/counters/{id}/assign`]: {
      post: { tags: ['Phase 18 — Receptionist Management'], security: secured, summary: 'Assign receptionist to counter', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/reception/dashboard`]: {
      get: { tags: ['Phase 18 — Receptionist Management'], security: secured, summary: 'Real-time database-derived reception dashboard', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/reception/patients`]: {
      get: { tags: ['Phase 18 — Receptionist Management'], security: secured, summary: 'Demographic-only patient search for reception', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/reception/doctors`]: {
      get: { tags: ['Phase 18 — Receptionist Management'], security: secured, summary: 'Active doctor directory for reception', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/reception/availability`]: {
      get: { tags: ['Phase 18 — Receptionist Management'], security: secured, summary: 'Available doctor slots', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/reception/appointments`]: {
      get: { tags: ['Phase 18 — Receptionist Management'], security: secured, summary: 'Reception appointment list', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/reception/queue`]: {
      get: { tags: ['Phase 18 — Receptionist Management'], security: secured, summary: 'Reception queue view', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/reception/sessions/open`]: {
      post: { tags: ['Phase 18 — Receptionist Management'], security: secured, summary: 'Open counter session with opening cash float', responses: { '201': ok('Created') } },
    },
    [`${apiPrefix}/reception/sessions/{id}/close`]: {
      post: { tags: ['Phase 18 — Receptionist Management'], security: secured, summary: 'Close counter session and detect cash discrepancy', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/reception/sessions/{id}/handover`]: {
      post: { tags: ['Phase 18 — Receptionist Management'], security: secured, summary: 'Create shift handover record', responses: { '201': ok('Created') } },
    },
    [`${apiPrefix}/reception/sessions/{id}/summary`]: {
      get: { tags: ['Phase 18 — Receptionist Management'], security: secured, summary: 'Get separated cash vs digital session summary', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/reception/discrepancies/{id}/review`]: {
      post: { tags: ['Phase 18 — Receptionist Management'], security: secured, summary: 'Supervisor review of cash discrepancy (no self-review)', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/reception/reports`]: {
      get: { tags: ['Phase 18 — Receptionist Management'], security: secured, summary: 'Reception operational reports (JSON/CSV/XLSX)', responses: { '200': ok('OK') } },
    },

    // Phase 19
    [`${apiPrefix}/appointments/configuration`]: {
      get: { tags: ['Phase 19 — Appointments, Tokens & Queue'], security: secured, summary: 'Get appointment configuration', responses: { '200': ok('OK') } },
      put: { tags: ['Phase 19 — Appointments, Tokens & Queue'], security: secured, summary: 'Configure appointment module & policies', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/appointments`]: {
      post: { tags: ['Phase 19 — Appointments, Tokens & Queue'], security: secured, summary: 'Create appointment across any booking source', responses: { '201': ok('Created') } },
      get: { tags: ['Phase 19 — Appointments, Tokens & Queue'], security: secured, summary: 'List appointments with filters & pagination', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/appointments/{id}`]: {
      get: { tags: ['Phase 19 — Appointments, Tokens & Queue'], security: secured, summary: 'Get appointment details & history', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/appointments/{id}/confirm`]: {
      post: { tags: ['Phase 19 — Appointments, Tokens & Queue'], security: secured, summary: 'Confirm appointment atomically', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/appointments/{id}/reschedule`]: {
      post: { tags: ['Phase 19 — Appointments, Tokens & Queue'], security: secured, summary: 'Reschedule appointment (secures new slot before releasing old)', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/appointments/{id}/cancel`]: {
      post: { tags: ['Phase 19 — Appointments, Tokens & Queue'], security: secured, summary: 'Cancel appointment using configured policy (no auto-refund)', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/appointments/{id}/check-in`]: {
      post: { tags: ['Phase 19 — Appointments, Tokens & Queue'], security: secured, summary: 'Check in patient, generate token & add to queue', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/appointments/{id}/no-show`]: {
      post: { tags: ['Phase 19 — Appointments, Tokens & Queue'], security: secured, summary: 'Mark appointment no-show', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/appointments/{id}/reassign-doctor`]: {
      post: { tags: ['Phase 19 — Appointments, Tokens & Queue'], security: secured, summary: 'Reassign appointment to another active doctor', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/appointments/calendar`]: {
      get: { tags: ['Phase 19 — Appointments, Tokens & Queue'], security: secured, summary: 'Appointment calendar view', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/appointments/availability`]: {
      get: { tags: ['Phase 19 — Appointments, Tokens & Queue'], security: secured, summary: 'Available slots from Phase 16 engine', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/appointments/affected-by-leave`]: {
      get: { tags: ['Phase 19 — Appointments, Tokens & Queue'], security: secured, summary: 'Bookings impacted by approved HRMS doctor leave', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/appointment-tokens`]: {
      post: { tags: ['Phase 19 — Appointments, Tokens & Queue'], security: secured, summary: 'Generate daily transaction-safe token (idempotent)', responses: { '201': ok('Created') } },
    },
    [`${apiPrefix}/appointment-tokens/{id}`]: {
      get: { tags: ['Phase 19 — Appointments, Tokens & Queue'], security: secured, summary: 'Get token details', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/appointment-tokens/{id}/pdf`]: {
      get: { tags: ['Phase 19 — Appointments, Tokens & Queue'], security: secured, summary: 'Download token slip PDF (58mm, 80mm, or A4)', responses: { '200': ok('PDF stream') } },
    },
    [`${apiPrefix}/queues`]: {
      get: { tags: ['Phase 19 — Appointments, Tokens & Queue'], security: secured, summary: 'List waiting queue or privacy-safe public display board', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/queues/call-next`]: {
      post: { tags: ['Phase 19 — Appointments, Tokens & Queue'], security: secured, summary: 'Atomically call next waiting token (SKIP LOCKED)', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/queues/{id}/start-consultation`]: {
      post: { tags: ['Phase 19 — Appointments, Tokens & Queue'], security: secured, summary: 'Doctor starts consultation (creates/resumes single encounter)', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/queues/{id}/complete`]: {
      post: { tags: ['Phase 19 — Appointments, Tokens & Queue'], security: secured, summary: 'Complete consultation & finalize appointment/queue', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/appointment-waitlist`]: {
      post: { tags: ['Phase 19 — Appointments, Tokens & Queue'], security: secured, summary: 'Add patient to waitlist', responses: { '201': ok('Created') } },
      get: { tags: ['Phase 19 — Appointments, Tokens & Queue'], security: secured, summary: 'List waitlist entries', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/appointment-reports`]: {
      get: { tags: ['Phase 19 — Appointments, Tokens & Queue'], security: secured, summary: 'Appointment, waiting time, utilization & waitlist reports', responses: { '200': ok('OK') } },
    },

    // Phase 20
    [`${apiPrefix}/billing/configuration`]: {
      get: { tags: ['Phase 20 — Billing, Invoices & Razorpay'], security: secured, summary: 'Get billing configuration', responses: { '200': ok('OK') } },
      put: { tags: ['Phase 20 — Billing, Invoices & Razorpay'], security: secured, summary: 'Configure billing prefixes, thresholds & rules', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/billing/fee-preview`]: {
      post: { tags: ['Phase 20 — Billing, Invoices & Razorpay'], security: secured, summary: 'Authoritative backend fee preview reusing Phase 16 fees', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/invoices`]: {
      post: { tags: ['Phase 20 — Billing, Invoices & Razorpay'], security: secured, summary: 'Create invoice', responses: { '201': ok('Created') } },
      get: { tags: ['Phase 20 — Billing, Invoices & Razorpay'], security: secured, summary: 'List invoices', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/invoices/{id}`]: {
      get: { tags: ['Phase 20 — Billing, Invoices & Razorpay'], security: secured, summary: 'Get invoice details', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/invoices/{id}/pdf`]: {
      get: { tags: ['Phase 20 — Billing, Invoices & Razorpay'], security: secured, summary: 'Download A4 Invoice PDF', responses: { '200': ok('PDF stream') } },
    },
    [`${apiPrefix}/invoices/{id}/issue`]: {
      post: { tags: ['Phase 20 — Billing, Invoices & Razorpay'], security: secured, summary: 'Issue DRAFT invoice', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/invoices/{id}/void`]: {
      post: { tags: ['Phase 20 — Billing, Invoices & Razorpay'], security: secured, summary: 'Void unpaid invoice', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/payments/cash`]: {
      post: { tags: ['Phase 20 — Billing, Invoices & Razorpay'], security: secured, summary: 'Collect cash payment & update counter session drawer', responses: { '201': ok('Created') } },
    },
    [`${apiPrefix}/payments/manual`]: {
      post: { tags: ['Phase 20 — Billing, Invoices & Razorpay'], security: secured, summary: 'Record manual UPI/Card/Bank payment (MANUAL_VERIFIED)', responses: { '201': ok('Created') } },
    },
    [`${apiPrefix}/payments/razorpay/order`]: {
      post: { tags: ['Phase 20 — Billing, Invoices & Razorpay'], security: secured, summary: 'Create Razorpay order (server-side amount)', responses: { '201': ok('Created') } },
    },
    [`${apiPrefix}/payments/razorpay/verify`]: {
      post: { tags: ['Phase 20 — Billing, Invoices & Razorpay'], security: secured, summary: 'Verify Razorpay checkout signature & settle captured payment', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/payments/webhooks/razorpay`]: {
      post: { tags: ['Phase 20 — Billing, Invoices & Razorpay'], summary: 'Raw-body HMAC-verified Razorpay webhook (idempotent)', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/payments/{id}/receipt`]: {
      get: { tags: ['Phase 20 — Billing, Invoices & Razorpay'], security: secured, summary: 'Download payment receipt PDF (A4 or 80mm thermal)', responses: { '200': ok('PDF stream') } },
    },
    [`${apiPrefix}/refunds`]: {
      post: { tags: ['Phase 20 — Billing, Invoices & Razorpay'], security: secured, summary: 'Request refund (checks remaining refundable balance)', responses: { '201': ok('Created') } },
      get: { tags: ['Phase 20 — Billing, Invoices & Razorpay'], security: secured, summary: 'List refunds', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/refunds/{id}/approve`]: {
      post: { tags: ['Phase 20 — Billing, Invoices & Razorpay'], security: secured, summary: 'Approve refund (separation of duties enforced)', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/refunds/{id}/reject`]: {
      post: { tags: ['Phase 20 — Billing, Invoices & Razorpay'], security: secured, summary: 'Reject refund request', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/refunds/{id}/process`]: {
      post: { tags: ['Phase 20 — Billing, Invoices & Razorpay'], security: secured, summary: 'Process approved refund safely via gateway or cash', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/billing/discounts`]: {
      post: { tags: ['Phase 20 — Billing, Invoices & Razorpay'], security: secured, summary: 'Request discount on invoice', responses: { '201': ok('Created') } },
    },
    [`${apiPrefix}/billing/discounts/{id}/approve`]: {
      post: { tags: ['Phase 20 — Billing, Invoices & Razorpay'], security: secured, summary: 'Approve discount (no self-approval)', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/billing/reconciliation`]: {
      get: { tags: ['Phase 20 — Billing, Invoices & Razorpay'], security: secured, summary: 'List reconciliation runs', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/billing/reconciliation/run`]: {
      post: { tags: ['Phase 20 — Billing, Invoices & Razorpay'], security: secured, summary: 'Run payment reconciliation check', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/billing/reports`]: {
      get: { tags: ['Phase 20 — Billing, Invoices & Razorpay'], security: secured, summary: 'Financial collection, outstanding, refund & net revenue report', responses: { '200': ok('OK') } },
    },

    // Phase 21
    [`${apiPrefix}/communications/configuration`]: {
      get: { tags: ['Phase 21 — Communications & Notifications'], security: secured, summary: 'Get communication configuration & provider statuses', responses: { '200': ok('OK') } },
      put: { tags: ['Phase 21 — Communications & Notifications'], security: secured, summary: 'Update communication channel settings', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/communications/templates`]: {
      post: { tags: ['Phase 21 — Communications & Notifications'], security: secured, summary: 'Create notification template', responses: { '201': ok('Created') } },
      get: { tags: ['Phase 21 — Communications & Notifications'], security: secured, summary: 'List notification templates', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/communications/templates/{id}/publish`]: {
      post: { tags: ['Phase 21 — Communications & Notifications'], security: secured, summary: 'Publish notification template', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/communications/templates/{id}/preview`]: {
      post: { tags: ['Phase 21 — Communications & Notifications'], security: secured, summary: 'Safely preview rendered template', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/communications/messages`]: {
      get: { tags: ['Phase 21 — Communications & Notifications'], security: secured, summary: 'List communication outbox messages (masked recipients)', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/communications/messages/{id}/retry`]: {
      post: { tags: ['Phase 21 — Communications & Notifications'], security: secured, summary: 'Manually retry failed/dead-lettered message', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/communications/webhooks/whatsapp`]: {
      get: { tags: ['Phase 21 — Communications & Notifications'], summary: 'Meta WhatsApp webhook verification handshake', responses: { '200': ok('Challenge echoed') } },
      post: { tags: ['Phase 21 — Communications & Notifications'], summary: 'Meta WhatsApp delivery status webhook (HMAC verified)', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/communications/reports`]: {
      get: { tags: ['Phase 21 — Communications & Notifications'], security: secured, summary: 'Channel, status & reminder delivery report', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/notifications`]: {
      get: { tags: ['Phase 21 — Communications & Notifications'], security: secured, summary: 'List current user in-app notifications', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/notifications/unread-count`]: {
      get: { tags: ['Phase 21 — Communications & Notifications'], security: secured, summary: 'Get unread notification count', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/notifications/{id}/read`]: {
      post: { tags: ['Phase 21 — Communications & Notifications'], security: secured, summary: 'Mark notification as read', responses: { '200': ok('OK') } },
    },
    [`${apiPrefix}/notifications/read-all`]: {
      post: { tags: ['Phase 21 — Communications & Notifications'], security: secured, summary: 'Mark all notifications as read', responses: { '200': ok('OK') } },
    },

    // Public Booking
    [`${apiPrefix}/public/booking/branches`]: { get: { tags: ['Public Website Booking (drrajeevclinic.com)'], summary: 'List published branches', responses: { '200': ok('OK') } } },
    [`${apiPrefix}/public/booking/doctors`]: { get: { tags: ['Public Website Booking (drrajeevclinic.com)'], summary: 'List website-visible doctors', responses: { '200': ok('OK') } } },
    [`${apiPrefix}/public/booking/consultation-types`]: { get: { tags: ['Public Website Booking (drrajeevclinic.com)'], summary: 'List active consultation types', responses: { '200': ok('OK') } } },
    [`${apiPrefix}/public/booking/availability`]: { get: { tags: ['Public Website Booking (drrajeevclinic.com)'], summary: 'Get available slots', responses: { '200': ok('OK') } } },
    [`${apiPrefix}/public/booking/fee-preview`]: { post: { tags: ['Public Website Booking (drrajeevclinic.com)'], summary: 'Preview consultation fee', responses: { '200': ok('OK') } } },
    [`${apiPrefix}/public/booking/intents`]: { post: { tags: ['Public Website Booking (drrajeevclinic.com)'], summary: 'Create idempotent booking intent', responses: { '201': ok('Created') } } },
    [`${apiPrefix}/public/booking/hold`]: { post: { tags: ['Public Website Booking (drrajeevclinic.com)'], summary: 'Hold slot temporarily', responses: { '200': ok('OK') } } },
    [`${apiPrefix}/public/booking/payment-order`]: { post: { tags: ['Public Website Booking (drrajeevclinic.com)'], summary: 'Create pending booking, invoice & Razorpay order', responses: { '201': ok('Created') } } },
    [`${apiPrefix}/public/booking/payment-verify`]: { post: { tags: ['Public Website Booking (drrajeevclinic.com)'], summary: 'Verify payment & confirm booking atomically', responses: { '200': ok('OK') } } },
    [`${apiPrefix}/public/booking/status`]: { get: { tags: ['Public Website Booking (drrajeevclinic.com)'], summary: 'Check booking status by opaque reference', responses: { '200': ok('OK') } } },
  };
}
