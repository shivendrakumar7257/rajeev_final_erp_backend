# Test Database Safety Audit Report

## 1. Static Audit of All 16 Integration Test Files

| Check | Result | Details |
| --- | :---: | --- |
| Fallback from `TEST_DATABASE_URL` to `DATABASE_URL` | **0 files (PASS)** | `tests/setup.ts` fails closed; unit tests receive unroutable `postgresql://test_guard:disabled@127.0.0.1:1/unit_test_no_db_access_test?schema=public`. |
| Static runtime imports of `env`/`database`/`logger`/security utils before guard | **0 files (PASS)** | Converted remaining static imports in `hrms-payroll.integration.test.ts` and `hrms-phase12.integration.test.ts` to dynamic imports inside `beforeAll`. |
| Runtime guard in `src/config/database.ts` | **PASS** | Refuses to open pool to `rajeev_final_erp_backend`, `postgres`, or any DB not matching `/(^|_)test($|_)/i` when `NODE_ENV=test`. |
| Raw `DROP` or `DELETE FROM` SQL | **0 files (PASS)** | None present. |
| Files executing `TRUNCATE` | **7 files** | **4** (`hrms-e2e`, `hrms-phase13`, `hrms-phase14`, `hrms-phase15`) use `assertConnectedToTestDatabase(...)`; **3** (`hrms-attendance`, `hrms-payroll`, `hrms-phase12`) use inline `SELECT current_database()` checks. Recommend migrating those 3 to `assertConnectedToTestDatabase(...)` for consistency. |
| Dedicated non-superuser test DB role | **FAIL (Action Needed)** | Local `rajeev_final_erp_backend_test` currently connects as PostgreSQL superuser `postgres`. |

## 2. Recommended Least-Privilege Test Role Script (For Review Only — NOT Executed)

Run manually as PostgreSQL admin on a **disposable test instance/container** (never grant access to dev or prod):

```sql
-- Create dedicated restricted test role (no superuser, no createdb, no createrole)
CREATE ROLE erp_test_runner WITH LOGIN PASSWORD 'REPLACE_WITH_LOCAL_TEST_PASSWORD'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION;

-- Strictly revoke access to development and production databases
REVOKE ALL ON DATABASE "Rajeev_final_erp_backend" FROM erp_test_runner;
REVOKE ALL ON DATABASE postgres FROM erp_test_runner;

-- Grant access ONLY to the isolated test database
GRANT CONNECT, TEMPORARY ON DATABASE "rajeev_final_erp_backend_test" TO erp_test_runner;

\c rajeev_final_erp_backend_test
GRANT USAGE ON SCHEMA public TO erp_test_runner;
GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE ON ALL TABLES IN SCHEMA public TO erp_test_runner;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO erp_test_runner;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE ON TABLES TO erp_test_runner;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO erp_test_runner;
```

> Note: Keep migrations run under a separate `erp_test_migrator` role so `erp_test_runner` cannot run arbitrary DDL. Do **not** execute destructive tests using `postgres` superuser in CI/staging.
