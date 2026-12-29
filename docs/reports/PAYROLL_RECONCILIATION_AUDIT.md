# Payroll & Financial Reconciliation Audit

## 1. Arithmetic & Integrity Controls
- All salary calculations, payroll runs, loan EMIs, reimbursements, bonuses/incentives, statutory computations, and F&F settlements use `Prisma.Decimal` (exact decimal arithmetic, zero JS float math for persisted money).
- Payroll runs support explicit lifecycle locking (`LOCKED`/`PAID`); locked historical runs are never mutated retroactively by promotions, increments, or transfers.
- External payroll inputs (loans, advances, reimbursements, approved bonuses/incentives) integrate cleanly via controlled prepare/reconcile services.
- F&F settlements enforce explicit lifecycle transitions (`DRAFT`/`CALCULATED` → `SUBMITTED` → `APPROVED` → `LOCKED` → `PARTIALLY_PAID`/`PAID`) with idempotent payment keys (`idempotencyKey`).

## 2. Anti-Auto-Deduction & Maker-Checker Guardrails
- No automatic salary deduction on asset damage/loss (`Phase 14`).
- No automatic salary deduction on exit clearance discrepancies (`Phase 15`).
- No automatic salary assignment from unapproved candidate salary expectations (`Phase 13`).
- No automatic bonus/incentive payout from performance review scores (`Phase 13`).

## 3. Statutory Compliance Status (`BLOCKED_BY_CONFIGURATION`)
- The **software framework** for EPF, ESI, Professional Tax, LWF, TDS slabs, Gratuity, and Statutory Bonus is implemented and verified with **synthetic** test rates.
- **No live legal/statutory rate tables are hardcoded or certified.** Live payroll processing **must not** begin until licensed Indian labor/tax counsel and Payroll Finance approve and configure current FY rates, state PT slabs, wage ceilings, and bank export formats.
