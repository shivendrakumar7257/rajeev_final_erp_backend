# WhatsApp Business Cloud API Configuration Guide (Phase 21)

## Provider Architecture
Default provider: `MetaWhatsAppCloudProvider` calling `https://graph.facebook.com/{WHATSAPP_API_VERSION}/{WHATSAPP_PHONE_NUMBER_ID}/messages` with approved template payloads only.

## Environment Variables
```env
WHATSAPP_ENABLED=false
WHATSAPP_PROVIDER=meta
WHATSAPP_PHONE_NUMBER_ID=<META_PHONE_NUMBER_ID>
WHATSAPP_BUSINESS_ACCOUNT_ID=<META_WABA_ID>
WHATSAPP_ACCESS_TOKEN=<PERMANENT_SYSTEM_USER_TOKEN>
WHATSAPP_APP_SECRET=<META_APP_SECRET>
WHATSAPP_WEBHOOK_VERIFY_TOKEN=<RANDOM_VERIFY_TOKEN>
WHATSAPP_API_VERSION=v21.0
```

## Webhook Setup
- **Verification Endpoint (`GET`)**: `/api/v1/communications/webhooks/whatsapp` (verifies `hub.verify_token`, echoes `hub.challenge`).
- **Delivery Callback Endpoint (`POST`)**: `/api/v1/communications/webhooks/whatsapp` (verifies `x-hub-signature-256` HMAC-SHA256 against exact raw body).
- **Delivery Semantics**: API acceptance sets status to `SUBMITTED`. Statuses transition to `SENT`, `DELIVERED`, `READ`, or `FAILED` **only** upon verified provider webhook callbacks.
