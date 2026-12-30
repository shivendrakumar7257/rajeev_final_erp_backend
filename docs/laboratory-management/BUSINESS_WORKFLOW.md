# Phase 22 — Laboratory Business Workflow

1. **Configuration**: Super Admin binds Laboratory ERP module via `PUT /api/v1/lab/configuration`.
2. **Staffing**: Existing ERP employees assigned operational roles (`LAB-EMP-0001`).
3. **Catalogue & Pricing**: Dynamic categories, tests, effective-dated org/branch prices, packages.
4. **Order Registration**: From Doctor Investigation Request (deduplicated via unique `investigationRequestId`), walk-in, or future Website booking.
5. **Billing**: Reuses Phase 20 `billingInvoicesService.createInvoice()` (no duplicate gateway).
6. **Report Lifecycle**: Upload PDF → `DRAFT`/`SUBMITTED` → `UNDER_REVIEW` → `APPROVED` (authorized signer only) → `RELEASED`.
7. **Post-Release**: Triggers Phase 21 outbox (no medical results in SMS/WhatsApp/email), doctor `InAppNotification`, Patient Timeline update, and Patient Portal visibility.
8. **Corrections**: Creates v(N+1); previous version preserved as `SUPERSEDED` and hidden from portal download.
