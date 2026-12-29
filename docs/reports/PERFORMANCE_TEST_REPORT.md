# Performance Test Report (Local Automated Baseline)

> **Important Limitation:** Measurements below are **local single-host automated test suite execution times** on Windows (Node v24.23.0, local PostgreSQL 19.0, in-memory rate limiter, local temp storage). **They are NOT production load tests, RPS benchmarks, or AWS EC2/RDS capacity claims.**

## 1. Observed Local Suite Timings

| Suite | Tests | Observed Duration |
| --- | :---: | :---: |
| Phase 13 (`npm run test:hrms-phase13`) | 146 (21 unit + 125 integration) | 11.23 s |
| Phase 14 (`npm run test:hrms-phase14`) | 143 (25 unit + 118 integration) | 14.49 s |
| Phase 15 (`npm run test:hrms-phase15`) | 162 (25 unit + 137 integration) | 15.50 s |
| Phase 16 E2E (`npm run test:hrms-e2e`) | 100 cross-phase integration | 11.94 s |

*(Full regression suite timing from `npm run test:hrms-all` will be recorded in `PHASE16_FINAL_AUDIT_REPORT.md` and `HRMS_TEST_RESULTS.json` once run.)*

## 2. Scalability Design Verified Statically
- Pagination enforced on list endpoints (`PAGINATION_DEFAULTS`).
- Batch limits enforced on payroll calculation, payslip generation, exports, and background jobs.
- Multi-worker cron coordination via PostgreSQL `scheduled_job_locks` prevents duplicate job execution across EC2 instances.
- Shared PostgreSQL rate-limit store enforced for production (`RATE_LIMIT_STORE=postgres`).
- Connection pool ceiling configurable via `DATABASE_POOL_MAX`.

## 3. Required Pre-Production Testing
Before production launch, run dedicated k6/Artillery load tests against **staging EC2 + RDS + S3** covering:
- Attendance check-in/out bursts (morning/evening shift changeovers).
- Concurrent payroll calculation & payslip PDF bulk generation.
- Public career page traffic spikes & resume uploads.
- HR analytics dashboard queries on realistic row volumes (10k+ attendance rows/month/branch).
