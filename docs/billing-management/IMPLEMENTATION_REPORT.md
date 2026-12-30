# Phase 20 — Billing, Invoice, Payment, Razorpay & Refund Implementation Report

## Summary
Centralized financial management in `src/modules/billing-management/` using `Prisma.Decimal` everywhere (zero JS floating-point arithmetic), INR currency, and strict separation of duties.

## Key Deliverables
- **Backend-Authoritative Fee Preview**: Reuses Phase 16 fees + configurable `BillingTaxRule` (no hardcoded tax assumptions) and saves immutable `BillingChargeSnapshot`.
- **Invoices & Discounts**: Atomic `INV-YYYY-XXXXXX` numbering, `DRAFT -> ISSUED -> PARTIALLY_PAID -> PAID | VOID`, discount requests with `requester !== approver` enforcement.
- **Payment Modes**: Physical `CASH` (atomically updates Phase 18 counter session drawer), manual `UPI`/`CARD`/`NET_BANKING`/`BANK_TRANSFER` (`MANUAL_VERIFIED`, never faked as gateway-verified), and official `RAZORPAY` Standard Checkout SDK v2.9.9 (`GATEWAY_VERIFIED`).
- **Razorpay Integration**: Order creation outside DB transactions, official `validatePaymentVerification` & `validateWebhookSignature` helpers, exact raw-body webhook handler at `POST /api/v1/payments/webhooks/razorpay` with durable `PaymentGatewayEvent` deduplication.
- **Late Payment After Slot Expiry**: Preserves verified payment; safely reacquires slot if capacity permits, otherwise routes booking to `REQUIRES_REVIEW` without double-booking.
- **Refunds**: Atomic `RFD-YYYY-XXXXXX`, remaining refundable balance check across committed refunds, `requester !== approver` enforced in both service code AND PostgreSQL CHECK constraint `refunds_separation_of_duties_check`, safe `REQUIRES_RECONCILIATION` on uncertain gateway errors.
- **PDFs & Real Doctor Adapter**: A4 Invoice PDF, A4 & 80mm Receipt PDFs with Indian amount-in-words, and `BillingManagementDoctorAdapter` wired into `doctorIntegrations.billing`.
