# Razorpay Setup & Webhook Guide (Phase 20)

## Official SDK
Uses official `razorpay` Node.js SDK (`v2.9.9`) with:
- `orders.create(...)` for server-side authoritative order creation
- `validatePaymentVerification({ order_id, payment_id }, signature, keySecret)` for checkout callback verification
- `validateWebhookSignature(rawBody, signature, webhookSecret)` for exact raw-body webhook HMAC verification
- `payments.fetch(paymentId)` for authoritative captured status confirmation before settlement
- `payments.refund(paymentId, { amount, notes })` for approved refunds

## Environment Variables
```env
RAZORPAY_ENABLED=false
RAZORPAY_KEY_ID=rzp_test_xxxxxxxxxxxxx
RAZORPAY_KEY_SECRET=<SERVER_ONLY_SECRET>
RAZORPAY_WEBHOOK_SECRET=<SERVER_ONLY_WEBHOOK_SECRET>
```

## Webhook Endpoint
Configure in Razorpay Dashboard:
- **URL**: `https://<YOUR_DOMAIN>/api/v1/payments/webhooks/razorpay`
- **Events**: `payment.captured`, `order.paid`, `payment.failed`, `refund.processed`
- **Security**: Raw request bytes are preserved via `express.json({ verify })`. Invalid signatures return `400 INVALID_WEBHOOK_SIGNATURE`. Duplicate deliveries are safely deduplicated via `payment_gateway_events (provider, event_id)`.
