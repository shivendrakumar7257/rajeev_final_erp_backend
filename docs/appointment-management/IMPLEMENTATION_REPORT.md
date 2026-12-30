# Phase 19 — Appointment, Booking, Token & Queue Implementation Report

## Summary
Centralized Appointment Management implemented in `src/modules/appointment-management/` owning all bookings across `WEBSITE`, `WALK_IN`, `RECEPTION`, `PHONE_CALL`, `WHATSAPP`, `PATIENT_PORTAL`, `DOCTOR_REFERRAL`, `FOLLOW_UP`, `ADMIN`, and `OTHER`.

## Key Deliverables
- **Slot Engine Reuse**: Uses Phase 16 `DoctorSlot`, `DoctorSlotHold`, PostgreSQL `FOR UPDATE` row locks, and live HRMS leave checks. Zero duplicate slot engines.
- **Authoritative Fee Resolution**: Resolves pricing server-side via Phase 16 `consultationFeesService.resolveApplicableFee`.
- **State Machine**: Explicit `ALLOWED_APPOINTMENT_TRANSITIONS` and `ALLOWED_QUEUE_TRANSITIONS` with immutable history tables (`AppointmentStatusHistory`, `AppointmentQueueHistory`).
- **Concurrency & Idempotency**: Atomic `APT-YYYY-XXXXXX` numbering, unique idempotency keys, free follow-up atomic SQL consumption (`free_consumed_count < total_free_allowed`), patient overlap protection, `FOR UPDATE SKIP LOCKED` queue calling.
- **Check-in & Tokens**: Single check-in per visit, atomic daily token counters (`AppointmentTokenCounter`), 58mm/80mm thermal & A4 PDF slips with QR codes (strictly non-clinical).
- **Rescheduling & Cancellation**: Replacement slot locked BEFORE releasing original slot; policy-based cancellation fee/refund preview (never auto-refunds); cancels obsolete scheduled reminders.
- **Real Doctor Integration**: `AppointmentManagementDoctorAdapter` replaces `doctorIntegrations.appointment` and synchronizes `DoctorQueueEntry` and `ClinicalEncounter`.
- **Waitlist & Leave Review**: `AppointmentWaitlist`, `AppointmentWaitlistOffer`, and HRMS leave-affected booking detection (`AppointmentAffectedBooking`).
- **Public Booking Prep**: `/api/v1/public/booking/*` gated by `PUBLIC_BOOKING_ENABLED` + trusted server-side website key.
