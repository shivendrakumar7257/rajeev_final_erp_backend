# Phase 23 — Patient Portal Test Report

- Unit tests (`tests/unit/patient-portal.test.ts`): **3/3 PASSED** (cross-audience token rejection between Staff & Portal JWTs, opaque hashed refresh token generation, family authorization scopes).
- PostgreSQL Integration & E2E tests (`tests/integration/laboratory-portal-e2e.integration.test.ts`): **4/4 PASSED** (verified staff JWT rejected on portal `401`, portal JWT rejected on staff `401`, shared-phone unlinked child denied `403`, dashboard returns only released current v2 report, superseded v1 returns `404`, v2 downloads with `Cache-Control: private, no-store`, ID card PDF returns valid PDF, unified `/auth/workspaces` resolves `LABORATORY` + `EMPLOYEE_SELF_SERVICE`).
