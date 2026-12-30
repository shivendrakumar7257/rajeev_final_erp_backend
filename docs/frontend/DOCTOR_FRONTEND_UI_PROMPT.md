# Doctor Management Module — Frontend UI Build Prompt

Copy and paste the prompt block below into your frontend coding agent.

---

```text
You are a Senior Frontend Architect, Healthcare UI/UX Designer, and Senior React + TypeScript Engineer.

Build the production-oriented Frontend UI for the **Doctor Management Module** of **Dr. Rajeev's Abhi Healthcare ERP** (`rajeev_final_erp_backend`).

CRITICAL RULES:
1. Initialize the **global color theme**, **typography/fonts**, and **design tokens** at the **root folder** (`src/index.css` or `src/app/globals.css`, `tailwind.config.ts`, `src/theme/tokens.ts`).
2. Create a **centralized API Base URL and HTTP client** (`src/config/env.ts`, `src/lib/api-client.ts`, `src/lib/api-endpoints.ts`) driven strictly by environment variables (`VITE_API_BASE_URL` / `NEXT_PUBLIC_API_BASE_URL`, defaulting to `http://localhost:5000/api/v1`). Never hardcode backend URLs inside components or feature services.
3. **STRICTLY use ONLY the real implemented backend API endpoints listed below.** Do NOT invent endpoints, do NOT use mock/fake success data, and do NOT bypass server-side permissions.
4. For endpoints/features that depend on future ERP modules (Patient, Appointment, Lab, Pharmacy, Billing), inspect `GET /doctors/integrations/status` and handle `503` (`PATIENT_MODULE_UNAVAILABLE`, `APPOINTMENT_MODULE_UNAVAILABLE`, `LAB_MODULE_UNAVAILABLE`, `PHARMACY_MODULE_UNAVAILABLE`, `BILLING_MODULE_UNAVAILABLE`) or `status: "INTEGRATION_UNAVAILABLE"` gracefully with honest "Integration Pending" empty states — never fake data.

============================================================
1. ROOT-LEVEL COLOR THEME, FONTS & DESIGN TOKENS
============================================================

Initialize these exact tokens at the root folder (matching the backend's existing PDF/ID-card branding):

Fonts (load via Google Fonts or local package in root `index.html` / `layout.tsx`):
- Primary UI font: `Plus Jakarta Sans` (weights 400, 500, 600, 700) — clean, warm, trustworthy healthcare ERP readability
- Fallback stack: `Inter, system-ui, -apple-system, sans-serif`
- Monospace (for `DOC-0001`, `ENC-2027-000001`, `RX-2027-000001`, `UHID`, timestamps, INR amounts with `tabular-nums`): `JetBrains Mono` (weights 400, 500, 600)

Color Palette (CSS custom properties in root stylesheet + Tailwind theme mapping):
- Brand Primary (Deep Clinical Navy): `--color-primary: #0F4C81` (hover `#0B3B64`, light tint `#EBF3FA`)
- Brand Secondary (Medical Blue): `--color-secondary: #1E88E5` (hover `#166FBD`, tint `#E8F3FC`)
- Brand Accent (Homoeopathy Healing Teal): `--color-accent: #0D9488` (hover `#0F766E`, tint `#CCFBF1`)
- Surfaces:
  - `--color-bg: #F8FAFC` (app canvas)
  - `--color-surface: #FFFFFF` (cards, modals, drawers)
  - `--color-surface-muted: #F1F5F9` (table headers, subtle bands)
  - `--color-border: #CBD5E1` (inputs, crisp borders)
  - `--color-border-subtle: #E2E8F0` (row dividers)
- Text:
  - `--color-text: #0F172A` (primary headings & body)
  - `--color-text-secondary: #475569` (labels, metadata)
  - `--color-text-muted: #64748B` (hints, placeholders)
- Semantic Status Colors:
  - Success / ACTIVE / VERIFIED / SIGNED / AVAILABLE: `#059669` (bg `#ECFDF5`)
  - Warning / PENDING_VERIFICATION / HELD / DRAFT / EXPIRING: `#D97706` (bg `#FFFBEB`)
  - Danger / SUSPENDED / REJECTED / EXPIRED / CANCELLED / URGENT: `#DC2626` (bg `#FEF2F2`)
  - Info / IN_CONSULTATION / AMENDED / CALLED: `#2563EB` (bg `#EFF6FF`)
  - Neutral / INACTIVE / ARCHIVED / UNAVAILABLE / SKIPPED: `#64748B` (bg `#F1F5F9`)
- Dark Sidebar (optional high-contrast shell): `#0B2942` with `#FFFFFF` active text and `#1E88E5` indicator.

Design Rules:
- Border radius: cards `12px`, inputs/buttons `8px`, badges `9999px`.
- Numeric alignment: use `font-variant-numeric: tabular-nums` on all fees (INR `₹`), slot counts, vitals, and KPI numbers.
- High contrast WCAG AA minimum on all clinical status badges and form labels.
- Include root `.env.example` containing:
  VITE_API_BASE_URL=http://localhost:5000/api/v1
  VITE_APP_NAME="Dr. Rajeev's Abhi Healthcare ERP"
  VITE_DEFAULT_TIMEZONE=Asia/Kolkata

============================================================
2. CENTRALIZED BASE URL, AUTH, CSRF & ERROR HANDLING
============================================================

Create at the root `src/` level:
1. `src/config/env.ts`
   - Reads and validates `VITE_API_BASE_URL` (strip trailing slash; fail loudly if missing in production).
   - Exports `API_BASE_URL`, `APP_NAME`, `DEFAULT_TIMEZONE`.
2. `src/lib/api-endpoints.ts`
   - Single typed dictionary of ALL endpoints below (no raw URL strings anywhere else in the app).
3. `src/lib/api-client.ts`
   - Uses `credentials: 'include'` on all auth requests so the `HttpOnly` refresh cookie (`rajeev_erp_refresh`) is sent.
   - Attaches `Authorization: Bearer <accessToken>` from in-memory auth store (NEVER persist refresh token in localStorage).
   - On state-changing cookie-auth requests (`/auth/refresh`, `/auth/logout`), reads cookie `rajeev_erp_csrf` and attaches header `x-csrf-token`.
   - Automatic single-flight token refresh on `401` (`MISSING_ACCESS_TOKEN` / `INVALID_ACCESS_TOKEN` / `SESSION_INVALID`) via `POST /auth/refresh`, retrying the original request once; redirects to `/login` if refresh fails.
   - Parses backend response envelopes cleanly:
     - Success: `{ success: true, message: string, data: T, requestId: string }`
     - Error: `{ success: false, message: string, code: string, errors?: Array<{ field: string; message: string }>, requestId: string }`
   - Supports `blob` responses for private document downloads, clinical attachment downloads, prescription PDFs, and CSV/XLSX report exports (reading filename from `Content-Disposition`).
   - Maps `422` `errors[]` directly onto form fields and displays `requestId` in technical error toasts/banners.
   - Sends `expectedVersion` on optimistic-locked updates (`PATCH /doctors/:doctorId`, `PATCH /clinical-encounters/:id`, finalize/amend endpoints) and prompts refresh on `409 OPTIMISTIC_LOCK_CONFLICT`.

============================================================
3. AUTHORIZED API ENDPOINT ALLOWLIST (USE ONLY THESE)
============================================================

All authenticated paths are relative to `API_BASE_URL` (default `http://localhost:5000/api/v1`).

A. Existing Core Auth / Context Endpoints (needed for login, setup & linking)
- POST   /auth/login
- POST   /auth/first-login/change-password
- POST   /auth/refresh
- POST   /auth/logout
- POST   /auth/logout-all
- GET    /auth/me (profile)
- GET    /branches
- GET    /modules
- GET    /employees
- GET    /hrms/me/* (reuse existing self-service HR endpoints from doctor dashboard links)

B. Doctor Configuration & Access Control
- GET    /doctors/configuration
- PUT    /doctors/configuration
- GET    /doctors/my-access
- GET    /doctors/integrations/status
- GET    /doctors/access/:userId
- PUT    /doctors/access/:userId
- DELETE /doctors/access/:userId?branchId=:branchId

C. Doctor Profiles & Qualifications
- GET    /doctors/me
- POST   /doctors
- GET    /doctors?page&limit&search&status&verificationStatus&branchId&specialisationId&includeArchived&sortBy&sortOrder
- GET    /doctors/:doctorId
- PATCH  /doctors/:doctorId                    (requires expectedVersion)
- POST   /doctors/:doctorId/verify             ({ status: 'VERIFIED'|'REJECTED', notes?, verifyRegistration? })
- POST   /doctors/:doctorId/activate
- POST   /doctors/:doctorId/suspend
- POST   /doctors/:doctorId/deactivate
- POST   /doctors/:doctorId/archive
- POST   /doctors/:doctorId/restore
- GET    /doctors/:doctorId/history
- POST   /doctors/:doctorId/qualifications
- GET    /doctors/:doctorId/qualifications
- POST   /doctors/:doctorId/qualifications/:qualificationId/verify
- DELETE /doctors/:doctorId/qualifications/:qualificationId

D. Specialisations
- POST   /doctor-specialisations
- GET    /doctor-specialisations?page&limit&search&includeArchived&websiteVisibility
- PATCH  /doctor-specialisations/:id
- POST   /doctor-specialisations/:id/archive
- POST   /doctor-specialisations/:id/restore
- PUT    /doctors/:doctorId/specialisations

E. Professional Documents, Signatures & Stamps (multipart/form-data field `file`)
- POST   /doctors/:doctorId/documents          (supports replaceDocumentGroupId)
- GET    /doctors/:doctorId/documents?includeHistory=true|false
- GET    /doctor-documents/expiring?daysAhead=30&page=1&limit=20
- GET    /doctor-documents/expired?page=1&limit=20
- POST   /doctor-documents/:documentId/verify  ({ status: 'VERIFIED'|'REJECTED', rejectionReason? })
- GET    /doctor-documents/:documentId/download  (binary blob)

F. Branch Assignments
- POST   /doctors/:doctorId/branches
- GET    /doctors/:doctorId/branches
- PATCH  /doctors/:doctorId/branches/:assignmentId
- DELETE /doctors/:doctorId/branches/:assignmentId

G. Consultation Types & Fees
- POST   /consultation-types
- GET    /consultation-types?page&limit&search&includeArchived
- PATCH  /consultation-types/:id
- POST   /consultation-types/:id/archive
- POST   /consultation-types/:id/restore
- POST   /consultation-fees
- GET    /consultation-fees?doctorId&branchId&consultationTypeId&includeHistory
- GET    /consultation-fees/resolve?doctorId&branchId&consultationTypeId&consultationMode&asOfDate&patientId
- POST   /consultation-fees/:feeId/versions
- GET    /doctors/:doctorId/fees

H. Schedules, Availability & HRMS Constraints
- POST   /doctor-schedules
- GET    /doctor-schedules?doctorId&branchId&status&dayOfWeek
- GET    /doctors/:doctorId/schedules
- POST   /doctor-schedules/:scheduleId/publish
- POST   /doctor-schedules/:scheduleId/exceptions
- POST   /doctor-schedules/:scheduleId/archive
- POST   /doctor-availability/blocks
- GET    /doctor-availability/blocks?doctorId&fromDate&toDate
- POST   /doctor-availability/blocks/:blockId/unblock
- GET    /doctor-availability/hrms-constraints?doctorId&branchId&fromDate&toDate
- POST   /doctor-availability/sync-leaves      ({ fromDate, toDate })

I. Slot Engine
- POST   /doctor-slots/generate                ({ doctorId, branchId?, fromDate, toDate, consultationTypeId? })
- GET    /doctor-slots?doctorId&branchId&consultationTypeId&date&fromDate&toDate&status&onlyAvailable
- POST   /doctor-slots/hold                    ({ slotId, holdMinutes?, holderRef? })
- POST   /doctor-slots/release                 ({ holdToken })
- POST   /doctor-slots/:slotId/block
- POST   /doctor-slots/:slotId/unblock
- GET    /doctor-slots/:slotId/history

J. Doctor Dashboard & Queue
- GET    /doctor-dashboard?date&branchId&doctorId
- GET    /doctor-queue?doctorId&branchId&queueDate&status
- POST   /doctor-queue/enqueue
- POST   /doctor-queue/:entryId/call
- POST   /doctor-queue/:entryId/hold
- POST   /doctor-queue/:entryId/skip
- POST   /doctor-queue/:entryId/start
- POST   /doctor-queue/:entryId/complete
- POST   /doctor-queue/:entryId/return-waiting
- POST   /doctor-queue/:entryId/refer

K. Patient History (Care-Relationship Gated)
- GET    /patient-history/:patientId/timeline?page=1&limit=20

L. Clinical Encounters, Homoeopathy Case Taking, Vitals, Diagnosis & Attachments
- POST   /clinical-encounters
- GET    /clinical-encounters?page&limit&branchId&patientId&status
- GET    /clinical-encounters/:id
- PATCH  /clinical-encounters/:id              (auto-save draft; requires expectedVersion)
- POST   /clinical-encounters/:id/finalize     ({ expectedVersion })
- POST   /clinical-encounters/:id/amendments   ({ expectedVersion, amendmentReason, ... })
- PUT    /clinical-encounters/:id/case-taking
- GET    /clinical-encounters/:id/case-taking
- POST   /clinical-encounters/:id/vitals       (supports correctVitalId + correctionReason)
- POST   /clinical-encounters/:id/diagnoses
- POST   /clinical-encounters/:id/attachments  (multipart/form-data field `file`)
- GET    /clinical-encounters/:id/attachments/:attachmentId/download  (binary blob)

M. Prescriptions & A4 PDF
- POST   /prescriptions
- GET    /prescriptions?page&limit&patientId&encounterId&status
- POST   /prescriptions/:id/finalize           ({ expectedVersion, confirmDoctorReviewed: true })
- POST   /prescriptions/:id/amendments         ({ expectedVersion, amendmentReason, ... })
- POST   /prescriptions/:id/cancel             ({ reason })
- GET    /prescriptions/:id/pdf                (binary application/pdf blob)

N. Investigation Requests
- POST   /investigation-requests
- GET    /investigation-requests?page&limit&patientId&status
- POST   /investigation-requests/:id/cancel
- POST   /investigation-requests/:id/items/:itemId/review

O. Follow-ups
- POST   /doctor-follow-ups
- GET    /doctor-follow-ups?page&limit&bucket=due|upcoming|missed|completed|all&patientId
- PATCH  /doctor-follow-ups/:id

P. Clinical Templates
- POST   /doctor-templates
- GET    /doctor-templates?templateType&includeArchived
- POST   /doctor-templates/:id/versions
- POST   /doctor-templates/:id/archive
- POST   /doctor-templates/:id/restore

Q. Reports & Exports (CSV/XLSX)
- GET    /doctor-reports/catalog
- GET    /doctor-reports/:reportCode?fromDate&toDate&branchId&doctorId&format=json|csv|xlsx

R. Public Website Hub Profile (Admin + Unauthenticated Public Views)
- PUT    /doctors/:doctorId/public-profile
- POST   /doctors/:doctorId/public-profile/publish
- POST   /doctors/:doctorId/public-profile/unpublish
- GET    /public/doctors?page&limit&featuredOnly&specialisationSlug    (NO auth)
- GET    /public/doctors/:slug                                         (NO auth)
- GET    /public/doctors/:slug/availability?date=YYYY-MM-DD&branchCode (NO auth)

============================================================
4. SCREENS & UI WORKFLOWS TO BUILD
============================================================

Gate navigation, action buttons, and routes dynamically using `GET /doctors/my-access` capabilities (never hardcode roles).
Handle `409 DOCTOR_MODULE_NOT_CONFIGURED` by guiding Super Admin to the Setup screen.

1. Auth & Shell: Login (with first-login password-change flow), responsive sidebar + topbar with branch selector, user profile, logout, and unread notifications indicator.
2. Doctor Module Configuration & RBAC Matrix (`/doctors/settings`): Bind ERP module, timezone (`Asia/Kolkata`), hold minutes, travel buffer, live Integration Status cards (`GET /doctors/integrations/status`), and User Capability Grant matrix editor.
3. Doctor Directory & Onboarding (`/doctors`, `/doctors/new`, `/doctors/:doctorId`): Search/filter/paginate doctors, link existing employee, tabbed doctor detail view (Overview & Lifecycle, Profile History, Qualifications, Specialisations, Documents/Signature/Stamp with encrypted blob viewer & verify/reject, Branch Assignments, Fees & History, Schedules, Public Website Profile Preview & Publish).
4. Master Setup (`/doctors/specialisations`, `/doctors/consultation-types`, `/doctors/consultation-fees`, `/doctors/templates`): Tree view for specialisations, CRUD + archive/restore, effective-dated fee versioning + live fee preview calculator (`GET /consultation-fees/resolve`).
5. Scheduling, Availability & Slots (`/doctors/schedules`, `/doctors/availability`, `/doctors/slots`): Weekly & split-session schedule builder with breaks & exceptions, publish button, HRMS Leave/Holiday constraints panel + Sync Leaves button, slot generator & interactive slot grid (Hold / Release / Block / Unblock / History drawer).
6. Expiring Documents Compliance Center (`/doctors/documents/expiring`): Tabs for Expiring & Expired documents with quick verify/download.
7. Doctor Self Dashboard & Profile (`/doctor/dashboard`, `/doctor/me`): Today's queue counters, clinical KPIs, today's schedule, upcoming leave, notifications, links to existing `/hrms/me/*`, conditional revenue card only if `DOCTOR_REVENUE_VIEW` present (honest `INTEGRATION_UNAVAILABLE` notice when billing is absent).
8. Doctor Queue (`/doctor/queue`): Real-time action buttons (Call, Start, Hold, Skip, Return to Waiting, Complete, Refer to Doctor) with live waiting duration timers.
9. Clinical Encounter Workbench (`/doctor/encounters`, `/doctor/encounters/:id`): Two-pane ergonomic workspace with encounter draft auto-save (optimistic lock `expectedVersion`), structured optional Homoeopathy Case-Taking accordion (Chief Complaints repeatable rows, Present Illness, Past Medical, Family, Personal, Physical Generals, Mental/Emotional, Modalities, Reproductive, Homoeopathy Notes), Vitals panel (live BMI preview + immutable correction history), Diagnoses, Encrypted Clinical Attachments, Finalize / Amend with mandatory reason dialog, and Patient History Timeline drawer.
10. Prescriptions (`/doctor/prescriptions`): Builder with repeatable medicine rows (potency, formulation, dosage, unit, frequency, duration, timing, food & special instructions), mandatory "Doctor Reviewed" checkbox before signing, Amend/Cancel modals, and embedded A4 PDF preview/download modal (`GET /prescriptions/:id/pdf`).
11. Investigation Requests (`/doctor/investigations`): Order internal/external tests, cancel with reason, record doctor review notes & acknowledge items.
12. Follow-ups (`/doctor/follow-ups`): Buckets (Due, Upcoming, Missed, Completed), progress notes, improvement tracking, medicine response.
13. Reports & Analytics (`/doctors/reports`): Driven dynamically by `GET /doctor-reports/catalog`, date/branch/doctor filters, table preview, formula-safe CSV/XLSX download buttons, and honest `INTEGRATION_UNAVAILABLE` banner for pending Billing/Appointment reports.
14. Public Website Preview (`/public/doctors`, `/public/doctors/:slug`): Clean patient-facing directory and doctor profile page with public available slot picker using ONLY the unauthenticated `/public/doctors*` endpoints.

============================================================
5. QUALITY & IMPLEMENTATION REQUIREMENTS
============================================================

- Use strict TypeScript (no `any`), React Query / TanStack Query for server state & cache invalidation, React Hook Form + Zod for validation, Lucide icons, and accessible modals/drawers/toasts.
- Show skeleton loaders, empty states, optimistic concurrency refresh banners (`409`), inline `422` field errors, and explicit confirmation modals for destructive/clinical signing actions.
- Do not embed any secrets, passwords, or real patient data.
- Provide `npm run typecheck` and `npm run build` verification after building.
```
