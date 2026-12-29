# EC2 Cron Job Master Documentation

All scheduled background tasks use `scheduled_job_locks` in PostgreSQL to prevent overlapping execution across multi-worker PM2 / EC2 hosts. No job automatically approves payroll, loans, or real money transfers.

## Verified Existing npm Commands (Phases 8–12)

| # | Command | Classification | Frequency | IST / UTC |
| ---: | --- | --- | --- | --- |
| 1 | `npm run hrms:process-document-reminders` | `AUTOMATIC_SCHEDULE` | Daily | 09:00 IST / 03:30 UTC |
| 2 | `npm run hrms:finalize-attendance` | `AUTOMATIC_SCHEDULE` | Daily | 02:00 IST / 20:30 UTC |
| 3 | `npm run hrms:process-leave-accruals` | `AUTOMATIC_SCHEDULE` | Monthly (1st) | 01:00 IST / 19:30 UTC |
| 4 | `npm run hrms:expire-leave-credits` | `AUTOMATIC_SCHEDULE` | Daily | 00:30 IST / 19:00 UTC |
| 5 | `npm run hrms:process-leave-year-close` | `PERIOD_END_CONTROLLED` | Year-end manual | Authorized only |
| 6 | `npm run hrms:process-overtime` | `AUTOMATIC_SCHEDULE` | Daily | 03:00 IST / 21:30 UTC |
| 7 | `npm run hrms:process-approval-reminders` | `AUTOMATIC_SCHEDULE` | Hourly | `:15` UTC |
| 8 | `npm run hrms:reconcile-attendance` | `AUTOMATIC_SCHEDULE` | Daily | 04:00 IST / 22:30 UTC |
| 9 | `npm run hrms:validate-payroll` | `MANUAL_AUTHORIZED` | Pre-payroll | Authorized only |
| 10 | `npm run hrms:process-payroll-jobs` | `AUTOMATIC_SCHEDULE` | Every 15 min | `*/15 * * * *` |
| 11 | `npm run hrms:generate-payslips` | `EVENT_DRIVEN` | Post-lock | Authorized only |
| 12 | `npm run hrms:process-payroll-notifications` | `AUTOMATIC_SCHEDULE` | Every 30 min | `*/30 * * * *` |
| 13 | `npm run hrms:reconcile-payroll-payments` | `AUTOMATIC_SCHEDULE` | Daily | 10:30 IST / 05:00 UTC |
| 14 | `npm run hrms:prepare-loan-recoveries` | `PERIOD_END_CONTROLLED` | Monthly pre-payroll | Authorized only |
| 15 | `npm run hrms:prepare-reimbursements` | `PERIOD_END_CONTROLLED` | Monthly pre-payroll | Authorized only |
| 16 | `npm run hrms:process-bonus-eligibility` | `MANUAL_AUTHORIZED` | Cycle-based | Authorized only |
| 17 | `npm run hrms:prepare-statutory-inputs` | `PERIOD_END_CONTROLLED` | Monthly pre-payroll | Authorized only |
| 18 | `npm run hrms:process-compliance-reminders` | `AUTOMATIC_SCHEDULE` | Daily | 09:30 IST / 04:00 UTC |
| 19 | `npm run hrms:reconcile-financial-inputs` | `AUTOMATIC_SCHEDULE` | Daily | 06:00 IST / 00:30 UTC |

## Phase 13–15 Background Service Methods (`scheduled_job_locks` Protected)
- `phase13JobsService.processOfferExpiries({ dryRun })`
- `phase13JobsService.processProbationReminders({ dryRun })`
- `phase13JobsService.processInterviewReminders({ dryRun })`
- `phase13JobsService.processScheduledGrowthActions({ dryRun })`
- `phase14JobsService.processAssetWarrantyReminders({ dryRun })`
- `phase14JobsService.processTrainingCertificateExpiries({ dryRun })`
- `phase14JobsService.processScheduledAnnouncements({ dryRun })`
- `phase14JobsService.processGrievanceEscalationReminders({ dryRun })`
- `phase15JobsService.processNoticePeriodReminders({ dryRun })`
- `phase15JobsService.processSettlementReminders({ dryRun })`

## Staging & Rollback Notes
- Validate every job with `-- --dry-run` on staging before enabling crontab.
- Rotate `/var/log/rajeev-erp/cron/*.log` using `logrotate` (daily, 14–30 days retention).
- Non-zero exits indicate lock failures or DB errors and should trigger CloudWatch alarms / SNS alerts.
