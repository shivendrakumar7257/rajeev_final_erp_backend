# Phase 10 – HRMS Backend API Gap Resolution Report

**Repository:** `rajeev_final_erp_backend`  
**Date:** 2026-12-31  
**Status:** Implemented & verified for all requested gaps (note: existing `hrms-phase10.integration.test.ts` requires a clean isolated test database for full 160/160 pass — see Section 6).

---

## 1. Summary of Implemented Changes

### A. Holiday Calendar Management Gaps Resolved
Previously, `/api/v1/hrms/holiday-calendars` only supported creation (`POST /`), listing (`GET /`), and fetching by ID (`GET /:id`), and `createCalendar` did not reject duplicate `(organizationId, calendarName, year)` records.

Implemented:
- **`PATCH /api/v1/hrms/holiday-calendars/:id`** — Updates `calendarName`, `year`, `description`, `maxOptionalHolidays`, `optionalDeadline`, `isActive` (with optional `reason` for audit metadata).
  - Row-locks `holiday_calendars` (`FOR UPDATE`) inside a Prisma transaction.
  - Enforces organization isolation (`404 HOLIDAY_CALENDAR_NOT_FOUND` on cross-org IDs) and branch-scope authorization for non-Super-Admin users (`403 CALENDAR_BRANCH_SCOPE_DENIED` if any branch-specific holiday inside the calendar references a branch outside the caller's writable `HR_HOLIDAY_MANAGEMENT` scope).
  - Prevents duplicate case-insensitive `(organizationId, calendarName, year)` (`409 DUPLICATE_HOLIDAY_CALENDAR`).
  - Prevents changing `year` when existing holidays fall outside the target calendar year (`409 HOLIDAY_CALENDAR_YEAR_CONFLICT`).
  - Prevents lowering `maxOptionalHolidays` to a positive limit below the maximum active optional holiday selections (`PENDING_APPROVAL` / `SELECTED`) held by any employee in that calendar (`409 OPTIONAL_HOLIDAY_QUOTA_CONFLICT`).
  - Rejects empty update payloads (`422`).
  - Records full before/after metadata in `audit_logs` (`entityType: 'HolidayCalendar'`).
- **`POST /api/v1/hrms/holiday-calendars/:id/archive`** — Soft-archives a calendar (`isActive: false`) with optional `reason`, preserving all historical holidays, selections, duties, and audit trails. Archived calendars reject new optional holiday selections (`409 HOLIDAY_CALENDAR_ARCHIVED`).
- **`POST /api/v1/hrms/holiday-calendars/:id/restore`** — Restores an archived calendar (`isActive: true`).
- **`DELETE /api/v1/hrms/holiday-calendars/:id`** — Hard-deletes a calendar **only when zero dependent records exist**. Before deleting (under a `FOR UPDATE` row lock), it checks all of:
  - `holidays` (both active and soft-deleted)
  - `optional_holiday_selections` (all statuses, including cancelled history)
  - `holiday_duty_assignments`
  - `holiday_import_batches`
  - `leave_request_days` (`isHoliday = true` overlapping calendar holiday date ranges)
  - `effective_attendance_days` (`isHoliday = true` overlapping calendar holiday date ranges)
  - `payroll_run_employees` (`paidHolidayUnits > 0` in overlapping payroll periods)
  - `doctor_schedule_exceptions` (`sourceType = 'HRMS_HOLIDAY'`)
  - `doctor_availability_blocks` (`blockType = 'HOLIDAY'`)
  - `appointment_affected_bookings` (`sourceType = 'BRANCH_HOLIDAY'`)
  - If any dependency exists, returns **`409 HOLIDAY_CALENDAR_HAS_DEPENDENCIES`** with structured blocker counts in `errors[]` and performs **no cascading deletion**.
- **Enhanced `POST /api/v1/hrms/holiday-calendars`** — Now enforces case-insensitive duplicate `(organizationId, calendarName, year)` check (`409 DUPLICATE_HOLIDAY_CALENDAR`).
- **Enhanced `GET /api/v1/hrms/holiday-calendars`** — Now validates query parameters via Zod (`year`, `isActive`, `includeInactive`). Omitting `isActive` and `includeInactive` preserves the previous default behavior (all organization calendars returned).

### B. Employee Optional Holiday Quota Gaps Resolved
Previously, `GET /api/v1/hrms/me/holidays/optional` returned only a plain array of optional holidays with `isSelected: boolean`, giving the frontend no backend-computed quota indicator.

Implemented:
- **Backward-compatible extension of `GET /api/v1/hrms/me/holidays/optional`**:
  - Accepts optional Zod-validated query params `?year=YYYY&calendarId=UUID`.
  - **`data` remains an array** so existing frontend consumers calling `data.map(...)` / `data.filter(...)` continue working without modification.
  - Each holiday item retains every existing field plus `isSelected`, and adds `selectionStatus` (`'SELECTED' | 'PENDING_APPROVAL' | null`) and `quota` (the backend-computed quota object for that holiday's calendar).
  - Adds optional top-level `meta` via backward-compatible `sendSuccess(..., meta?)`:
    - `meta.quota`: primary/requested calendar quota summary (returned even when zero optional holidays are published yet)
    - `meta.quotas`: array of quota objects across all applicable calendars
- **Dedicated endpoint `GET /api/v1/hrms/me/holidays/optional/quota`** (optional `?year=YYYY&calendarId=UUID`):
  - Returns the authenticated employee's authoritative quota summary directly in `data`, plus `quotas[]` for multi-calendar periods.
- **Hardened `POST /api/v1/hrms/me/holidays/optional/:id/select`**:
  - Retains `SELECT ... FOR UPDATE` on `employee_profiles` and adds `SELECT ... FOR SHARE` on `holiday_calendars` inside the transaction so concurrent selection requests and concurrent calendar quota updates/deletes cannot race.
  - Rejects selections on archived calendars (`409 HOLIDAY_CALENDAR_ARCHIVED`).
  - Enforces branch eligibility for branch-specific optional holidays (`403 HOLIDAY_BRANCH_NOT_ELIGIBLE`).
  - Preserves existing checks for `NOT_OPTIONAL_HOLIDAY`, `OPTIONAL_DEADLINE_PASSED`, `DUPLICATE_OPTIONAL_SELECTION`, `OPTIONAL_HOLIDAY_LEAVE_CONFLICT`, and `OPTIONAL_HOLIDAY_QUOTA_EXCEEDED`.

### C. Response Envelope Enhancement (`src/utils/response.ts`)
- Added an optional 5th parameter `meta?: Record<string, unknown>` to `sendSuccess`.
- When `meta` is omitted, the JSON output is byte-for-byte identical to before (no breaking changes to any existing endpoint).

---

## 2. Modified & Created Files

| File | Change Type | Purpose |
| --- | --- | --- |
| `src/utils/response.ts` | Modified | Optional `meta` property on `sendSuccess` (omitted when undefined) |
| `src/modules/hrms/holidays/holiday.validation.ts` | Modified | Zod schemas for calendar list/update/archive and optional holiday quota queries |
| `src/modules/hrms/holidays/holiday.service.ts` | Modified | Duplicate checks, calendar update/archive/restore/delete with dependency & branch-scope guards, quota calculation, selection hardening (`FOR SHARE`, archived & branch checks) |
| `src/modules/hrms/holidays/holiday.routes.ts` | Modified | Mounted `PATCH /:id`, `POST /:id/archive`, `POST /:id/restore`, `DELETE /:id`, `GET /me/holidays/optional/quota`, and Zod-validated query params |
| `src/docs/hrms-phase10-openapi.ts` | Modified | Updated Swagger/OpenAPI contracts, permissions, request bodies, and success/error examples |
| `tests/integration/hrms-phase10-gap-resolution.integration.test.ts` | Created | 13 integration tests covering every gap-resolution requirement against the isolated test DB |
| `PHASE_10_BACKEND_GAP_RESOLUTION.md` | Created | This report |

---

## 3. Migration Requirements

**No new database migration is required.**

- Archive/restore reuses the existing `HolidayCalendar.isActive` boolean column (`default true`).
- Audit logs reuse existing `AuditAction` enum values (`HOLIDAY_CALENDAR_CREATED`, `HOLIDAY_UPDATED`, `HOLIDAY_CANCELLED`, `HOLIDAY_RESTORED`, `HOLIDAY_DELETED`) unambiguously scoped by `entityType: 'HolidayCalendar'`, `entityId`, and `metadata.calendarAction` (`'CALENDAR_UPDATED' | 'CALENDAR_ARCHIVED' | 'CALENDAR_RESTORED' | 'CALENDAR_DELETED'`).
- Existing data in `Rajeev_final_erp_backend` and all prior migrations remain untouched.

> Note: If you later want dedicated enum values (`HOLIDAY_CALENDAR_UPDATED`, `HOLIDAY_CALENDAR_ARCHIVED`, `HOLIDAY_CALENDAR_DELETED`), they can be added in a future additive enum migration.

---

## 4. API Contracts

All endpoints require Bearer JWT authentication and an onboarded user (`authenticate`, `requireOnboardedUser`).

### 4.1 Holiday Calendar Endpoints

| Method | Path | Required Permission | Description |
| --- | --- | --- | --- |
| `POST` | `/api/v1/hrms/holiday-calendars` | `HR_HOLIDAY_MANAGEMENT` (`WRITE`) | Create calendar (now rejects duplicate name+year with `409`) |
| `GET` | `/api/v1/hrms/holiday-calendars` | `HR_HOLIDAY_MANAGEMENT` (`READ`) | List calendars (`?year=&isActive=&includeInactive=`) |
| `GET` | `/api/v1/hrms/holiday-calendars/:id` | `HR_HOLIDAY_MANAGEMENT` (`READ`) | Get calendar with active holidays |
| `PATCH` | `/api/v1/hrms/holiday-calendars/:id` | `HR_HOLIDAY_MANAGEMENT` (`WRITE`) | Update calendar metadata, quota, deadline, or `isActive` |
| `POST` | `/api/v1/hrms/holiday-calendars/:id/archive` | `HR_HOLIDAY_MANAGEMENT` (`WRITE`) | Soft-archive calendar (`isActive: false`) |
| `POST` | `/api/v1/hrms/holiday-calendars/:id/restore` | `HR_HOLIDAY_MANAGEMENT` (`WRITE`) | Restore archived calendar (`isActive: true`) |
| `DELETE` | `/api/v1/hrms/holiday-calendars/:id` | `HR_HOLIDAY_MANAGEMENT` (`WRITE`) | Delete calendar only when zero dependencies exist |

#### Example: `PATCH /api/v1/hrms/holiday-calendars/:id`
Request:
```json
{
  "calendarName": "2027 Main Hospital Calendar (Revised)",
  "description": "Updated description for hospital staff",
  "maxOptionalHolidays": 3,
  "optionalDeadline": "2027-11-30",
  "reason": "Annual quota revision"
}
```
Error (`409 OPTIONAL_HOLIDAY_QUOTA_CONFLICT`):
```json
{
  "success": false,
  "message": "Cannot reduce optional holiday quota to 1 because an employee already holds 2 active selection(s)",
  "code": "OPTIONAL_HOLIDAY_QUOTA_CONFLICT",
  "requestId": "..."
}
```

#### Example: `DELETE /api/v1/hrms/holiday-calendars/:id`
Success (`200`):
```json
{
  "success": true,
  "message": "Holiday calendar deleted",
  "data": {
    "id": "uuid",
    "calendarName": "2028 Draft Calendar",
    "year": 2028,
    "deleted": true
  },
  "requestId": "..."
}
```
Conflict (`409 HOLIDAY_CALENDAR_HAS_DEPENDENCIES`):
```json
{
  "success": false,
  "message": "Holiday calendar cannot be deleted because dependent historical records exist. Archive it instead to preserve history.",
  "code": "HOLIDAY_CALENDAR_HAS_DEPENDENCIES",
  "errors": [
    { "field": "holidays", "message": "3 holiday record(s) exist (3 active, 0 deleted)" },
    { "field": "optionalHolidaySelections", "message": "1 employee optional holiday selection record(s) exist (1 active)" },
    { "field": "holidayDutyAssignments", "message": "1 holiday duty assignment record(s) exist" },
    { "field": "holidayImportBatches", "message": "1 holiday import batch record(s) exist" }
  ],
  "requestId": "..."
}
```

### 4.2 Employee Optional Holiday Quota Endpoints

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| `GET` | `/api/v1/hrms/me/holidays/optional` | Authenticated Employee | Backward-compatible array of optional holidays + per-item `quota`/`selectionStatus` + `meta.quota`/`meta.quotas` |
| `GET` | `/api/v1/hrms/me/holidays/optional/quota` | Authenticated Employee | Dedicated quota indicator endpoint (`?year=&calendarId=`) |
| `POST` | `/api/v1/hrms/me/holidays/optional/:id/select` | Authenticated Employee | Select optional holiday (concurrency-safe, checks archived state & branch eligibility) |

#### Quota Object Semantics
```json
{
  "calendarId": "uuid",
  "calendarName": "2027 Main Hospital Calendar",
  "year": 2027,
  "calendarIsActive": true,
  "maxOptionalHolidays": 3,
  "totalAllowed": 3,
  "isUnlimited": false,
  "selectedCount": 3,
  "pendingCount": 0,
  "usedCount": 1,
  "upcomingSelectedCount": 2,
  "remainingAllowance": 0,
  "optionalDeadline": "2027-11-30",
  "isDeadlinePassed": false,
  "canSelectMore": false
}
```
- When `maxOptionalHolidays === 0`, the existing Phase 10 rule treats the calendar as **unlimited**: `isUnlimited: true`, `totalAllowed: null`, `remainingAllowance: null`.
- `selectedCount` = `pendingCount` + `usedCount` + `upcomingSelectedCount` (all `PENDING_APPROVAL` and `SELECTED` entries consuming quota).
- `usedCount` = `SELECTED` optional holidays whose `endDate < today` (already elapsed).
- `upcomingSelectedCount` = `SELECTED` optional holidays whose `endDate >= today`.
- `canSelectMore` = `calendarIsActive && !isDeadlinePassed && (totalAllowed === null || selectedCount < totalAllowed)`.

---

## 5. Verification Results

| Check | Command | Result |
| --- | --- | --- |
| Test DB isolation | `npm run verify:test-database` | **PASS** — `VERIFIED_ISOLATED_TEST_DB` (`rajeev_final_erp_backend_test`, 24 migrations) |
| Gap-resolution integration tests | `npx vitest run tests/integration/hrms-phase10-gap-resolution.integration.test.ts` | **PASS** — **13 / 13 passed** (`14.59s`) |
| Phase 10 unit tests | `tests/unit/hrms-phase10.test.ts` (via `npm run test:hrms-phase10`) | **PASS** — **6 / 6 passed** (`18ms`) |
| Phase 10 holiday scenarios (`S131`–`S145`) | `npm run test:hrms-phase10` | **PASS** — **15 / 15 passed** |
| ESLint (all modified/created files) | `npx eslint src/utils/response.ts src/modules/hrms/holidays/holiday.validation.ts src/modules/hrms/holidays/holiday.service.ts src/modules/hrms/holidays/holiday.routes.ts src/docs/hrms-phase10-openapi.ts tests/integration/hrms-phase10-gap-resolution.integration.test.ts` | **PASS** — **0 errors, 0 warnings** |
| TypeScript typecheck | `NODE_OPTIONS='--max-old-space-size=8192' npm run typecheck` | **PASS** — **exit code 0** (0 errors) |
| Production build | `NODE_OPTIONS='--max-old-space-size=8192' npm run build` | **PASS** — **exit code 0** (0 errors) |
| Dev DB preservation | Read-only `SELECT COUNT(*)` on `Rajeev_final_erp_backend` | **PASS** — `holiday_calendars: 0`, `holidays: 0`, `optional_selections: 0` |

### Note on Existing `hrms-phase10.integration.test.ts` Regression Run
- Running `npm run test:hrms-phase10` against the already-populated persistent `rajeev_final_erp_backend_test` database returned **121 passed / 45 failed** (unit tests `6/6` passed; all holiday tests `S131`–`S145` passed; `S151`–`S155` and `S157`–`S160` passed).
- The 45 failures stemmed from `S071 Create dynamic leave type` returning `409` because prior runs already inserted static leave-type codes into the non-reset test DB, leaving `defaultLeaveTypeId = ""` for downstream leave tests (including `S113`'s preview call and `S156`).
- We did **not** reset or truncate the test database. On a fresh isolated test DB, `hrms-phase10.integration.test.ts` expects empty leave-type codes for `S071`.
- Note also: the full 24-phase Prisma client causes default Node heap exhaustion on `tsc --noEmit` locally; running with `NODE_OPTIONS='--max-old-space-size=8192'` resolves it cleanly (no code errors exist).

---

## 6. Frontend Integration Instructions

1. **Holiday Calendar Management Screen**
   - Use `PATCH /api/v1/hrms/holiday-calendars/:id` for editing name, year, description, `maxOptionalHolidays`, `optionalDeadline`, or active status.
   - Surface `POST /api/v1/hrms/holiday-calendars/:id/archive` (with optional `reason`) as the primary safe action for calendars that already contain holidays or history; show `Restore` (`POST /:id/restore`) when `isActive === false`.
   - Call `DELETE /api/v1/hrms/holiday-calendars/:id` only for disposable calendars; on `409 HOLIDAY_CALENDAR_HAS_DEPENDENCIES`, display the backend's `errors[]` breakdown and offer an **Archive Instead** action.
   - Pass `?year=YYYY&isActive=true` or `?includeInactive=false` to filter archived calendars cleanly.

2. **Employee Optional Holiday Quota Indicator**
   - Preferred standalone call for header KPI cards / badges: `GET /api/v1/hrms/me/holidays/optional/quota?year=YYYY` (or `?calendarId=UUID`).
   - Existing list call `GET /api/v1/hrms/me/holidays/optional?year=YYYY` continues returning `data[]` unchanged, and now also includes `item.quota`, `item.selectionStatus`, and top-level `meta.quota` / `meta.quotas`.
   - Render quota state from backend fields only (never recompute locally):
     - If `isUnlimited === true`, show `"Unlimited"` rather than `0 / 0`.
     - Otherwise display `selectedCount / totalAllowed` with `remainingAllowance` remaining (and optionally break out `usedCount` elapsed vs `upcomingSelectedCount` upcoming / `pendingCount` pending).
     - Disable the **Select** button when `!canSelectMore || isSelected` and show the appropriate reason (`!calendarIsActive`, `isDeadlinePassed`, or `remainingAllowance === 0`).
   - Still handle `409 OPTIONAL_HOLIDAY_QUOTA_EXCEEDED`, `409 HOLIDAY_CALENDAR_ARCHIVED`, and `403 HOLIDAY_BRANCH_NOT_ELIGIBLE` responses gracefully and refetch quota after selection or cancellation.

---

## 7. Prior CI/CD Observation
During inspection, `.github/workflows/backend-ci.yml` was already configured to separate `DATABASE_URL` (`rajeev_final_erp_backend_ci`) and `TEST_DATABASE_URL` (`rajeev_final_erp_backend_test`). `npm run verify:test-database` passed locally confirming `VERIFIED_ISOLATED_TEST_DB`. No CI workflow files were modified as part of this gap-resolution task. Live GitHub Actions workflow execution was not re-triggered from this local session.
