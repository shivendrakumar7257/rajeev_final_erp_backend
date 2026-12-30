# Phase 21 — WhatsApp, SMS, Email & Notification Implementation Report

## Summary
Centralized multi-channel communication module in `src/modules/communication-management/` reusing existing `emailService`, `InAppNotification`, and `ScheduledJobLock`.

## Key Deliverables
- **Typed Provider Abstractions**: `EmailProvider` (Nodemailer/SMTP reuse), `WhatsAppProvider` (official Meta WhatsApp Cloud API Graph endpoint, waiting for webhook callbacks before marking `DELIVERED`), `SmsProvider` (fail-closed unconfigured interface ready for SMS credentials).
- **Dynamic Templates**: Versioned templates (`CommunicationTemplate`, `CommunicationTemplateVersion`), safe `{{variable}}` allowlist rendering with HTML escaping, built-in English & Hindi Appointment Confirmation templates for Dr. Rajeev's Abhi Healthcare.
- **Transactional Outbox & Reliability**: `CommunicationMessage` with unique `idempotencyKey`, masked recipient projections, `CommunicationAttempt` logs, exponential backoff retries, dead-letter handling, manual retry endpoint, and version-bound `CommunicationReminder` scheduling.
- **Webhooks**: Meta WhatsApp verification (`GET /api/v1/communications/webhooks/whatsapp`) + HMAC-SHA256 delivery status callback (`POST /api/v1/communications/webhooks/whatsapp`).
- **Real-Time Socket.IO**: Authenticated handshake validating JWT + active non-revoked `AuthSession`, server-authorized rooms only (`org:{id}`, `user:{id}`), minimal non-PHI payloads.
- **In-App Notification Center**: Reuses existing `InAppNotification` table (`/api/v1/notifications`).
