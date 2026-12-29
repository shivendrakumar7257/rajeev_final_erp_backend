# HRMS Complete Business Flow (All 36 Functionalities)

This document traces the end-to-end lifecycle of an employee in `rajeev_final_erp_backend` across Phases 7–15 (functionalities 01–36), reusing Phase 1–6 auth, organization, branches, dynamic ERP modules, admins, permissions, and centralized `EmployeeProfile` identity.

## 1. End-to-End Lifecycle Diagram

```mermaid
flowchart TD
    A["Phases 1-6: Org, Branches, ERP Modules, Auth & Employee Core"] --> B["Phase 7 (01-04): HRMS Access, Departments, Designations, Policies"]
    B --> C["Phase 13 (25): Recruitment, Public Careers, Interviews, Offers"]
    C -->|"Accepted Offer + Idempotent Conversion"| D["Phase 8 (05-08): Profile, Documents, ID Card, Onboarding"]
    D --> E["Phase 13 (26): Probation & Confirmation"]
    E --> F["Phase 9 (09-12): Shifts, Duty Roster, GPS/Selfie Attendance, Breaks"]
    F --> G["Phase 10 (13-16): Regularization, Overtime, Leaves, Holidays"]
    G --> H["Phase 11 (17-20): Salary Structure, Bank, Payroll Run, Payslips"]
    G --> I["Phase 12 (21-24): Loans, Expenses, Bonuses/Incentives, Statutory"]
    I -->|"Approved External Inputs"| H
    E --> J["Phase 13 (27-28): Performance, Appraisals, Promotions, Increments, Transfers"]
    J -->|"Salary Revision"| H
    J -->|"Future Assignment Change"| F
    D --> K["Phase 14 (29-32): Assets, Training, Announcements, Grievances & Disciplinary"]
    K --> L["Phase 15 (33): Resignation, Notice Period & Exit Clearance"]
    L -->|"Unreturned Asset Check"| K
    L -->|"Pending Loan/Advance/Reimb Check"| I
    L --> M["Phase 15 (34): Full & Final Settlement"]
    M --> N["Separation Completion: Revoke Access/Sessions/ID Card + Relieving/Experience Letters"]
    N --> O["Phase 15 (35-36): HR Analytics, Reports & ESS Portal"]
```

## 2. Recruitment-to-Exit Sequence

```mermaid
sequenceDiagram
    participant C as Candidate
    participant HR as HR / Approver
    participant API as ERP Backend
    participant DB as PostgreSQL

    C->>API: POST /api/v1/public/careers/jobs/:id/apply
    API->>DB: Save private resume + JobApplication (APPLIED)
    HR->>API: Schedule interviews & record feedback
    HR->>API: Create, approve & issue RecruitmentOffer (PDF + single-use token)
    C->>API: POST /api/v1/public/careers/offers/accept
    HR->>API: POST /api/v1/hrms/candidates/:id/convert-to-employee
    API->>DB: Tx: Create 1 User + 1 EmployeeProfile + Probation + Onboarding
    HR->>API: Confirm probation, run performance cycle, promote/increment/transfer
    HR->>API: Assign assets, enroll training, publish announcements
    C->>API: Submit resignation via ESS (/api/v1/hrms/me/resignations)
    HR->>API: Approve resignation, return assets, complete clearances
    HR->>API: Calculate, approve, lock & pay FinalSettlement
    HR->>API: Complete separation (revoke sessions/tokens/permissions/ID cards)
```

## 3. Complete 36-Functionality Map

| # | Phase | Functionality | Key Backend Module | Core Controls |
| --- | --- | --- | --- | --- |
| 01 | 7 | HRMS Access Control | `src/modules/hrms/access` | Explicit-grant capabilities, branch scoping, immediate revocation |
| 02 | 7 | Department Management | `src/modules/hrms/departments` | Dynamic org departments, multi-branch mapping, Dept Heads |
| 03 | 7 | Designation Management | `src/modules/hrms/designations` | Department-scoped designations, soft delete |
| 04 | 7 | HR Policies & Settings | `src/modules/hrms/policies` | Versioned policies, effective dates |
| 05 | 8 | Employee Profile Management | `src/modules/hrms/employee-profiles` | Family, contacts, qualifications, experience, registrations |
| 06 | 8 | Employee Documents | `src/modules/hrms/documents` | Private storage, verification, expiry reminders |
| 07 | 8 | Employee ID Cards | `src/modules/hrms/id-cards` | CR80/A4 PDF, QR/barcode, revocation |
| 08 | 8 | HR Onboarding | `src/modules/hrms/onboarding` | Offer/appointment letters, checklists, policy acknowledgment |
| 09 | 9 | Shift Management | `src/modules/hrms/shifts` | Day/night/split shifts, grace rules |
| 10 | 9 | Duty Roster | `src/modules/hrms/rosters` | Overlap prevention (`btree_gist`), shift swaps |
| 11 | 9 | Attendance Check-in/out | `src/modules/hrms/attendance` | GPS/geofence, selfie, immutable punches, finalization |
| 12 | 9 | Break Management | `src/modules/hrms/breaks` | Integer-second duration tracking |
| 13 | 10 | Attendance Regularization | `src/modules/hrms/regularization` | Shared approval engine, effective attendance resolver |
| 14 | 10 | Overtime Management | `src/modules/hrms/overtime` | Approval, payroll readiness, comp-off conversion |
| 15 | 10 | Leave Management | `src/modules/hrms/leaves` | Immutable leave ledger, overlap check (`btree_gist`), accruals |
| 16 | 10 | Holiday Management | `src/modules/hrms/holidays` | Branch/org holiday calendars, imports |
| 17 | 11 | Salary Structure | `src/modules/hrms/payroll` | Formula engine, topological order, effective-dated revisions |
| 18 | 11 | Bank Details | `src/modules/hrms/payroll` | Encrypted account numbers, HMAC fingerprint, maker-checker |
| 19 | 11 | Payroll Processing | `src/modules/hrms/payroll` | `Prisma.Decimal`, locking, adjustments, payment recording |
| 20 | 11 | Payslip Management | `src/modules/hrms/payroll` | PDFKit payslips, bank transfer XLSX export |
| 21 | 12 | Loan & Salary Advance | `src/modules/hrms/loans` | EMI schedules, capped recovery, ledger |
| 22 | 12 | Expense & Reimbursement | `src/modules/hrms/expenses` | Claims, receipt validation, approved external payroll inputs |
| 23 | 12 | Bonus & Incentives | `src/modules/hrms/bonuses` | Slab engine, maker-checker, no auto-payout |
| 24 | 12 | Statutory Compliance Framework | `src/modules/hrms/statutory` | EPF/ESI/PT/LWF/TDS framework *(rates await legal sign-off)* |
| 25 | 13 | Recruitment & Interviews | `src/modules/hrms/recruitment` | `JOB-000001` codes, public career API, panel conflicts, single-use offers, idempotent conversion |
| 26 | 13 | Probation & Confirmation | `src/modules/hrms/probation` | Reviews, extensions, confirmation PDF, no auto-termination |
| 27 | 13 | Performance & Appraisal | `src/modules/hrms/performance` | Cycles, weighted KPIs, self→mgr→HR→finalize→ack, PIPs |
| 28 | 13 | Promotion, Increment & Transfer | `src/modules/hrms/growth` | Effective dates, overlap protection, PDF letters, history preservation |
| 29 | 14 | Asset Management | `src/modules/hrms/assets` | `AST-000001` codes, tx-locked assignment, return/damage/loss, no auto salary deduction |
| 30 | 14 | Training Management | `src/modules/hrms/training` | Seat caps, attendance, assessments, verified certificate PDFs |
| 31 | 14 | Announcement & Circular | `src/modules/hrms/announcements` | Audience scoping, versioning, read/ack tracking |
| 32 | 14 | Grievance & Disciplinary | `src/modules/hrms/grievances` | `GRV-000001`, accused-user lockout, confidential notes, notices, appeals |
| 33 | 15 | Resignation & Exit | `src/modules/hrms/exits` | Notice period, clearance auto-detection, exit interview, access revocation, letters |
| 34 | 15 | Full & Final Settlement | `src/modules/hrms/settlements` | Decimal earnings/recoveries, submit→approve→lock→pay, idempotent payments |
| 35 | 15 | HR Analytics & Reports | `src/modules/hrms/analytics` | Branch-scoped dashboards, attrition/growth, catalog |
| 36 | 15 | Employee Self-Service Portal | `src/modules/hrms/ess` | Unified `/api/v1/hrms/me/*` dashboard, profile, docs, attendance, leaves, payroll, loans, growth, exit |

## 4. Non-Negotiable Automation Guardrails
- **No auto-termination** on probation expiry or disciplinary cases.
- **No auto-hire/auto-reject** from interview or performance scores.
- **No auto-salary deductions** for asset damage/loss or exit clearance items.
- **No auto-reopening of ERP access** for separated employees; rejoining creates a distinct employment episode without restoring old permissions.
- **All financial mutations** use `Prisma.Decimal`, approval transitions, locking, and transactional audit events.
