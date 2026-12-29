# HRMS Role & Capability Permission Matrix

All HRMS permissions are enforced server-side on every request via `AuthorizationService` and `HrmsAccessService`. Frontend menu visibility is never relied upon. Revoking a grant takes effect immediately on the next request.

## 1. High-Level Role Model

| Role | Scope | Key Protections |
| --- | --- | --- |
| **Super Admin** | Entire organization (exactly 1 per DB via `users_single_super_admin_idx`) | Full admin control; maker-checker/self-approval rules still enforced where applicable. |
| **Admin** | Assigned branches + assigned dynamic ERP modules | Only explicitly granted `HrmsCapability` entries allow sensitive/approval operations. |
| **HR Head** | Assigned HR branches | Manages HR operations within branch scope; explicit grants required for sensitive/approval capabilities. |
| **HR Executive** | Assigned HR branches | Strictly limited to explicitly granted capabilities (cannot approve own records or view ungranted sensitive data). |
| **Department Head** | Headed department + branch | Team reviews, approvals, rosters/leaves; blocked from confidential grievances and ungranted salary/F&F data. |
| **Employee** | Self only (`/api/v1/hrms/me/*`) | Own profile, attendance, leaves, payslips, loans, goals, assets, trainings, announcements, grievances, resignation, F&F statement. |
| **Candidate (Public)** | Public careers & single-use offer token | View published open jobs, apply with rate limiting & resume validation, accept/reject own offer via expiring single-use token. |
| **Separated Employee** | None (normal ERP access revoked immediately) | Sessions/refresh tokens/permissions/ID cards revoked on separation completion. |

## 2. Phase 13–15 Explicit-Grant-Only Capabilities

Every capability added in Phases 13, 14, and 15 is listed in `EXPLICIT_GRANT_ONLY_HRMS_CAPABILITIES` in [`src/modules/hrms/hrms.constants.ts`](../src/modules/hrms/hrms.constants.ts) — meaning **even Branch Admins do NOT inherit them automatically from generic HRMS Write access**.

| Phase | Capability | Purpose | Super Admin | Branch Admin (without grant) | Granted HR/Approver | Dept Head (without grant) | Employee |
| --- | --- | --- | :---: | :---: | :---: | :---: | :---: |
| 13 | `HR_RECRUITMENT` | Recruitment overview & config | Yes | No | Scoped | No | No |
| 13 | `HR_JOB_OPENINGS` | Create/manage/publish job openings | Yes | No | Scoped | No | Public open only |
| 13 | `HR_CANDIDATES` | View/manage candidate pipeline | Yes | No | Scoped | No | No |
| 13 | `HR_CANDIDATE_DOCUMENTS` | Download private candidate resumes/docs | Yes | No | Scoped | No | No |
| 13 | `HR_INTERVIEWS` | Schedule interviews & manage feedback | Yes | No | Scoped | Panel own only | No |
| 13 | `HR_OFFER_MANAGEMENT` | Draft/approve/issue offers & convert | Yes | No | Scoped | No | Offer token only |
| 13 | `HR_PROBATION` | Manage probation records & extensions | Yes | No | Scoped | Review only | Own (`/me/probation`) |
| 13 | `HR_CONFIRMATION_APPROVAL` | Confirm / not-confirm probation | Yes | No | Scoped | No | No |
| 13 | `HR_PERFORMANCE` | Cycles, templates, goals, reviews, PIPs | Yes | No | Scoped | Team review | Own (`/me/performance`) |
| 13 | `HR_APPRAISAL` | HR review & finalize appraisals | Yes | No | Scoped | No | Ack own only |
| 13 | `HR_PROMOTION` | Create/approve/reject promotions | Yes | No | Scoped | No | Own history |
| 13 | `HR_INCREMENT` | Preview/create/approve increments | Yes | No | Scoped | No | Own history |
| 13 | `HR_TRANSFER` | Create/approve/reject/cancel transfers | Yes | No | Scoped | No | Own history |
| 14 | `HR_ASSET_MANAGEMENT` | Categories, assets, maintenance, export | Yes | No | Scoped | No | Own (`/me/assets`) |
| 14 | `HR_ASSET_ASSIGNMENT` | Assign/return/replace company assets | Yes | No | Scoped | No | Ack/issue report |
| 14 | `HR_ASSET_RECOVERY` | Damage/loss reporting & recovery tracking | Yes | No | Scoped | No | No |
| 14 | `HR_TRAINING` | Categories, programs, enroll, attendance | Yes | No | Scoped | No | Own (`/me/trainings`) |
| 14 | `HR_TRAINING_CERTIFICATES` | Issue verified completion PDF certs | Yes | No | Scoped | No | Own cert download |
| 14 | `HR_ANNOUNCEMENTS` | Draft/edit/read-status announcements | Yes | No | Scoped | No | Read/ack own |
| 14 | `HR_CIRCULAR_APPROVAL` | Approve/publish/archive circulars | Yes | No | Scoped | No | No |
| 14 | `HR_GRIEVANCES` | Manage non-confidential grievances | Yes | No | Scoped (not accused) | No | Own (`/me/grievances`) |
| 14 | `HR_CONFIDENTIAL_GRIEVANCES` | Access confidential grievance cases | Yes | No | Scoped (not accused) | **Denied** | Own only |
| 14 | `HR_DISCIPLINARY_ACTION` | Cases, notices, hearings, decisions | Yes | No | Scoped | No | Own notices/appeal |
| 15 | `HR_RESIGNATION` | View/process resignation requests | Yes | No | Scoped | No | Own (`/me/resignations`) |
| 15 | `HR_EXIT_APPROVAL` | Approve/reject resignations & complete exit | Yes | No | Scoped | No | No |
| 15 | `HR_EXIT_CLEARANCE` | Start/manage/approve exit clearances | Yes | No | Scoped | No | No |
| 15 | `HR_EXIT_INTERVIEW` | Record/view exit interviews | Yes | No | Scoped | No | No |
| 15 | `HR_FINAL_SETTLEMENT` | Create/calculate/submit F&F settlements | Yes | No | Scoped | No | Own statement |
| 15 | `HR_FINAL_SETTLEMENT_APPROVAL` | Approve/lock/record F&F payments | Yes | No | Scoped | No | No |
| 15 | `HR_RELIEVING_LETTER` | Generate relieving & experience letters | Yes | No | Scoped | No | No |
| 15 | `HR_ANALYTICS` | HR dashboard & analytics endpoints | Yes | No | Scoped | No | Own dashboard |
| 15 | `HR_REPORT_EXPORT` | Export HR analytics & master reports | Yes | No | Scoped | No | No |

## 3. Additional Confidentiality & Safety Rules
- **Grievances:** Accused user is unconditionally excluded from viewing or managing a grievance where `accusedUserId === auth.userId` (even with `HR_CONFIDENTIAL_GRIEVANCES`). Fixed NULL-handling ensures unassigned (`accusedUserId IS NULL`) rows remain visible to authorized officers.
- **Branch Transfer:** Transferring an employee does **not** auto-grant ERP permissions for the destination branch.
- **Earlier Phases (7–12):** See `ALL_HRMS_CAPABILITIES` in [`src/modules/hrms/hrms.constants.ts`](../src/modules/hrms/hrms.constants.ts) for the complete 99-capability enum.
