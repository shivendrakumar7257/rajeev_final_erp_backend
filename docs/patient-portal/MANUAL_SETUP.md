# Phase 23 — Patient Portal Manual Setup Guide

1. Ensure Phase 17 `PatientConfiguration` exists for the organization (OTP expiry, cooldown, max attempts).
2. Configure `PORTAL_JWT_ACCESS_SECRET` (distinct 96-hex key recommended for production).
3. Configure live OTP channel (`EMAIL_ENABLED`, `WHATSAPP_ENABLED`, or `SMS_ENABLED`) in staging/production; otherwise OTP challenges safely record `deliveryStatus: 'PROVIDER_UNAVAILABLE'` without fake delivery.
4. Configure frontend CORS origin (`https://drrajeevclinic.com,https://www.drrajeevclinic.com`) in `CORS_ORIGINS`.
5. Keep `COOKIE_SECURE=true` in production.
