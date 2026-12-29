# Dependency Security Audit Report

**Source:** `npm audit --json` (read-only; `--force` was **NOT** executed, and no unverified major-version upgrades were applied).  
**Summary:** **7 total findings** (`0` critical, `6` high, `1` moderate, `0` low) — identical for full tree and `--omit=dev`.

## 1. Detailed Advisory Breakdown

| # | Affected Package | Severity | Direct? | Vulnerable Range | Advisory / CWE | Dependency Chain | Runtime Exposure Assessment | Available Fix | Breaking Change Risk |
| --- | --- | :---: | :---: | --- | --- | --- | --- | --- | --- |
| 1 | `effect` | High | No | `<=3.22.0` | ReDoS in `Schema.TemplateLiteral` regex (`GHSA-7589-6fvf-x4pw`, `CWE-1333`) | `prisma` → `@prisma/config` → `effect` | **Low** — CLI/config-time only; not exposed on HTTP request paths | `prisma@8.0.1` | **HIGH** (Prisma 7→8 major upgrade) |
| 2 | `@prisma/config` | High | No | `>=6.13.0-dev.1` | Propagates `effect` | `prisma` → `@prisma/config` | **Low** — CLI/config-time only | `prisma@8.0.1` | **HIGH** (Prisma 7→8 major upgrade) |
| 3 | `mysql2` | High | No | `<=3.24.6` | SQLi under MySQL `NO_BACKSLASH_ESCAPES` mode (`GHSA-f763-mv98-7rv9`, `CWE-89`) | `prisma` → `mysql2` | **None** — app exclusively uses PostgreSQL (`@prisma/adapter-pg`) | `prisma@8.0.1` | **HIGH** (Prisma 7→8 major upgrade) |
| 4 | `prisma` | High | **Yes** | `6.13.0-dev.1 - 7.11.0-dev.18` | Propagates `@prisma/config` + `mysql2` | direct dep | **Low** — CLI tool (`prisma` vs runtime `@prisma/client`) | `prisma@8.0.1` | **HIGH** (Prisma 7→8 major upgrade) |
| 5 | `unzipper` | High | No | `<=0.12.4` | Zip Slip arbitrary file write (`GHSA-2756-j7rr-9464`, `CWE-22`) | `exceljs` → `unzipper` | **Medium if untrusted XLSX imported** — currently used primarily for server-generated XLSX exports & validated admin imports (`payment/leave/holiday` imports) | Downgrade `exceljs@1.7.0` | **HIGH** (breaking downgrade — do NOT apply) |
| 6 | `uuid` | Moderate | No | `<11.1.1` | Buffer bounds check in v3/v5/v6 when `buf` passed (`GHSA-w5hq-g745-h8pq`, `CWE-787/1285`) | `exceljs` → `uuid` | **Low** — internal `exceljs` usage; app uses `node:crypto.randomUUID()` | Downgrade `exceljs@1.7.0` | **HIGH** (breaking downgrade — do NOT apply) |
| 7 | `exceljs` | High | **Yes** | `>=1.8.0` | Propagates `unzipper` + `uuid` | direct dep | **Medium** — see #5/#6 | Downgrade `exceljs@1.7.0` | **HIGH** (breaking downgrade — do NOT apply) |

## 2. Recommended Remediation Plan
1. **Do NOT run `npm audit fix --force`.**
2. **Prisma chain (`#1–#4`):** Move `prisma` CLI from `dependencies` to `devDependencies` (not needed by runtime `node dist/server.js`), and track Prisma 7.11+/8.x patch compatibility in a dedicated upgrade branch verified against all 1,577 tests.
3. **ExcelJS chain (`#5–#7`):** Track upstream `exceljs` release bumping `unzipper >= 0.12.5` and `uuid >= 11.1.1`, or evaluate `overrides` once tested against all XLSX import/export tests. Mitigate import risk by enforcing upload size limits, authorized-only import endpoints, and never extracting raw ZIP entries to disk.
