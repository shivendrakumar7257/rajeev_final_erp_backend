# Phase 17 — Pending External & Future Module Integrations

- **SMS & WhatsApp Business API Providers**: Typed `PatientMessagingProvider` interfaces are implemented and fail-closed (`PROVIDER_UNAVAILABLE`). Live delivery requires configuring vendor adapters.
- **Appointment & Receptionist Module (Phase 18+)**: Token generation, slot booking checkout, check-in, and appointment-derived dashboard statistics remain honestly marked `available: false`.
- **Website Hub (`drrajeevclinic.com`) & Razorpay**: `websiteBookingPatientContract` and `patient_booking_intents` staging table are contract-ready; payment processing and public booking flows belong to the Website Hub phase.
- **Patient Portal Authentication**: Patient identity (`patients`) is decoupled from login credentials (`portal_account_ref`). Portal auth is contract-ready and intentionally not implemented prematurely.
- **Lab, Pharmacy & Billing Modules**: Remain strictly fail-closed in `doctorIntegrations` and timeline `futureIntegrations`.
- **Malware Scanning Daemon**: Existing `malware-scanner.service.ts` interface is reused; production ClamAV/daemon wiring remains an operational requirement.
