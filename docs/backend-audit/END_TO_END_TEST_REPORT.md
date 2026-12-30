# End-to-End Test Execution Report

| Suite | Command | Executed | Passed | Failed | Skipped |
|---|---|---|---|---|---|
| Unit Regression (Phases 1–23) | `npm run test:unit` | 293 | 293 | 0 | 0 |
| Phase 22/23/25 E2E Integration | `npx vitest run tests/integration/laboratory-portal-e2e.integration.test.ts` | 4 | 4 | 0 | 0 |
| Phase 18–21 Clinical E2E Regression | `npx vitest run tests/integration/clinical-phases-e2e.integration.test.ts` | 11 | 11 | 0 | 0 |
| Production Build | `NODE_OPTIONS=--max-old-space-size=8192 npm run build` | 1 | 1 | 0 | 0 |

Not executed in this run: Full Phases 1–17 PostgreSQL integration files (`npm run test:integration` — requires isolated test DB cleanup/sequencing for legacy suites; not counted as passed).
