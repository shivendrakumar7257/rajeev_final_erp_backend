# Complete EC2 Ubuntu Cron Jobs Audit & Template

**Scope:** All **29** PostgreSQL-locked background job operations verified across Phases 8–15 (**19** CLI-wrapped in `src/scripts/` + `package.json`, and **10** Phase 13–15 service methods awaiting CLI wrapper scripts).  
**Excluded (Utility Only):** `generate-phase8-samples.ts`, `generate-phase11-samples.ts`, `generate-phase12-samples.ts`, `scripts/generate-final-samples.ts`.  
**Safety Guarantee:** **NONE** of these jobs auto-approve salaries, auto-disburse payments, auto-approve settlements, auto-terminate employees on probation expiry, or auto-promote/deduct money.

## 1. CLI-Ready Scheduled Jobs (19 Verified `npm run` Commands)

All 19 underlying services acquire a row lock in `scheduled_job_locks` — preventing duplicate execution across **multiple PM2 workers and multiple EC2 instances**.

| # | Command (`npm run ...`) | Phase | Purpose | CLI Args | Key Env Vars | Freq | IST | UTC | Classification | Unattended? |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | :---: |
| 1 | `hrms:process-document-reminders` | P8 | Employee doc expiry reminders | none | `HRMS_DOCUMENT_REMINDER_DAYS`, `HRMS_REMINDER_TIMEZONE`, `SMTP_*` | Daily | 09:00 | 03:30 | `AUTOMATIC_SCHEDULE` | Yes |
| 2 | `hrms:finalize-attendance` | P9 | Finalize closed daily attendance | none | `ATTENDANCE_FINALIZATION_BATCH_SIZE`, `HRMS_REMINDER_TIMEZONE` | Daily | 02:00 | 20:30 (prev) | `AUTOMATIC_SCHEDULE` | Yes |
| 3 | `hrms:process-leave-accruals` | P10 | Monthly leave credit accruals | `--dry-run` opt | `HRMS_LEAVE_JOB_BATCH_SIZE`, `HRMS_REMINDER_TIMEZONE` | Monthly (1st) | 01:00 | 19:30 (last) | `AUTOMATIC_SCHEDULE` | Yes |
| 4 | `hrms:expire-leave-credits` | P10 | Expire lapsed leave credits | `--dry-run` opt | `HRMS_LEAVE_JOB_BATCH_SIZE` | Daily | 00:30 | 19:00 (prev) | `AUTOMATIC_SCHEDULE` | Yes |
| 5 | `hrms:process-leave-year-close` | P10 | Annual carry-forward / lapse | `--dry-run` opt | `HRMS_LEAVE_JOB_BATCH_SIZE` | Annual | Manual | Manual | `PERIOD_END_CONTROLLED` | **No** |
| 6 | `hrms:process-overtime` | P10 | Aggregate eligible OT records | none | `HRMS_REMINDER_TIMEZONE` | Daily | 03:00 | 21:30 (prev) | `AUTOMATIC_SCHEDULE` | Yes |
| 7 | `hrms:process-approval-reminders` | P10 | Pending approval nudges | none | `HRMS_APPROVAL_REMINDER_BATCH_SIZE`, `SMTP_*` | Hourly | :15 | :15 | `AUTOMATIC_SCHEDULE` | Yes |
| 8 | `hrms:reconcile-attendance` | P10 | Detect attendance anomalies | none | `HRMS_RECONCILIATION_BATCH_SIZE` | Daily | 04:00 | 22:30 (prev) | `AUTOMATIC_SCHEDULE` | Yes |
| 9 | `hrms:validate-payroll` | P11 | Pre-payroll readiness check | `--dry-run` opt | `PAYROLL_JOB_BATCH_SIZE` | Pre-payroll | Manual | Manual | `MANUAL_AUTHORIZED` | **No** |
| 10 | `hrms:process-payroll-jobs` | P11 | Async queued payroll exports/jobs | `--dry-run` opt | `PAYROLL_JOB_BATCH_SIZE`, `STORAGE_PROVIDER`, `AWS_*` | Every 15m | Continuous | `*/15 * * * *` | `AUTOMATIC_SCHEDULE` | Yes |
| 11 | `hrms:generate-payslips` | P11 | Bulk payslip PDFs post-lock | `--dry-run` opt | `PAYSLIP_BULK_BATCH_SIZE`, `STORAGE_PROVIDER`, `AWS_*` | Post-lock | Manual | Manual | `EVENT_DRIVEN` | **No** |
| 12 | `hrms:process-payroll-notifications` | P11 | Send queued payslip emails | `--dry-run` opt | `PAYSLIP_NOTIFICATION_BATCH_SIZE`, `SMTP_*` | Every 30m | Continuous | `*/30 * * * *` | `AUTOMATIC_SCHEDULE` | Yes |
| 13 | `hrms:reconcile-payroll-payments` | P11 | Reconcile payment ledger state | `--dry-run` opt | `PAYROLL_JOB_BATCH_SIZE` | Daily | 10:30 | 05:00 | `AUTOMATIC_SCHEDULE` | Yes |
| 14 | `hrms:prepare-loan-recoveries` | P12 | Stage due EMI external inputs | `--dry-run` opt | `HRMS_FINANCIAL_JOB_BATCH_SIZE` | Monthly | Manual | Manual | `PERIOD_END_CONTROLLED` | **No** |
| 15 | `hrms:prepare-reimbursements` | P12 | Stage approved expense inputs | `--dry-run` opt | `HRMS_FINANCIAL_JOB_BATCH_SIZE` | Monthly | Manual | Manual | `PERIOD_END_CONTROLLED` | **No** |
| 16 | `hrms:process-bonus-eligibility` | P12 | Evaluate bonus eligibility list | `--dry-run` opt | `HRMS_FINANCIAL_JOB_BATCH_SIZE` | Cycle-based | Manual | Manual | `MANUAL_AUTHORIZED` | **No** |
| 17 | `hrms:prepare-statutory-inputs` | P12 | Stage statutory inputs (needs signed-off rates!) | `--dry-run` opt | `HRMS_FINANCIAL_JOB_BATCH_SIZE`, `STATUTORY_*` | Monthly | Manual | Manual | `PERIOD_END_CONTROLLED` | **No** |
| 18 | `hrms:process-compliance-reminders` | P12 | Compliance calendar deadline alerts | `--dry-run` opt | `HRMS_COMPLIANCE_REMINDER_DAYS`, `SMTP_*` | Daily | 09:30 | 04:00 | `AUTOMATIC_SCHEDULE` | Yes |
| 19 | `hrms:reconcile-financial-inputs` | P12 | Reconcile P12 external inputs vs payroll | `--dry-run` opt | `HRMS_FINANCIAL_JOB_BATCH_SIZE` | Daily | 06:00 | 00:30 | `AUTOMATIC_SCHEDULE` | Yes |

## 2. Phase 13–15 Job Services (10 Locked Methods — **CLI Wrappers Pending**)

These 10 methods are implemented and lock-protected via `runWithJobLock(...)`, **but do NOT yet have standalone `src/scripts/*.ts` CLI entrypoints or `package.json` `hrms:*` commands.** They cannot be scheduled via cron until thin CLI wrappers are added.

| # | Service & Method | Lock Key | Phase | Auto-Mutates Money / Terminates? | Recommended Freq |
| --- | --- | --- | --- | :---: | --- |
| 20 | `phase13JobsService.processOfferExpiries()` | `phase13:process-offer-expiries` | P13 | No (expires lapsed `ISSUED` offers) | Hourly / Daily |
| 21 | `phase13JobsService.processProbationReminders()` | `phase13:process-probation-reminders` | P13 | No (marks overdue `REVIEW_DUE`, never terminates) | Daily 09:00 IST |
| 22 | `phase13JobsService.processInterviewReminders()` | `phase13:process-interview-reminders` | P13 | No (count/reminder only) | Hourly |
| 23 | `phase13JobsService.processScheduledGrowthActions()` | `phase13:process-scheduled-growth` | P13 | No (applies scheduled promo/transfer; increments remain pending payroll revision) | Daily 00:15 IST |
| 24 | `phase14JobsService.processAssetWarrantyReminders()` | `phase14:asset-warranty-reminders` | P14 | No (read-only count/alert) | Daily 09:15 IST |
| 25 | `phase14JobsService.processTrainingCertificateExpiries()` | `phase14:training-cert-expiries` | P14 | No (read-only count/alert) | Daily 09:20 IST |
| 26 | `phase14JobsService.processScheduledAnnouncements()` | `phase14:scheduled-announcements` | P14 | No (publishes due / expires past announcements) | Every 15m |
| 27 | `phase14JobsService.processGrievanceEscalationReminders()` | `phase14:grievance-escalation-reminders` | P14 | No (count/alert only) | Daily 09:45 IST |
| 28 | `phase15JobsService.processNoticePeriodReminders()` | `phase15:notice-period-reminders` | P15 | No (count/alert only) | Daily 09:10 IST |
| 29 | `phase15JobsService.processSettlementReminders()` | `phase15:settlement-reminders` | P15 | No (count/alert only; never approves/pays) | Daily 10:00 IST |

## 3. Execution Order, Locking, Retries & Recovery
- **Execution Order (daily UTC):** `19:00` expire leave credits → `19:30` (month-end for 1st IST) leave accruals → `20:30` finalize attendance → `21:30` process overtime → `22:30` reconcile attendance → `00:30` reconcile financial inputs → `03:30` document reminders → `04:00` compliance reminders → `05:00` reconcile payroll payments → continuous `*/15` payroll jobs & `*/30` payroll notifications.
- **Multi-Worker / Multi-EC2 Protection:** Every job uses PostgreSQL `scheduled_job_locks` (`runWithJobLock` / `acquireJobLock`) with TTL expiry. Run cron on **one designated EC2 scheduler host** (or ASG leader) — never inside PM2 cluster workers.
- **Missed Execution Recovery:** Jobs are idempotent; re-running a missed job safely picks up pending rows. Pair with CloudWatch/log alerts on non-zero exit codes in `/var/log/rajeev-erp/cron/*.log`.
- **Logging:** [`deploy/cron/run-job.sh`](../../deploy/cron/run-job.sh) writes UTC start/success/failure lines to independent per-job log files (`/var/log/rajeev-erp/cron/<script>.log`). Configure `logrotate` (daily, 30 days, compressed).

## 4. EC2 Ubuntu Crontab Template (Review Only — NOT Installed)
See [`deploy/cron/rajeev-erp.crontab.example`](../../deploy/cron/rajeev-erp.crontab.example) and [`deploy/cron/run-job.sh`](../../deploy/cron/run-job.sh). Before installing on staging EC2:
- Verify exact Node/npm path (`which node npm`), `PROJECT_DIR=/opt/rajeev_final_erp_backend`, and `.env` permissions (`0600`).
- Note that `run-job.sh` uses `npm run <script>` (which invokes `tsx` on `src/scripts/*.ts`). Confirm devDependencies are present or compile `src/scripts/*.ts` into `dist/` if running production without `tsx`.
