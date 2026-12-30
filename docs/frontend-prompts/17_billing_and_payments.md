# 17 — Billing, Invoices & Razorpay Prompt
Routes: `/billing/dashboard`, `/billing/invoices`, `/billing/invoices/:id`, `/billing/payments`, `/billing/refunds`, `/billing/reconciliation`, `/billing/reports`.
Base APIs: `/api/v1/billing/*`, `/api/v1/invoices/*`, `/api/v1/payments/*`, `/api/v1/refunds/*`.
Backend-authoritative amounts only (`POST /api/v1/billing/fee-preview`). A4 & 80mm thermal receipt PDF blob downloads. Separation-of-duties refund approval UI (requester cannot approve own refund).
