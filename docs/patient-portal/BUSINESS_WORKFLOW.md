# Phase 23 — Patient Portal Business Workflow

1. Patient authenticates via OTP (`drrajeevclinic.com/patient/login`).
2. Dashboard displays upcoming/today appointments, next follow-up, finalized prescriptions, released lab reports, pending invoices, unread notifications, and authorized family profiles.
3. Booking / Rescheduling / Cancelling reuses Phase 19 `AppointmentsService` (including `cancelAppointmentForPatient` and `rescheduleAppointmentForPatient`).
4. Online payment order creation verifies patient invoice ownership and computes amount server-side via Phase 20 `BillingPaymentsService`.
5. Lab report downloads strictly require `status = 'RELEASED'` AND `isCurrent = true`; draft, rejected, superseded, and withdrawn reports return `404`.
6. Sensitive profile changes (mobile, email, name, DOB, gender, identity) create `PatientPortalProfileChangeRequest` rows for authorized verification/review rather than mutating clinical records directly.
