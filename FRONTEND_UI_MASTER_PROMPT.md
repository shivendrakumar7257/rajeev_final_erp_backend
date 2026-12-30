# Master Frontend Initialization Prompt — Dr. Rajeev's Abhi Healthcare ERP & Patient Portal

> **How to use**: Copy everything inside the prompt block below into your frontend project repository (separate React + Vite app) to initialize the UI shell, exact color theme, typography/fonts, centralized API base URL manager, strict endpoint registry, and isolated Staff vs Patient Portal auth clients.

```markdown
You are a Senior React + TypeScript Frontend Architect and Healthcare UI/UX Engineer.

Initialize the complete frontend foundation in the **root folder** of my React + Vite + TypeScript project for:

**PROJECT**: Dr. Rajeev's Abhi Healthcare ERP & Patient Portal  
**BACKEND API**: `rajeev_final_erp_backend`

---

## 1. Technology Stack (MANDATORY — NO Next.js)

- React 19 + Vite + TypeScript (`strict: true`)
- Tailwind CSS + Shadcn UI + Radix Primitives
- Lucide React icons
- React Router DOM
- TanStack Query (React Query)
- Axios (centralized base URL manager — NO hardcoded URLs in components)
- React Hook Form + Zod
- Zustand (auth/UI state only — NEVER duplicate server state)
- Recharts, TanStack Table, FullCalendar (where needed)
- Socket.IO Client

---

## 2. Root Folder Initialization (Exact Files)

Initialize these files directly at the **frontend root folder** and `src/`:

```text
.env.example
.env.development
.env.production.example
index.html
vite.config.ts
tailwind.config.ts          # or Tailwind v4 @theme block in src/index.css
tsconfig.json
src/
  index.css                 # Root design tokens, color theme, typography & font setup
  config/
    env.ts                  # Validated VITE_* environment config (Zod)
    api.config.ts           # Single source of truth for BASE_URL, API_PREFIX & WS_URL
    endpoints.ts            # STRICT typed API endpoint registry (ONLY use these endpoints)
  lib/
    http/
      staffClient.ts        # Dedicated Axios client for ERP Staff Portal ONLY
      portalClient.ts       # Dedicated Axios client for Patient Portal ONLY
      publicClient.ts       # Dedicated Axios client for unauthenticated public routes
      errorMapper.ts        # Parses { success: false, message, code, errors, requestId }
      download.ts           # Authenticated blob downloader for PDF / CSV / XLSX
    socket.ts               # Authenticated Socket.IO client (uses WS_URL from api.config.ts)
  theme/
    tokens.ts               # Programmatic color, radius, spacing, shadow & status tokens
    fonts.ts                # Font family constants & chart typography helpers
  components/ui/            # Shadcn UI base components themed to clinical teal palette
  components/common/
    AppShell.tsx            # Fixed 256px sidebar + 64px top bar + mobile drawer
    StatusBadge.tsx
    MoneyDisplay.tsx        # Formats exact backend decimal strings as INR (₹ 1,000.00)
    DataTable.tsx           # TanStack Table wrapper with server pagination, search & filters
    EmptyState.tsx
    LoadingSkeleton.tsx
    PermissionGate.tsx
  stores/
    staffAuth.store.ts      # In-memory access token, user, workspaces, active branch
    portalAuth.store.ts     # SEPARATE in-memory portal access token & activePatientId
```

---

## 3. Centralized Base URL & API Manager Rules (STRICT)

1. **Root `.env` files**:
   - `.env.development`:
     ```env
     VITE_API_BASE_URL=http://localhost:5000
     VITE_API_PREFIX=/api/v1
     VITE_SOCKET_URL=http://localhost:5000
     VITE_APP_NAME="Dr. Rajeev's Abhi Healthcare ERP"
     ```
   - `.env.production.example`:
     ```env
     VITE_API_BASE_URL=https://api.drrajeevclinic.com
     VITE_API_PREFIX=/api/v1
     VITE_SOCKET_URL=https://api.drrajeevclinic.com
     VITE_APP_NAME="Dr. Rajeev's Abhi Healthcare ERP"
     ```
2. **NO hardcoded `http://localhost:5000`, `https://api.drrajeevclinic.com`, or raw URL strings anywhere inside pages, hooks, or components.**
3. **Every single HTTP call MUST import:**
   - The correct client (`staffClient`, `portalClient`, or `publicClient`) from `src/lib/http/`
   - The exact path builder from `API_ENDPOINTS` in `src/config/endpoints.ts`
4. **DO NOT invent, rename, or guess any backend endpoint.** Use ONLY the verified endpoints listed in Section 6 below.
5. **Strict Auth Separation:**
   - `staffClient`: attaches `Authorization: Bearer <staffAccessToken>`, sends `withCredentials: true`, attaches `x-csrf-token` from cookie `rajeev_erp_csrf` on state-changing auth calls (`/auth/refresh`, `/auth/logout`), refreshes via `POST /api/v1/auth/refresh`.
   - `portalClient`: attaches `Authorization: Bearer <portalAccessToken>`, sends `withCredentials: true`, refreshes via `POST /api/v1/patient-portal/auth/refresh`.
   - NEVER share tokens or interceptors between `staffClient` and `portalClient`.
6. **File Downloads & Private Reports:**
   - ALWAYS download PDFs/CSVs/XLSXs via `download.ts` (`responseType: 'blob'`, with Bearer header). Never render permanent public URLs for lab reports, prescriptions, invoices, or employee documents.
7. **Money Safety:**
   - Backend is authoritative for ALL prices, taxes, discounts, totals, and Razorpay order amounts. Never calculate authoritative amounts or override prices in frontend requests.
8. **Response Envelope:**
   - All JSON responses follow:
     - Success: `{ success: true, message: string, data: T, requestId: string }`
     - Error: `{ success: false, message: string, code: string, errors?: Array<{ field: string, message: string }>, requestId: string }`
   - Always surface `requestId` in toast/error details for `5xx` errors.

---

## 4. Healthcare Color Theme & CSS Tokens (`src/index.css`)

Initialize the complete color palette in the root stylesheet (`src/index.css`) using semantic CSS variables (light mode default, dark mode ready):

| Token | Hex | Usage |
|---|---|---|
| `--color-primary` | `#0F766E` | Clinical Teal — primary buttons, active nav, focus rings |
| `--color-primary-hover` | `#115E59` | Hover state for primary buttons |
| `--color-primary-soft` | `#CCFBF1` | Active sidebar highlight, subtle teal badges |
| `--color-accent` | `#10B981` | Emerald — verified, paid, released, healthy states |
| `--color-bg` | `#F8FAFC` | App canvas background |
| `--color-surface` | `#FFFFFF` | Cards, modals, tables, top bar |
| `--color-surface-muted` | `#F1F5F9` | Table headers, disabled inputs, skeletons |
| `--color-border` | `#E2E8F0` | Dividers, card borders, input strokes |
| `--color-text` | `#0F172A` | Primary body & headings |
| `--color-text-muted` | `#475569` | Secondary labels & metadata |
| `--color-text-subtle` | `#64748B` | Captions, placeholders, timestamps |
| `--color-success` | `#059669` | Success alerts / PAID / RELEASED / ACTIVE |
| `--color-warning` | `#D97706` | Pending payment / UNDER_REVIEW / ON_HOLD |
| `--color-danger` | `#DC2626` | Errors / CANCELLED / REJECTED / WITHDRAWN |
| `--color-info` | `#0284C7` | In-progress / REGISTERED / informational |
| `--color-sidebar-bg` | `#0B2F2D` | Deep clinical teal sidebar background |
| `--color-sidebar-text` | `#E2F2F0` | Sidebar text & icons |
| `--color-sidebar-active` | `#14B8A6` | Sidebar active indicator |

Bind all Shadcn semantic variables (`--background`, `--foreground`, `--card`, `--popover`, `--primary`, `--secondary`, `--muted`, `--accent`, `--destructive`, `--border`, `--input`, `--ring`, `--radius: 0.625rem`) to these tokens.

---

## 5. Font Initialization (`index.html` + `src/index.css`)

Initialize Google Fonts in root `index.html` (or self-hosted `@fontsource` packages for offline/strict-CSP production):

- **Primary UI Font**: `Inter` (weights: `400, 500, 600, 700`) — clean, high legibility for clinical dashboards, forms, and tables.
- **Heading Font**: `Plus Jakarta Sans` (weights: `600, 700`) — refined modern headings and KPI cards.
- **Monospace Data Font**: `JetBrains Mono` (weights: `400, 500, 600`) — strictly for IDs & numeric alignment: `UHID`, `EMP-0001`, `DOC-0001`, `APT-2026-000001`, `LAB-2026-000001`, `LREP-2026-000001`, invoice numbers, and `tabular-nums` money columns.
- Apply `font-variant-numeric: tabular-nums` to all currency, date, token, and KPI numbers.
- Set base body size `14px` (table dense `13px`), crisp line height `1.5`, and accessible contrast (WCAG AA).

---

## 6. Strict Verified Backend Endpoint Registry (`src/config/endpoints.ts`)

Base prefix: `const P = apiConfig.apiPrefix;` (default `/api/v1`)

### Health (no prefix)
- `GET /health`
- `GET /health/live`
- `GET /health/ready`

### Staff Auth, Profile, Sessions & Unified Workspaces (`/api/v1/auth`)
- `POST /auth/login` *(NO role selector)*
- `POST /auth/first-login/change-password`
- `POST /auth/refresh`
- `POST /auth/logout`
- `POST /auth/logout-all`
- `PATCH /auth/change-password`
- `GET /auth/login-history`
- `GET /auth/my-access`
- `GET /auth/workspaces` *(returns `availableWorkspaces`, `employeeSelfServiceEligible`, `defaultWorkspace`, `accessibleBranches`, `professionalProfiles`)*
- `GET /auth/profile`, `PATCH /auth/profile`
- `GET /auth/sessions`, `DELETE /auth/sessions/:id`

### Core ERP Admin & Employee Management
- `/branches` — Branch CRUD, soft delete, restore, image, certifications
- `/modules` — Dynamic ERP module registry
- `/admins` — Admin CRUD, onboarding resend, private docs, `GET/PUT /admins/:id/access`, revoke branch/module access
- `/employees` — Employee CRUD, assignments, documents, onboarding
- `/hrms` — Departments, designations, policies, documents, ID cards, onboarding, shifts, rosters, attendance, breaks, regularization, overtime, leaves, holidays, salary structures, payroll, payslips, loans, expenses, bonuses, statutory, ESS

### Clinical & Operations (Phases 16–21)
- Doctors: `/doctors`, `/doctor-specialisations`, `/doctor-documents`, `/consultation-types`, `/consultation-fees`, `/doctor-schedules`, `/doctor-availability`, `/doctor-slots`, `/doctor-dashboard`, `/doctor-queue`, `/patient-history`, `/clinical-encounters`, `/prescriptions`, `/investigation-requests`, `/doctor-follow-ups`, `/doctor-templates`, `/doctor-reports`
- Patients: `/patients`, `/patients/:patientId/timeline`, `/patient-verification`, `/patient-document-categories`, `/patient-consent-templates`, `/patient-import`, `/patient-export`, `/patient-dashboard`, `/patient-reports`
- Reception: `/reception` (`/configuration`, `/permissions/grants`, `/receptionists`, `/counters`, `/dashboard`, `/patients`, `/doctors`, `/availability`, `/appointments`, `/queue`, `/sessions/open`, `/sessions/:id/close`, `/sessions/:id/handover`, `/sessions/:id/summary`, `/discrepancies/:id/review`, `/reports`)
- Appointments & Queue: `/appointments`, `/appointment-tokens`, `/queues`, `/appointment-waitlist`, `/appointment-reports`
- Billing: `/billing` (`/configuration`, `/permissions/grants`, `/fee-preview`, `/discounts`, `/discounts/:id/approve`, `/reconciliation`, `/reconciliation/run`, `/reports`), `/invoices` (`/:id/pdf`, `/:id/issue`, `/:id/void`), `/payments` (`/cash`, `/manual`, `/razorpay/order`, `/razorpay/verify`, `/:id/receipt`), `/refunds` (`/:id/approve`, `/:id/reject`, `/:id/process`)
- Communications: `/communications` (`/configuration`, `/templates`, `/templates/:id/publish`, `/templates/:id/preview`, `/messages`, `/messages/:id/retry`, `/reports`), `/notifications` (`/unread-count`, `/:id/read`, `/read-all`)

### Phase 22 — Laboratory Management (`/api/v1/lab`)
- `GET/PUT /lab/configuration`
- `POST /lab/permissions/grants`
- `POST/GET /lab/staff`, `PATCH /lab/staff/:id/status`
- `POST/GET /lab/categories`, `PATCH /lab/categories/:id`
- `POST/GET /lab/tests`, `POST /lab/tests/bulk-import`, `PATCH /lab/tests/:id`
- `POST /lab/prices`, `POST /lab/prices/preview`
- `POST/GET /lab/packages`
- `POST/GET /lab/external-partners`, `PATCH /lab/external-partners/:id`
- `GET /lab/investigation-requests`
- `POST/GET /lab/orders`, `GET /lab/orders/:id`, `POST /lab/orders/:id/status`, `POST /lab/orders/:id/cancel`, `GET /lab/orders/:id/label-pdf`
- `POST /lab/orders/:id/reports` *(multipart `file`)*
- `GET /lab/reports/:id`, `POST /lab/reports/:id/submit`, `POST /lab/reports/:id/review`, `POST /lab/reports/:id/reject`, `POST /lab/reports/:id/approve`, `POST /lab/reports/:id/release`, `POST /lab/reports/:id/correct` *(multipart `file` + `correctionReason`)*, `POST /lab/reports/:id/withdraw`, `GET /lab/reports/:id/download`
- `GET /lab/dashboard`, `GET /lab/analytics/:reportType`, `GET /lab/analytics/:reportType/export?format=csv|xlsx|pdf`
- `GET /lab/audit-logs`

### Phase 23 — Patient Portal (`/api/v1/patient-portal`) *(portalClient ONLY)*
- `POST /patient-portal/auth/request-otp`, `/auth/resend-otp`, `/auth/verify-otp`, `/auth/refresh`, `/auth/logout`, `/auth/logout-all`
- `GET /patient-portal/sessions`, `DELETE /patient-portal/sessions/:id`, `GET /patient-portal/login-history`
- `GET /patient-portal/dashboard`
- `GET/PATCH /patient-portal/profile`
- `GET /patient-portal/family`, `POST /patient-portal/family/link-request`, `POST /patient-portal/family/switch`, `DELETE /patient-portal/family/:linkId`
- `GET/POST /patient-portal/appointments`, `GET /patient-portal/appointments/:id`, `POST /patient-portal/appointments/:id/reschedule`, `POST /patient-portal/appointments/:id/cancel`
- `GET /patient-portal/queue`
- `GET /patient-portal/prescriptions`, `GET /patient-portal/prescriptions/:id/pdf`
- `GET /patient-portal/lab-reports`, `GET /patient-portal/lab-reports/:id/pdf`
- `GET /patient-portal/invoices`, `GET /patient-portal/invoices/:id/pdf`
- `GET /patient-portal/payments`, `GET /patient-portal/payments/:id/receipt`, `POST /patient-portal/payments/order`, `POST /patient-portal/payments/verify`
- `GET /patient-portal/refunds`
- `GET /patient-portal/follow-ups`
- `GET /patient-portal/documents`
- `GET /patient-portal/id-card/pdf`
- `GET /patient-portal/consents`
- `GET /patient-portal/notifications`, `POST /patient-portal/notifications/:id/read`, `POST /patient-portal/notifications/read-all`

### Public Read-Only Routes
- `GET /api/v1/public/booking/*` *(only active when `PUBLIC_BOOKING_ENABLED=true`)*
- `GET /api/v1/public/*` *(employee/patient ID card QR verification, public doctors, careers)*

---

## 7. Deliverables Expected When Executing This Prompt

1. Root `.env.example`, `.env.development`, `.env.production.example`, `index.html`, `src/index.css`.
2. `src/config/env.ts`, `src/config/api.config.ts`, `src/config/endpoints.ts`.
3. Isolated `staffClient.ts`, `portalClient.ts`, `publicClient.ts`, `errorMapper.ts`, `download.ts`, `socket.ts`.
4. Full color theme tokens + `Inter` / `Plus Jakarta Sans` / `JetBrains Mono` typography configured.
5. Reusable `AppShell`, `StatusBadge`, `MoneyDisplay`, `DataTable`, `EmptyState`, `LoadingSkeleton`, and `PermissionGate`.
6. Separate login screens: `/login` (Staff ERP — zero role selector) and `/patient/login` (Patient Portal OTP).
7. Clean `npm run typecheck` and `npm run build` with zero hardcoded API URLs anywhere in `src/`.
```
