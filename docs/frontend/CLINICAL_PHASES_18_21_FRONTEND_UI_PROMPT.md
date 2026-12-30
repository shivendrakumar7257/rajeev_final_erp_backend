# Phases 18–21 — Complete Clinical Operations Frontend UI Build Prompt

Copy and paste the prompt block below into your frontend coding agent.

---

```text
You are a Senior Frontend Architect, Healthcare UI/UX Designer, Payment UX Engineer, and Senior React + TypeScript Engineer.

Build the production-oriented Frontend UI for **Phases 18, 19, 20, and 21** of **Dr. Rajeev's Abhi Healthcare ERP** (`rajeev_final_erp_backend`):
- Phase 18 — Receptionist Management (Profiles, Counters, Shift Sessions, Cash Drawer Closing, Handovers, Dashboard & Reports)
- Phase 19 — Appointment, Booking, Token & Waiting Queue Management (All Booking Channels, Reschedule, Cancel, Check-in, 58mm/80mm/A4 Tokens, Live Queue, Public Display Board, Waitlist, Leave Review & Reports)
- Phase 20 — Billing, Invoice, Payment, Razorpay & Refund Management (Fee Preview, Invoices, Cash/Manual/Razorpay Checkout, Receipts, Discounts, Separation-of-Duties Refunds, Reconciliation & Reports)
- Phase 21 — WhatsApp, SMS, Email & Real-Time Notification Management (Channel Config, Versioned Templates, Outbox Delivery Monitoring, Manual Retry, In-App Notification Center & Socket.IO Live Updates)
- Public Website Booking Flow Preparation (`drrajeevclinic.com` — optional gated public pages)

CRITICAL RULES:
1. Initialize the **global color theme**, **typography/fonts**, and **design tokens** at the **root folder** (`index.html`, `src/index.css` or `src/app/globals.css`, `tailwind.config.ts`, `src/theme/tokens.ts`).
2. Create a **centralized API Base URL and HTTP client** (`src/config/env.ts`, `src/lib/api-endpoints.ts`, `src/lib/api-client.ts`, `src/lib/socket-client.ts`) driven strictly by environment variables (`VITE_API_BASE_URL` / `VITE_SOCKET_URL`, defaulting to `http://localhost:5000/api/v1` and `http://localhost:5000`). **NEVER hardcode backend URLs inside components or feature services.**
3. **STRICTLY use ONLY the real implemented backend API endpoints listed in Section 3 below.** Do NOT invent endpoints, do NOT fabricate fake success/dashboard data, do NOT trust frontend-calculated payment totals, and do NOT bypass server-side authorization.
4. Keep **Razorpay key secrets**, **WhatsApp tokens**, and **website API keys** strictly server-side. Only use the public `keyId` returned by `POST /payments/razorpay/order`.
5. Keep reception screens **strictly non-clinical**: never display confidential doctor notes, diagnosis, or prescription details on reception, queue display, token slip, or invoice views.
6. Handle disabled external providers (`503 RAZORPAY_NOT_CONFIGURED`, `503 PUBLIC_BOOKING_DISABLED`, `WHATSAPP_PROVIDER_DISABLED_OR_UNCONFIGURED`, `SMS_PROVIDER_NOT_CONFIGURED`) gracefully with honest status badges — never fake "Delivered" or "Paid".

============================================================
1. ROOT-LEVEL COLOR THEME, FONTS & DESIGN TOKENS
============================================================

Initialize these exact tokens at the root folder (matching the existing Phase 16 Doctor UI prompt and backend PDF branding):

Fonts (load via Google Fonts in root `index.html` / `layout.tsx`):
- Primary UI font: `Plus Jakarta Sans` (weights 400, 500, 600, 700)
- Fallback stack: `Inter, system-ui, -apple-system, sans-serif`
- Monospace (for `REC-0001`, `APT-2026-000001`, `BK-...`, `DEL-DOC01-001`, `INV-2026-000001`, `RCP-2026-000001`, `RFD-2026-000001`, `UHID`, timestamps, and INR `₹` amounts with `tabular-nums`): `JetBrains Mono` (weights 400, 500, 600)

Color Palette (CSS custom properties in root stylesheet + Tailwind theme mapping):
- Brand Primary (Deep Clinical Navy): `--color-primary: #0F4C81` (hover `#0B3B64`, tint `#EBF3FA`)
- Brand Secondary (Medical Blue): `--color-secondary: #1E88E5` (hover `#166FBD`, tint `#E8F3FC`)
- Brand Accent (Homoeopathy Healing Teal): `--color-accent: #0D9488` (hover `#0F766E`, tint `#CCFBF1`)
- Surfaces:
  - `--color-bg: #F8FAFC`
  - `--color-surface: #FFFFFF`
  - `--color-surface-muted: #F1F5F9`
  - `--color-border: #CBD5E1`
  - `--color-border-subtle: #E2E8F0`
- Text:
  - `--color-text: #0F172A`
  - `--color-text-secondary: #475569`
  - `--color-text-muted: #64748B`
- Semantic Status Colors:
  - Success (`ACTIVE`, `CONFIRMED`, `PAID`, `VERIFIED`, `PROCESSED`, `DELIVERED`, `READ`, `COMPLETED`): `#059669` (bg `#ECFDF5`)
  - Warning (`PENDING_PAYMENT`, `PENDING_CONFIRMATION`, `PENDING_APPROVAL`, `PARTIALLY_PAID`, `DISCREPANCY_REVIEW`, `ON_HOLD`, `QUEUED`, `SUBMITTED`): `#D97706` (bg `#FFFBEB`)
  - Danger (`CANCELLED`, `FAILED`, `REJECTED`, `VOID`, `NO_SHOW`, `REQUIRES_REVIEW`, `DEAD_LETTER`, `EXPIRED`): `#DC2626` (bg `#FEF2F2`)
  - Info (`CHECKED_IN`, `WAITING`, `CALLED`, `RECALLED`, `IN_CONSULTATION`, `RESCHEDULED`, `SENT`): `#2563EB` (bg `#EFF6FF`)
  - Neutral (`DRAFT`, `INACTIVE`, `ARCHIVED`, `SKIPPED`, `SUPPRESSED`): `#64748B` (bg `#F1F5F9`)
- Sidebar Shell: `#0B2942` background, `#FFFFFF` active text, `#1E88E5` active indicator.

Design Rules:
- Border radius: cards `12px`, inputs/buttons `8px`, badges `9999px`.
- Always apply `font-variant-numeric: tabular-nums` on every monetary amount (INR `₹`), queue counter, wait duration, and KPI card.
- WCAG AA contrast minimum on all badges, buttons, and table cells.

Root `.env.example`:
```env
VITE_API_BASE_URL=http://localhost:5000/api/v1
VITE_SOCKET_URL=http://localhost:5000
VITE_APP_NAME="Dr. Rajeev's Abhi Healthcare ERP"
VITE_DEFAULT_TIMEZONE=Asia/Kolkata
```

============================================================
2. CENTRALIZED BASE URL, AUTH, CSRF, SOCKET.IO & ERROR HANDLING
============================================================

Create at root `src/`:
1. `src/config/env.ts`
   - Reads and validates `VITE_API_BASE_URL` (strip trailing slash; throw loudly if missing in production).
   - Reads `VITE_SOCKET_URL`, `VITE_APP_NAME`, `VITE_DEFAULT_TIMEZONE`.
2. `src/lib/api-endpoints.ts`
   - Single typed dictionary containing ONLY the real endpoints listed in Section 3 below. Zero raw URL strings anywhere else.
3. `src/lib/api-client.ts`
   - Uses `credentials: 'include'` for cookie-authenticated endpoints (`rajeev_erp_refresh`).
   - Attaches `Authorization: Bearer <accessToken>` from in-memory auth state (NEVER store refresh tokens in localStorage).
   - Reads cookie `rajeev_erp_csrf` and sends header `x-csrf-token` on `/auth/refresh` and `/auth/logout`.
   - Single-flight automatic token refresh on `401` via `POST /auth/refresh`, retrying the original request once.
   - Standard envelope handling:
     - Success: `{ success: true, message: string, data: T, requestId: string }`
     - Error: `{ success: false, message: string, code: string, errors?: Array<{ field: string; message: string }>, requestId: string }`
   - Supports `blob` responses for PDF downloads (tokens, invoices, receipts) and CSV/XLSX report exports.
   - Maps `422` `errors[]` onto form inputs; handles `403` permission denial cleanly; displays `requestId` on error banners.
   - Always attaches unique `idempotencyKey` (`crypto.randomUUID()`) on payment, refund, invoice, and booking submissions.
4. `src/lib/socket-client.ts`
   - Connects to `VITE_SOCKET_URL` at path `/socket.io` using `auth: { token: accessToken }`.
   - Disconnects cleanly on logout or session expiry.
   - Listens strictly to server-emitted events (`appointment.created`, `appointment.confirmed`, `appointment.rescheduled`, `appointment.cancelled`, `appointment.checked_in`, `queue.updated`, `token.generated`, `patient.called`, `consultation.started`, `consultation.completed`, `payment.verified`, `payment.failed`, `refund.updated`, `doctor.unavailable`, `notification.created`) and triggers authorized API refetches (never treat socket payloads as authoritative records).

============================================================
3. EXACT ALLOWED BACKEND API ENDPOINTS (USE ONLY THESE)
============================================================

--- Auth (Shared Existing) ---
POST   /auth/login
POST   /auth/refresh
POST   /auth/logout
POST   /auth/logout-all

--- Phase 18 — Receptionist Management ---
GET    /reception/configuration
PUT    /reception/configuration
POST   /reception/permissions/grants
DELETE /reception/permissions/grants/:grantId
POST   /reception/receptionists
GET    /reception/receptionists
GET    /reception/receptionists/:id
PATCH  /reception/receptionists/:id
POST   /reception/receptionists/:id/branches
POST   /reception/counters
GET    /reception/counters
PATCH  /reception/counters/:id
POST   /reception/counters/:id/assign
GET    /reception/dashboard
GET    /reception/patients
GET    /reception/doctors
GET    /reception/availability
GET    /reception/appointments
GET    /reception/queue
POST   /reception/sessions/open
POST   /reception/sessions/:id/close
POST   /reception/sessions/:id/handover
POST   /reception/handovers/:id/acknowledge
POST   /reception/discrepancies/:id/review
GET    /reception/sessions/:id/summary
GET    /reception/reports                    (query: reportType, fromDate, toDate, branchId, format=json|csv|xlsx)

--- Phase 19 — Appointment, Booking, Token & Queue Management ---
GET    /appointments/configuration
PUT    /appointments/configuration
POST   /appointments/permissions/grants
GET    /appointments/availability
GET    /appointments/calendar                (query: fromDate, toDate, branchId, doctorId)
GET    /appointments/affected-by-leave
POST   /appointments/cancellation-policies
POST   /appointments
GET    /appointments
GET    /appointments/:id
POST   /appointments/:id/confirm
POST   /appointments/:id/reschedule
POST   /appointments/:id/cancel
POST   /appointments/:id/check-in
POST   /appointments/:id/no-show
POST   /appointments/:id/reassign-doctor
POST   /appointment-tokens
GET    /appointment-tokens/:id
GET    /appointment-tokens/:id/pdf           (query: format=58mm|80mm|a4)
GET    /queues                               (query: branchId, doctorId, date, publicDisplay=true|false)
POST   /queues/call-next
POST   /queues/:id/recall
POST   /queues/:id/hold
POST   /queues/:id/skip
POST   /queues/:id/return
POST   /queues/:id/start-consultation
POST   /queues/:id/complete
POST   /appointment-waitlist
GET    /appointment-waitlist
POST   /appointment-waitlist/:id/offer
GET    /appointment-reports

--- Phase 20 — Billing, Invoice, Payment, Razorpay & Refund ---
GET    /billing/configuration
PUT    /billing/configuration
POST   /billing/permissions/grants
POST   /billing/fee-preview
POST   /billing/discounts
POST   /billing/discounts/:id/approve
GET    /billing/reconciliation
POST   /billing/reconciliation/run
GET    /billing/reports
POST   /invoices
GET    /invoices
GET    /invoices/:id
GET    /invoices/:id/pdf
POST   /invoices/:id/issue
POST   /invoices/:id/void
POST   /payments/cash
POST   /payments/manual
POST   /payments/razorpay/order
POST   /payments/razorpay/verify
GET    /payments
GET    /payments/:id
GET    /payments/:id/receipt                 (query: format=a4|80mm)
POST   /refunds
GET    /refunds
POST   /refunds/:id/approve
POST   /refunds/:id/reject
POST   /refunds/:id/process

(Note: POST /payments/webhooks/razorpay is server-to-server only — NEVER call from frontend.)

--- Phase 21 — Communication & Notification Management ---
GET    /communications/configuration
PUT    /communications/configuration
POST   /communications/templates
GET    /communications/templates
PATCH  /communications/templates/:id
POST   /communications/templates/:id/publish
POST   /communications/templates/:id/preview
GET    /communications/messages
GET    /communications/messages/:id
POST   /communications/messages/:id/retry
GET    /communications/reports
GET    /notifications
GET    /notifications/unread-count
POST   /notifications/:id/read
POST   /notifications/read-all

(Note: GET/POST /communications/webhooks/whatsapp are Meta server-to-server only — NEVER call from frontend.)

--- Public Website Booking (drrajeevclinic.com — only active when PUBLIC_BOOKING_ENABLED=true) ---
GET    /public/booking/branches
GET    /public/booking/doctors
GET    /public/booking/consultation-types
GET    /public/booking/availability
POST   /public/booking/fee-preview
POST   /public/booking/intents
POST   /public/booking/hold
POST   /public/booking/payment-order
POST   /public/booking/payment-verify
GET    /public/booking/status                (query: bookingReference)

============================================================
4. REQUIRED PAGES & KEY UX FLOWS
============================================================

1. **Receptionist Dashboard & Workspace** (`/reception/dashboard`)
   - Live KPI cards from `GET /reception/dashboard` (appointments by source/status, patients, doctors, available slots, leave-affected count, pending reminders).
   - Conditionally render Financial Cards (`todayCashCollection`, `todayDigitalCollection`, `todayRefunds`, counter-wise breakdown) ONLY if backend returns `financials`.
   - Quick actions: Book Appointment, Walk-in Check-in, Open/Close Counter Session.
2. **Receptionist Profiles & Dynamic Counters** (`/reception/staff`, `/reception/counters`)
   - Link existing employees (never separate login form), assign branches & counters explicitly, toggle `canCollectCash`, `canCollectOnline`, `canPrintReceipts`, `canPerformHandover`.
3. **Counter Session, Cash Drawer Closing & Handover** (`/reception/sessions/:id`)
   - Separate physical drawer cash (`openingCash`, `cashCollected`, `cashRefunded`, `expectedClosingCash`, `actualClosingCash`, `cashDiscrepancy`) visually from digital totals (`UPI`, `Card`, `Razorpay`, `Bank Transfer`).
   - Require `discrepancyReason` when variance exceeds threshold; surface `DISCREPANCY_REVIEW` badge for supervisor review (`POST /reception/discrepancies/:id/review`, disabling self-review).
   - Handover checklist with `PENDING_PATIENT`, `PENDING_APPOINTMENT`, `PENDING_VERIFICATION`, `PENDING_PAYMENT`, `CASH_NOTE` items.
4. **Central Appointment Booking & Calendar** (`/appointments`, `/appointments/calendar`, `/appointments/new`)
   - Step-by-step booking wizard: Patient search (`GET /reception/patients`) → Branch & Doctor → Consultation Type & Mode → Live Slots (`GET /appointments/availability`) → Backend Fee Preview (`POST /billing/fee-preview`) → Confirm (`POST /appointments`).
   - Appointment detail drawer: Confirm, Reschedule (select replacement slot first), Cancel (shows policy fee & refund eligibility preview with clear note: "Cancellation does NOT auto-refund"), Mark No-Show, Reassign Doctor, Check-in.
   - Leave-affected bookings review queue (`GET /appointments/affected-by-leave`).
5. **Check-in, Token Printing & Live Queue Board** (`/queue`, `/queue/display`)
   - Reception check-in modal generates token + queue entry (`POST /appointments/:id/check-in`), offers one-click PDF print buttons (`58mm`, `80mm`, `A4` via `GET /appointment-tokens/:id/pdf?format=...`).
   - Queue controller: `Call Next`, `Recall`, `Hold`, `Skip`, `Return`, `Start Consultation`, `Complete`.
   - Full-screen TV Waiting Display (`/queue/display`) using `GET /queues?publicDisplay=true&branchId=...` — strictly displays Token Number, Status, Cabin/Counter, and Doctor Name ONLY (zero patient names/phones/medical data!).
6. **Billing, Invoices, Razorpay Checkout & Refunds** (`/billing/invoices`, `/billing/payments`, `/billing/refunds`, `/billing/reports`)
   - Invoice detail showing Subtotal, Discount, Tax, Grand Total, Paid, Outstanding Balance in INR `₹` (`tabular-nums`), plus A4 PDF download.
   - Payment modal supporting:
     - `CASH` (`POST /payments/cash`, linked to active counter session)
     - `UPI` / `CARD` / `NET_BANKING` / `BANK_TRANSFER` (`POST /payments/manual` — labeled `MANUAL_VERIFIED`, never "Gateway Verified")
     - `RAZORPAY` (`POST /payments/razorpay/order` → open official Razorpay Checkout JS with returned public `keyId` → `POST /payments/razorpay/verify`). Gracefully show "Razorpay Disabled/Not Configured" on `503 RAZORPAY_NOT_CONFIGURED`.
   - Receipt download (`a4` or `80mm` thermal via `GET /payments/:id/receipt?format=...`).
   - Refund workflow enforcing **Separation of Duties**: requester sees disabled Approve button with explanation ("Requires approval by a different authorized finance user"); separate approver gets Approve / Reject / Process buttons.
   - Reconciliation runner (`POST /billing/reconciliation/run`) and financial summary charts (strictly distinguishing Billed, Collected, Outstanding, Refunded, Net Collections).
7. **Communication Center & Notification Bell** (`/communications`, topbar bell)
   - Provider health cards (`EMAIL`, `WHATSAPP`, `SMS`, `REALTIME`) directly from `GET /communications/configuration`.
   - Template editor with English/Hindi tabs, `{{variable}}` allowlist chips, live safe preview (`POST /communications/templates/:id/preview`), and Publish button.
   - Outbox delivery log showing masked recipients, status badges (`QUEUED`, `SUBMITTED`, `SENT`, `DELIVERED`, `READ`, `FAILED`, `DEAD_LETTER`), attempt counts, last error, and manual Retry button.
   - Topbar notification bell driven by `GET /notifications/unread-count`, `GET /notifications`, `POST /notifications/:id/read`, `POST /notifications/read-all`, updated live via Socket.IO.
8. **Optional Public Booking Page** (`/book`)
   - Calls `/public/booking/*` strictly. If backend returns `503 PUBLIC_BOOKING_DISABLED`, display an honest "Online Booking Temporarily Unavailable" screen.

============================================================
5. CODE QUALITY & VERIFICATION CHECKLIST
============================================================
- Strict TypeScript (`noImplicitAny`), React Hook Form + Zod matching backend schemas, TanStack Query for caching/invalidation.
- Zero hardcoded API URLs outside `src/config/env.ts` & `src/lib/api-endpoints.ts`.
- Zero invented API endpoints or fake dashboard numbers.
- Responsive desktop + tablet layout suitable for front-desk reception monitors and doctor tablets.
- Run `npm run typecheck`, `npm run lint`, and `npm run build` cleanly before completing.
```
