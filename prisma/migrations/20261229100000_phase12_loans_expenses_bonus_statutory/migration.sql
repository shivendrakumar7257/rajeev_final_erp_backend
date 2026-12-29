-- CreateEnum
CREATE TYPE "LoanCategory" AS ENUM ('EMPLOYEE_LOAN', 'SALARY_ADVANCE');

-- CreateEnum
CREATE TYPE "LoanInterestMethod" AS ENUM ('ZERO_INTEREST', 'FLAT_INTEREST', 'REDUCING_BALANCE');

-- CreateEnum
CREATE TYPE "LoanPolicyVersionStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'SCHEDULED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "LoanStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'CANCELLED', 'AWAITING_DISBURSEMENT', 'ACTIVE', 'PARTIALLY_REPAID', 'RESTRUCTURED', 'CLOSED');

-- CreateEnum
CREATE TYPE "LoanInstallmentStatus" AS ENUM ('DUE', 'RESERVED_FOR_PAYROLL', 'INCLUDED_IN_LOCKED_PAYROLL', 'RECOVERED', 'PARTIALLY_RECOVERED', 'DEFERRED', 'REVERSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "LoanLedgerEntryType" AS ENUM ('DISBURSEMENT', 'REPAYMENT_DIRECT', 'REPAYMENT_PAYROLL', 'REPAYMENT_REVERSAL', 'ADJUSTMENT_DEBIT', 'ADJUSTMENT_CREDIT', 'RESTRUCTURE', 'DEFERRED_CARRY', 'SETTLEMENT_CLOSURE');

-- CreateEnum
CREATE TYPE "ExpenseReimbursementMethod" AS ENUM ('THROUGH_PAYROLL', 'SEPARATE_PAYMENT');

-- CreateEnum
CREATE TYPE "ExpensePolicyVersionStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'SCHEDULED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "ExpenseClaimStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'CHANGES_REQUESTED', 'PARTIALLY_APPROVED', 'APPROVED', 'REJECTED', 'WITHDRAWN', 'PAYMENT_PENDING', 'PARTIALLY_REIMBURSED', 'REIMBURSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ExpenseItemStatus" AS ENUM ('PENDING', 'APPROVED', 'PARTIALLY_APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "ExpenseLedgerEntryType" AS ENUM ('CLAIM_SUBMITTED', 'CLAIM_APPROVED', 'CLAIM_REJECTED', 'REIMBURSEMENT_PAYROLL', 'REIMBURSEMENT_SEPARATE', 'REIMBURSEMENT_REVERSED');

-- CreateEnum
CREATE TYPE "ExpenseBudgetReservationStatus" AS ENUM ('RESERVED', 'PARTIALLY_RELEASED', 'RELEASED', 'CONSUMED');

-- CreateEnum
CREATE TYPE "AwardCategory" AS ENUM ('DISCRETIONARY_BONUS', 'INCENTIVE', 'STATUTORY_BONUS', 'ADDITIONAL_DUTY_INCENTIVE', 'NIGHT_DUTY_INCENTIVE', 'MANUAL_AWARD');

-- CreateEnum
CREATE TYPE "BonusCalculationMethod" AS ENUM ('FIXED', 'PERCENTAGE_OF_COMPONENT', 'PERCENTAGE_OF_ELIGIBLE_EARNINGS', 'PER_ELIGIBLE_SHIFT', 'PER_ELIGIBLE_DAY', 'TARGET_SLAB', 'MANUAL_APPROVED_AMOUNT');

-- CreateEnum
CREATE TYPE "BonusPolicyVersionStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'SCHEDULED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "BonusAwardStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "BonusSettlementStatus" AS ENUM ('PENDING', 'RESERVED_FOR_PAYROLL', 'INCLUDED_IN_LOCKED_PAYROLL', 'SETTLED', 'REVERSED', 'ADJUSTMENT_REQUIRED');

-- CreateEnum
CREATE TYPE "IncentiveMetricStatus" AS ENUM ('UNVERIFIED', 'VERIFIED', 'REJECTED', 'CONSUMED');

-- CreateEnum
CREATE TYPE "StatutorySchemeType" AS ENUM ('EPF', 'EPS', 'EDLI', 'ESI', 'TDS', 'PROFESSIONAL_TAX', 'LABOUR_WELFARE_FUND', 'STATUTORY_BONUS', 'GRATUITY');

-- CreateEnum
CREATE TYPE "StatutoryRuleStatus" AS ENUM ('DRAFT', 'UNDER_REVIEW', 'VERIFIED', 'APPROVED', 'PUBLISHED', 'SUPERSEDED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "StatutoryVerificationState" AS ENUM ('UNVERIFIED', 'VERIFIED', 'SYNTHETIC_TEST_ONLY');

-- CreateEnum
CREATE TYPE "StatutoryWageComponentTreatment" AS ENUM ('INCLUDED', 'EXCLUDED', 'LIMITED_EXCLUSION', 'CONDITIONAL_INCLUSION', 'EMPLOYER_ONLY', 'TAXABLE_BENEFIT', 'NON_CASH_BENEFIT');

-- CreateEnum
CREATE TYPE "TaxRegimeType" AS ENUM ('NEW_REGIME', 'OLD_REGIME');

-- CreateEnum
CREATE TYPE "TaxDeclarationStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'CHANGES_REQUESTED', 'PARTIALLY_APPROVED', 'APPROVED', 'REJECTED', 'LOCKED');

-- CreateEnum
CREATE TYPE "ComplianceFrequency" AS ENUM ('MONTHLY', 'HALF_YEARLY', 'ANNUAL', 'EVENT_BASED');

-- CreateEnum
CREATE TYPE "ComplianceObligationStatus" AS ENUM ('UPCOMING', 'DUE', 'OVERDUE', 'PARTIALLY_PAID', 'PAYMENT_RECORDED', 'FILED', 'COMPLETED', 'NOT_APPLICABLE', 'REQUIRES_REVIEW');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ApprovalRequestType" ADD VALUE 'EMPLOYEE_LOAN';
ALTER TYPE "ApprovalRequestType" ADD VALUE 'SALARY_ADVANCE';
ALTER TYPE "ApprovalRequestType" ADD VALUE 'LOAN_DISBURSEMENT';
ALTER TYPE "ApprovalRequestType" ADD VALUE 'LOAN_RESTRUCTURE';
ALTER TYPE "ApprovalRequestType" ADD VALUE 'LOAN_ADJUSTMENT';
ALTER TYPE "ApprovalRequestType" ADD VALUE 'EXPENSE_CLAIM';
ALTER TYPE "ApprovalRequestType" ADD VALUE 'REIMBURSEMENT';
ALTER TYPE "ApprovalRequestType" ADD VALUE 'BONUS_AWARD';
ALTER TYPE "ApprovalRequestType" ADD VALUE 'INCENTIVE_AWARD';
ALTER TYPE "ApprovalRequestType" ADD VALUE 'STATUTORY_RULE';
ALTER TYPE "ApprovalRequestType" ADD VALUE 'TAX_DECLARATION';
ALTER TYPE "ApprovalRequestType" ADD VALUE 'STATUTORY_ADJUSTMENT';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'LOAN_TYPE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'LOAN_TYPE_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'LOAN_TYPE_STATUS_CHANGED';
ALTER TYPE "AuditAction" ADD VALUE 'LOAN_POLICY_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'LOAN_POLICY_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'LOAN_POLICY_VERSION_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'LOAN_POLICY_PUBLISHED';
ALTER TYPE "AuditAction" ADD VALUE 'LOAN_APPLICATION_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'LOAN_APPLICATION_WITHDRAWN';
ALTER TYPE "AuditAction" ADD VALUE 'LOAN_APPROVED';
ALTER TYPE "AuditAction" ADD VALUE 'LOAN_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE 'LOAN_DISBURSED';
ALTER TYPE "AuditAction" ADD VALUE 'LOAN_REPAYMENT_RECORDED';
ALTER TYPE "AuditAction" ADD VALUE 'LOAN_REPAYMENT_REVERSED';
ALTER TYPE "AuditAction" ADD VALUE 'LOAN_RESTRUCTURED';
ALTER TYPE "AuditAction" ADD VALUE 'LOAN_ADJUSTED';
ALTER TYPE "AuditAction" ADD VALUE 'LOAN_CLOSED';
ALTER TYPE "AuditAction" ADD VALUE 'LOAN_ATTACHMENT_VIEWED';
ALTER TYPE "AuditAction" ADD VALUE 'EXPENSE_CATEGORY_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'EXPENSE_CATEGORY_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'EXPENSE_CATEGORY_STATUS_CHANGED';
ALTER TYPE "AuditAction" ADD VALUE 'EXPENSE_POLICY_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'EXPENSE_POLICY_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'EXPENSE_POLICY_VERSION_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'EXPENSE_POLICY_PUBLISHED';
ALTER TYPE "AuditAction" ADD VALUE 'EXPENSE_CLAIM_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'EXPENSE_CLAIM_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'EXPENSE_CLAIM_SUBMITTED';
ALTER TYPE "AuditAction" ADD VALUE 'EXPENSE_CLAIM_RESUBMITTED';
ALTER TYPE "AuditAction" ADD VALUE 'EXPENSE_CLAIM_WITHDRAWN';
ALTER TYPE "AuditAction" ADD VALUE 'EXPENSE_CLAIM_APPROVED';
ALTER TYPE "AuditAction" ADD VALUE 'EXPENSE_CLAIM_PARTIALLY_APPROVED';
ALTER TYPE "AuditAction" ADD VALUE 'EXPENSE_CLAIM_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE 'EXPENSE_CLAIM_CHANGES_REQUESTED';
ALTER TYPE "AuditAction" ADD VALUE 'EXPENSE_ATTACHMENT_UPLOADED';
ALTER TYPE "AuditAction" ADD VALUE 'EXPENSE_ATTACHMENT_VIEWED';
ALTER TYPE "AuditAction" ADD VALUE 'REIMBURSEMENT_RECORDED';
ALTER TYPE "AuditAction" ADD VALUE 'REIMBURSEMENT_REVERSED';
ALTER TYPE "AuditAction" ADD VALUE 'BONUS_TYPE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'BONUS_TYPE_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'BONUS_TYPE_STATUS_CHANGED';
ALTER TYPE "AuditAction" ADD VALUE 'BONUS_POLICY_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'BONUS_POLICY_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'BONUS_POLICY_VERSION_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'BONUS_POLICY_PUBLISHED';
ALTER TYPE "AuditAction" ADD VALUE 'INCENTIVE_METRIC_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'INCENTIVE_METRIC_IMPORTED';
ALTER TYPE "AuditAction" ADD VALUE 'BONUS_AWARD_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'BONUS_AWARD_SUBMITTED';
ALTER TYPE "AuditAction" ADD VALUE 'BONUS_AWARD_APPROVED';
ALTER TYPE "AuditAction" ADD VALUE 'BONUS_AWARD_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE 'BONUS_AWARD_CANCELLED';
ALTER TYPE "AuditAction" ADD VALUE 'BONUS_AWARD_ADJUSTED';
ALTER TYPE "AuditAction" ADD VALUE 'STATUTORY_SCHEME_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'STATUTORY_RULE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'STATUTORY_RULE_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'STATUTORY_RULE_VERIFIED';
ALTER TYPE "AuditAction" ADD VALUE 'STATUTORY_RULE_APPROVED';
ALTER TYPE "AuditAction" ADD VALUE 'STATUTORY_RULE_PUBLISHED';
ALTER TYPE "AuditAction" ADD VALUE 'ESTABLISHMENT_REGISTRATION_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'ESTABLISHMENT_REGISTRATION_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_STATUTORY_PROFILE_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'TAX_DECLARATION_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'TAX_DECLARATION_SUBMITTED';
ALTER TYPE "AuditAction" ADD VALUE 'TAX_DECLARATION_APPROVED';
ALTER TYPE "AuditAction" ADD VALUE 'TAX_DECLARATION_PARTIALLY_APPROVED';
ALTER TYPE "AuditAction" ADD VALUE 'TAX_DECLARATION_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE 'TAX_DECLARATION_CHANGES_REQUESTED';
ALTER TYPE "AuditAction" ADD VALUE 'TAX_PROOF_UPLOADED';
ALTER TYPE "AuditAction" ADD VALUE 'TAX_PROOF_VIEWED';
ALTER TYPE "AuditAction" ADD VALUE 'STATUTORY_CALCULATION_PROCESSED';
ALTER TYPE "AuditAction" ADD VALUE 'COMPLIANCE_OBLIGATION_PAYMENT_RECORDED';
ALTER TYPE "AuditAction" ADD VALUE 'COMPLIANCE_OBLIGATION_FILING_RECORDED';
ALTER TYPE "AuditAction" ADD VALUE 'COMPLIANCE_OBLIGATION_RECONCILED';
ALTER TYPE "AuditAction" ADD VALUE 'FINANCIAL_REPORT_EXPORTED';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "HrmsCapability" ADD VALUE 'HR_LOAN_POLICY';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_LOAN_MANAGEMENT';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_LOAN_APPROVAL';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_LOAN_DISBURSEMENT';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_LOAN_REPAYMENT';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_LOAN_ADJUSTMENT';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_SALARY_ADVANCE_APPROVAL';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_EXPENSE_CATEGORY';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_EXPENSE_POLICY';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_EXPENSE_MANAGEMENT';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_EXPENSE_APPROVAL';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_EXPENSE_DOCUMENTS';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_REIMBURSEMENT_PAYMENT';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_BONUS_POLICY';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_BONUS_MANAGEMENT';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_BONUS_APPROVAL';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_INCENTIVE_MANAGEMENT';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_INCENTIVE_APPROVAL';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_STATUTORY_CONFIGURATION';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_STATUTORY_VERIFICATION';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_STATUTORY_CALCULATION';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_STATUTORY_REPORTS';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_TAX_DECLARATIONS';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_TAX_DOCUMENT_VERIFICATION';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_COMPLIANCE_CALENDAR';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_FINANCIAL_REPORT_EXPORT';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "PayrollExternalInputCategory" ADD VALUE 'LOAN_EMI';
ALTER TYPE "PayrollExternalInputCategory" ADD VALUE 'BONUS';
ALTER TYPE "PayrollExternalInputCategory" ADD VALUE 'INCENTIVE';
ALTER TYPE "PayrollExternalInputCategory" ADD VALUE 'STATUTORY_BONUS';
ALTER TYPE "PayrollExternalInputCategory" ADD VALUE 'ADDITIONAL_DUTY_INCENTIVE';
ALTER TYPE "PayrollExternalInputCategory" ADD VALUE 'EMPLOYEE_EPF';
ALTER TYPE "PayrollExternalInputCategory" ADD VALUE 'EMPLOYER_EPF';
ALTER TYPE "PayrollExternalInputCategory" ADD VALUE 'EMPLOYER_EPS';
ALTER TYPE "PayrollExternalInputCategory" ADD VALUE 'EDLI';
ALTER TYPE "PayrollExternalInputCategory" ADD VALUE 'EMPLOYEE_ESI';
ALTER TYPE "PayrollExternalInputCategory" ADD VALUE 'EMPLOYER_ESI';
ALTER TYPE "PayrollExternalInputCategory" ADD VALUE 'TDS';
ALTER TYPE "PayrollExternalInputCategory" ADD VALUE 'PROFESSIONAL_TAX';
ALTER TYPE "PayrollExternalInputCategory" ADD VALUE 'LABOUR_WELFARE_EMPLOYEE';
ALTER TYPE "PayrollExternalInputCategory" ADD VALUE 'LABOUR_WELFARE_EMPLOYER';

-- DropIndex
DROP INDEX "salary_structures_org_norm_name_key";

-- AlterTable
ALTER TABLE "payroll_external_inputs" ADD COLUMN     "calculation_snapshot" JSONB,
ADD COLUMN     "inclusion_status" TEXT NOT NULL DEFAULT 'PENDING',
ADD COLUMN     "payroll_branch_id" UUID,
ADD COLUMN     "reservation_status" TEXT NOT NULL DEFAULT 'NONE',
ADD COLUMN     "settlement_status" TEXT NOT NULL DEFAULT 'UNSETTLED',
ADD COLUMN     "source_revision" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "statutory_rule_version_id" UUID;

-- CreateTable
CREATE TABLE "loan_code_counters" (
    "organization_id" UUID NOT NULL,
    "prefix" TEXT NOT NULL,
    "last_value" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "loan_code_counters_pkey" PRIMARY KEY ("organization_id","prefix")
);

-- CreateTable
CREATE TABLE "loan_types" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "loan_type_code" TEXT NOT NULL,
    "loan_type_name" TEXT NOT NULL,
    "description" TEXT,
    "category" "LoanCategory" NOT NULL DEFAULT 'EMPLOYEE_LOAN',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "loan_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loan_policies" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "loan_type_id" UUID NOT NULL,
    "policy_code" TEXT NOT NULL,
    "policy_name" TEXT NOT NULL,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "loan_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loan_policy_versions" (
    "id" UUID NOT NULL,
    "policy_id" UUID NOT NULL,
    "version_number" INTEGER NOT NULL,
    "status" "LoanPolicyVersionStatus" NOT NULL DEFAULT 'DRAFT',
    "applicable_branch_ids" JSONB NOT NULL DEFAULT '[]',
    "applicable_department_ids" JSONB NOT NULL DEFAULT '[]',
    "applicable_employment_types" JSONB NOT NULL DEFAULT '[]',
    "min_service_months" INTEGER NOT NULL DEFAULT 0,
    "allow_during_probation" BOOLEAN NOT NULL DEFAULT false,
    "min_loan_amount" DECIMAL(18,2) NOT NULL,
    "max_loan_amount" DECIMAL(18,2) NOT NULL,
    "max_salary_multiple" DECIMAL(10,4),
    "min_repayment_months" INTEGER NOT NULL DEFAULT 1,
    "max_repayment_months" INTEGER NOT NULL DEFAULT 12,
    "interest_method" "LoanInterestMethod" NOT NULL DEFAULT 'ZERO_INTEREST',
    "annual_interest_rate" DECIMAL(10,4) NOT NULL DEFAULT 0,
    "allow_interest_free" BOOLEAN NOT NULL DEFAULT true,
    "max_concurrent_loans" INTEGER NOT NULL DEFAULT 1,
    "max_salary_recovery_percent" DECIMAL(6,2) NOT NULL DEFAULT 50,
    "min_remaining_salary" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "required_documents" JSONB NOT NULL DEFAULT '[]',
    "allow_early_repayment" BOOLEAN NOT NULL DEFAULT true,
    "approval_workflow_id" UUID,
    "repayment_start_rule" TEXT NOT NULL DEFAULT 'NEXT_PAYROLL_CYCLE',
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "published_by" UUID,
    "published_at" TIMESTAMPTZ(3),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "loan_policy_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_loan_applications" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "payroll_branch_id" UUID NOT NULL,
    "loan_type_id" UUID NOT NULL,
    "policy_version_id" UUID NOT NULL,
    "application_number" TEXT NOT NULL,
    "requested_amount" DECIMAL(18,2) NOT NULL,
    "requested_repayment_months" INTEGER NOT NULL,
    "preferred_emi" DECIMAL(18,2),
    "reason" TEXT NOT NULL,
    "required_date" DATE NOT NULL,
    "employee_remarks" TEXT,
    "consent_recorded" BOOLEAN NOT NULL DEFAULT true,
    "consent_timestamp" TIMESTAMPTZ(3),
    "eligibility_snapshot" JSONB NOT NULL,
    "approval_request_id" UUID,
    "status" "LoanStatus" NOT NULL DEFAULT 'SUBMITTED',
    "rejection_reason" TEXT,
    "withdrawn_at" TIMESTAMPTZ(3),
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "employee_loan_applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_loans" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "payroll_branch_id" UUID NOT NULL,
    "application_id" UUID,
    "loan_number" TEXT NOT NULL,
    "loan_type_id" UUID NOT NULL,
    "policy_version_id" UUID NOT NULL,
    "category" "LoanCategory" NOT NULL DEFAULT 'EMPLOYEE_LOAN',
    "approved_principal" DECIMAL(18,2) NOT NULL,
    "disbursed_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "interest_method" "LoanInterestMethod" NOT NULL,
    "annual_interest_rate" DECIMAL(10,4) NOT NULL DEFAULT 0,
    "repayment_months" INTEGER NOT NULL,
    "monthly_emi" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_interest" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_repayable" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "outstanding_principal" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "outstanding_interest" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "outstanding_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "repayment_start_date" DATE,
    "approval_request_id" UUID,
    "schedule_revision" INTEGER NOT NULL DEFAULT 1,
    "calculation_snapshot" JSONB,
    "status" "LoanStatus" NOT NULL DEFAULT 'AWAITING_DISBURSEMENT',
    "approved_by" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "closed_at" TIMESTAMPTZ(3),
    "closed_by" UUID,
    "closure_reason" TEXT,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "employee_loans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loan_disbursements" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "loan_id" UUID NOT NULL,
    "approved_amount" DECIMAL(18,2) NOT NULL,
    "disbursed_amount" DECIMAL(18,2) NOT NULL,
    "payment_date" DATE NOT NULL,
    "payment_mode" TEXT NOT NULL,
    "transaction_reference" TEXT NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "proof_storage_key" TEXT,
    "remarks" TEXT,
    "recorded_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loan_disbursements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loan_repayment_schedules" (
    "id" UUID NOT NULL,
    "loan_id" UUID NOT NULL,
    "schedule_revision" INTEGER NOT NULL DEFAULT 1,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "installment_number" INTEGER NOT NULL,
    "due_date" DATE NOT NULL,
    "opening_principal" DECIMAL(18,2) NOT NULL,
    "principal_component" DECIMAL(18,2) NOT NULL,
    "interest_component" DECIMAL(18,2) NOT NULL,
    "installment_amount" DECIMAL(18,2) NOT NULL,
    "amount_paid" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "deferred_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "remaining_balance" DECIMAL(18,2) NOT NULL,
    "remaining_principal" DECIMAL(18,2) NOT NULL,
    "status" "LoanInstallmentStatus" NOT NULL DEFAULT 'DUE',
    "linked_payroll_run_id" UUID,
    "external_input_ref" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "loan_repayment_schedules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loan_repayments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "loan_id" UUID NOT NULL,
    "schedule_id" UUID,
    "source" TEXT NOT NULL DEFAULT 'DIRECT',
    "amount" DECIMAL(18,2) NOT NULL,
    "principal_paid" DECIMAL(18,2) NOT NULL,
    "interest_paid" DECIMAL(18,2) NOT NULL,
    "payment_date" DATE NOT NULL,
    "payment_mode" TEXT NOT NULL,
    "transaction_reference" TEXT,
    "payroll_run_id" UUID,
    "idempotency_key" TEXT NOT NULL,
    "is_reversed" BOOLEAN NOT NULL DEFAULT false,
    "reversal_reason" TEXT,
    "reversed_by" UUID,
    "reversed_at" TIMESTAMPTZ(3),
    "remarks" TEXT,
    "recorded_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loan_repayments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loan_ledger_entries" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "loan_id" UUID NOT NULL,
    "entry_type" "LoanLedgerEntryType" NOT NULL,
    "debit_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "credit_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "principal_delta" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "interest_delta" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "balance_after" DECIMAL(18,2) NOT NULL,
    "reference_type" TEXT NOT NULL,
    "reference_id" TEXT NOT NULL,
    "notes" TEXT,
    "actor_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loan_ledger_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loan_adjustments" (
    "id" UUID NOT NULL,
    "loan_id" UUID NOT NULL,
    "adjustment_type" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "approved_by" UUID,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loan_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loan_restructures" (
    "id" UUID NOT NULL,
    "loan_id" UUID NOT NULL,
    "previous_revision" INTEGER NOT NULL,
    "new_revision" INTEGER NOT NULL,
    "previous_months" INTEGER NOT NULL,
    "new_months" INTEGER NOT NULL,
    "previous_rate" DECIMAL(10,4) NOT NULL,
    "new_rate" DECIMAL(10,4) NOT NULL,
    "outstanding_at_change" DECIMAL(18,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "approved_by" UUID NOT NULL,
    "effective_date" DATE NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loan_restructures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loan_attachments" (
    "id" UUID NOT NULL,
    "application_id" UUID,
    "loan_id" UUID,
    "original_file_name" TEXT NOT NULL,
    "storage_key" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "file_size" INTEGER NOT NULL,
    "content_hash" TEXT NOT NULL,
    "is_encrypted" BOOLEAN NOT NULL DEFAULT true,
    "uploaded_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loan_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expense_code_counters" (
    "organization_id" UUID NOT NULL,
    "last_value" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "expense_code_counters_pkey" PRIMARY KEY ("organization_id")
);

-- CreateTable
CREATE TABLE "expense_categories" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "category_code" TEXT NOT NULL,
    "category_name" TEXT NOT NULL,
    "description" TEXT,
    "applicable_branch_ids" JSONB NOT NULL DEFAULT '[]',
    "requires_receipt" BOOLEAN NOT NULL DEFAULT true,
    "requires_invoice_number" BOOLEAN NOT NULL DEFAULT false,
    "requires_vendor_name" BOOLEAN NOT NULL DEFAULT false,
    "is_sensitive_medical" BOOLEAN NOT NULL DEFAULT false,
    "is_taxable" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "expense_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expense_policies" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "policy_code" TEXT NOT NULL,
    "policy_name" TEXT NOT NULL,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "expense_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expense_policy_versions" (
    "id" UUID NOT NULL,
    "policy_id" UUID NOT NULL,
    "version_number" INTEGER NOT NULL,
    "status" "ExpensePolicyVersionStatus" NOT NULL DEFAULT 'DRAFT',
    "eligible_branch_ids" JSONB NOT NULL DEFAULT '[]',
    "eligible_department_ids" JSONB NOT NULL DEFAULT '[]',
    "eligible_designation_ids" JSONB NOT NULL DEFAULT '[]',
    "eligible_employment_types" JSONB NOT NULL DEFAULT '[]',
    "max_claim_amount" DECIMAL(18,2),
    "daily_limit" DECIMAL(18,2),
    "monthly_limit" DECIMAL(18,2),
    "annual_limit" DECIMAL(18,2),
    "receipt_threshold" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "submission_deadline_days" INTEGER NOT NULL DEFAULT 30,
    "max_attachment_count" INTEGER NOT NULL DEFAULT 10,
    "allowed_payment_methods" JSONB NOT NULL DEFAULT '["CASH","CARD","UPI","BANK_TRANSFER"]',
    "reimbursement_method" "ExpenseReimbursementMethod" NOT NULL DEFAULT 'THROUGH_PAYROLL',
    "allow_late_submission" BOOLEAN NOT NULL DEFAULT false,
    "allow_exception_approval" BOOLEAN NOT NULL DEFAULT false,
    "approval_workflow_id" UUID,
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "published_by" UUID,
    "published_at" TIMESTAMPTZ(3),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "expense_policy_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expense_claims" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "claim_number" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "requested_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "approved_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "rejected_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "reimbursed_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "outstanding_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "reimbursement_method" "ExpenseReimbursementMethod" NOT NULL DEFAULT 'THROUGH_PAYROLL',
    "contains_sensitive" BOOLEAN NOT NULL DEFAULT false,
    "duplicate_flag" BOOLEAN NOT NULL DEFAULT false,
    "duplicate_notes" TEXT,
    "claim_version" INTEGER NOT NULL DEFAULT 1,
    "idempotency_key" TEXT,
    "approval_request_id" UUID,
    "status" "ExpenseClaimStatus" NOT NULL DEFAULT 'DRAFT',
    "submitted_at" TIMESTAMPTZ(3),
    "approved_by" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "rejection_reason" TEXT,
    "changes_note" TEXT,
    "external_input_ref" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "expense_claims_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expense_claim_items" (
    "id" UUID NOT NULL,
    "claim_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "expense_date" DATE NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "approved_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "rejected_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "vendor_name" TEXT,
    "invoice_number" TEXT,
    "payment_method" TEXT NOT NULL DEFAULT 'CASH',
    "business_purpose" TEXT NOT NULL,
    "gst_amount" DECIMAL(18,2),
    "gstin" TEXT,
    "employee_remarks" TEXT,
    "status" "ExpenseItemStatus" NOT NULL DEFAULT 'PENDING',
    "rejection_reason" TEXT,
    "duplicate_key" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "expense_claim_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expense_attachments" (
    "id" UUID NOT NULL,
    "claim_id" UUID NOT NULL,
    "item_id" UUID,
    "original_file_name" TEXT NOT NULL,
    "storage_key" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "file_size" INTEGER NOT NULL,
    "content_hash" TEXT NOT NULL,
    "is_encrypted" BOOLEAN NOT NULL DEFAULT true,
    "is_sensitive" BOOLEAN NOT NULL DEFAULT false,
    "uploaded_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expense_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expense_approvals" (
    "id" UUID NOT NULL,
    "claim_id" UUID NOT NULL,
    "claim_version" INTEGER NOT NULL,
    "action" TEXT NOT NULL,
    "actor_id" UUID NOT NULL,
    "remarks" TEXT,
    "snapshot_json" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expense_approvals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expense_payments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "claim_id" UUID NOT NULL,
    "method" "ExpenseReimbursementMethod" NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "payment_date" DATE NOT NULL,
    "payment_mode" TEXT NOT NULL,
    "transaction_reference" TEXT,
    "payroll_period_id" UUID,
    "payroll_run_id" UUID,
    "idempotency_key" TEXT NOT NULL,
    "proof_storage_key" TEXT,
    "is_reversed" BOOLEAN NOT NULL DEFAULT false,
    "reversal_reason" TEXT,
    "reversed_by" UUID,
    "reversed_at" TIMESTAMPTZ(3),
    "remarks" TEXT,
    "recorded_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expense_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expense_ledger_entries" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "claim_id" UUID NOT NULL,
    "entry_type" "ExpenseLedgerEntryType" NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "balance_after" DECIMAL(18,2) NOT NULL,
    "reference_type" TEXT NOT NULL,
    "reference_id" TEXT NOT NULL,
    "notes" TEXT,
    "actor_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expense_ledger_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expense_budget_reservations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "policy_version_id" UUID NOT NULL,
    "claim_id" UUID NOT NULL,
    "period_key" TEXT NOT NULL,
    "limit_scope" TEXT NOT NULL,
    "reserved_amount" DECIMAL(18,2) NOT NULL,
    "released_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "status" "ExpenseBudgetReservationStatus" NOT NULL DEFAULT 'RESERVED',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "expense_budget_reservations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bonus_code_counters" (
    "organization_id" UUID NOT NULL,
    "prefix" TEXT NOT NULL,
    "last_value" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "bonus_code_counters_pkey" PRIMARY KEY ("organization_id","prefix")
);

-- CreateTable
CREATE TABLE "compensation_award_types" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "award_type_code" TEXT NOT NULL,
    "award_type_name" TEXT NOT NULL,
    "description" TEXT,
    "category" "AwardCategory" NOT NULL DEFAULT 'DISCRETIONARY_BONUS',
    "is_statutory" BOOLEAN NOT NULL DEFAULT false,
    "is_taxable" BOOLEAN NOT NULL DEFAULT true,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "compensation_award_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bonus_policies" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "award_type_id" UUID NOT NULL,
    "policy_code" TEXT NOT NULL,
    "policy_name" TEXT NOT NULL,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "bonus_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bonus_policy_versions" (
    "id" UUID NOT NULL,
    "policy_id" UUID NOT NULL,
    "version_number" INTEGER NOT NULL,
    "status" "BonusPolicyVersionStatus" NOT NULL DEFAULT 'DRAFT',
    "calculation_method" "BonusCalculationMethod" NOT NULL,
    "fixed_amount" DECIMAL(18,2),
    "percentage_rate" DECIMAL(10,4),
    "eligible_component_codes" JSONB NOT NULL DEFAULT '[]',
    "per_unit_amount" DECIMAL(18,2),
    "min_service_months" INTEGER NOT NULL DEFAULT 0,
    "min_qualifying_attendance" DECIMAL(10,2),
    "max_award_amount" DECIMAL(18,2),
    "frequency" TEXT NOT NULL DEFAULT 'ANNUAL',
    "prevent_overlap_with_ot" BOOLEAN NOT NULL DEFAULT true,
    "approval_workflow_id" UUID,
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "published_by" UUID,
    "published_at" TIMESTAMPTZ(3),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "bonus_policy_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bonus_applicabilities" (
    "id" UUID NOT NULL,
    "policy_version_id" UUID NOT NULL,
    "applicability_type" TEXT NOT NULL,
    "branch_id" UUID,
    "department_id" UUID,
    "designation_id" UUID,
    "employment_type" "EmploymentType",

    CONSTRAINT "bonus_applicabilities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "incentive_rules" (
    "id" UUID NOT NULL,
    "policy_version_id" UUID NOT NULL,
    "rule_name" TEXT NOT NULL,
    "metric_source" TEXT NOT NULL,
    "threshold_value" DECIMAL(18,4),
    "max_cap_amount" DECIMAL(18,2),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "incentive_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "incentive_slabs" (
    "id" UUID NOT NULL,
    "rule_id" UUID NOT NULL,
    "min_value" DECIMAL(18,4) NOT NULL,
    "max_value" DECIMAL(18,4),
    "award_amount" DECIMAL(18,2),
    "award_percentage" DECIMAL(10,4),
    "slab_order" INTEGER NOT NULL,

    CONSTRAINT "incentive_slabs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "incentive_metric_inputs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "metric_source" TEXT NOT NULL,
    "metric_code" TEXT NOT NULL,
    "metric_value" DECIMAL(18,4) NOT NULL,
    "period_start" DATE NOT NULL,
    "period_end" DATE NOT NULL,
    "source_reference" TEXT NOT NULL,
    "status" "IncentiveMetricStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "verified_by" UUID,
    "verified_at" TIMESTAMPTZ(3),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "incentive_metric_inputs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_bonus_awards" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "payroll_branch_id" UUID NOT NULL,
    "policy_version_id" UUID NOT NULL,
    "award_code" TEXT NOT NULL,
    "award_category" "AwardCategory" NOT NULL,
    "earning_period_start" DATE NOT NULL,
    "earning_period_end" DATE NOT NULL,
    "source_event_key" TEXT NOT NULL,
    "calculated_amount" DECIMAL(18,2) NOT NULL,
    "approved_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "reason" TEXT NOT NULL,
    "approval_request_id" UUID,
    "target_payroll_period_id" UUID,
    "status" "BonusAwardStatus" NOT NULL DEFAULT 'DRAFT',
    "settlement_status" "BonusSettlementStatus" NOT NULL DEFAULT 'PENDING',
    "rejection_reason" TEXT,
    "cancellation_reason" TEXT,
    "external_input_ref" TEXT,
    "approved_by" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "employee_bonus_awards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bonus_calculation_snapshots" (
    "id" UUID NOT NULL,
    "award_id" UUID NOT NULL,
    "formula_version" TEXT NOT NULL DEFAULT '1.0.0',
    "inputs_json" JSONB NOT NULL,
    "outputs_json" JSONB NOT NULL,
    "rounding_delta" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "final_amount" DECIMAL(18,2) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bonus_calculation_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bonus_settlement_allocations" (
    "id" UUID NOT NULL,
    "award_id" UUID NOT NULL,
    "payroll_period_id" UUID NOT NULL,
    "payroll_run_id" UUID,
    "allocated_amount" DECIMAL(18,2) NOT NULL,
    "status" "BonusSettlementStatus" NOT NULL DEFAULT 'RESERVED_FOR_PAYROLL',
    "reference_code" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "bonus_settlement_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "statutory_schemes" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "scheme_code" TEXT NOT NULL,
    "scheme_name" TEXT NOT NULL,
    "scheme_type" "StatutorySchemeType" NOT NULL,
    "description" TEXT,
    "is_mandatory" BOOLEAN NOT NULL DEFAULT true,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "statutory_schemes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "statutory_rule_versions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "scheme_id" UUID NOT NULL,
    "version_number" INTEGER NOT NULL,
    "jurisdiction" TEXT NOT NULL DEFAULT 'INDIA',
    "state_code" TEXT,
    "tax_year" TEXT,
    "tax_regime" "TaxRegimeType",
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "wage_ceiling" DECIMAL(18,2),
    "employee_rate" DECIMAL(10,4),
    "employer_rate" DECIMAL(10,4),
    "eps_allocation_rate" DECIMAL(10,4),
    "eps_wage_ceiling" DECIMAL(18,2),
    "edli_rate" DECIMAL(10,4),
    "admin_charge_rate" DECIMAL(10,4),
    "min_contribution" DECIMAL(18,2),
    "max_contribution" DECIMAL(18,2),
    "standard_deduction" DECIMAL(18,2),
    "rebate_income_limit" DECIMAL(18,2),
    "rebate_max_amount" DECIMAL(18,2),
    "cess_rate" DECIMAL(10,4),
    "frequency" "ComplianceFrequency" NOT NULL DEFAULT 'MONTHLY',
    "special_deduction_month" INTEGER,
    "due_day_of_month" INTEGER,
    "rounding_rule" TEXT NOT NULL DEFAULT 'HALF_UP',
    "rounding_scale" INTEGER NOT NULL DEFAULT 2,
    "conditions_json" JSONB NOT NULL DEFAULT '{}',
    "surcharge_slabs_json" JSONB NOT NULL DEFAULT '[]',
    "source_title" TEXT,
    "official_source_url" TEXT,
    "notification_ref" TEXT,
    "verification_state" "StatutoryVerificationState" NOT NULL DEFAULT 'UNVERIFIED',
    "is_synthetic_test_rule" BOOLEAN NOT NULL DEFAULT false,
    "verified_at" TIMESTAMPTZ(3),
    "verified_by" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "approved_by" UUID,
    "published_at" TIMESTAMPTZ(3),
    "published_by" UUID,
    "status" "StatutoryRuleStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "statutory_rule_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "statutory_rate_slabs" (
    "id" UUID NOT NULL,
    "rule_version_id" UUID NOT NULL,
    "slab_order" INTEGER NOT NULL,
    "min_amount" DECIMAL(18,2) NOT NULL,
    "max_amount" DECIMAL(18,2),
    "rate_percentage" DECIMAL(10,4),
    "employee_fixed_amount" DECIMAL(18,2),
    "employer_fixed_amount" DECIMAL(18,2),
    "description" TEXT,

    CONSTRAINT "statutory_rate_slabs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "statutory_wage_base_rules" (
    "id" UUID NOT NULL,
    "rule_version_id" UUID NOT NULL,
    "component_code" TEXT NOT NULL,
    "treatment" "StatutoryWageComponentTreatment" NOT NULL,
    "exclusion_limit" DECIMAL(18,2),
    "exclusion_percent" DECIMAL(10,4),
    "notes" TEXT,

    CONSTRAINT "statutory_wage_base_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "statutory_applicabilities" (
    "id" UUID NOT NULL,
    "rule_version_id" UUID NOT NULL,
    "applicability_type" TEXT NOT NULL,
    "branch_id" UUID,
    "state_code" TEXT,
    "employment_type" "EmploymentType",

    CONSTRAINT "statutory_applicabilities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "establishment_registrations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID,
    "legal_name" TEXT NOT NULL,
    "jurisdiction" TEXT NOT NULL DEFAULT 'INDIA',
    "state_code" TEXT NOT NULL,
    "epfo_establishment_ref" TEXT,
    "esic_employer_ref" TEXT,
    "tan_masked" TEXT,
    "tan_encrypted" TEXT,
    "pan_masked" TEXT,
    "pan_encrypted" TEXT,
    "pt_registration_ref" TEXT,
    "lwf_registration_ref" TEXT,
    "registration_date" DATE,
    "coverage_status" JSONB NOT NULL DEFAULT '{}',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "establishment_registrations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_statutory_profiles" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "pan_encrypted" TEXT,
    "pan_fingerprint" TEXT,
    "pan_masked" TEXT,
    "uan_encrypted" TEXT,
    "uan_fingerprint" TEXT,
    "uan_masked" TEXT,
    "esic_encrypted" TEXT,
    "esic_fingerprint" TEXT,
    "esic_masked" TEXT,
    "key_version" INTEGER NOT NULL DEFAULT 1,
    "jurisdiction_state_code" TEXT,
    "default_tax_regime" "TaxRegimeType" NOT NULL DEFAULT 'NEW_REGIME',
    "is_existing_epf_member" BOOLEAN NOT NULL DEFAULT false,
    "is_pension_eligible" BOOLEAN NOT NULL DEFAULT false,
    "is_esi_continued_in_period" BOOLEAN NOT NULL DEFAULT false,
    "esi_contribution_period_ref" TEXT,
    "voluntary_pf_rate" DECIMAL(10,4),
    "profile_revision" INTEGER NOT NULL DEFAULT 1,
    "history_json" JSONB NOT NULL DEFAULT '[]',
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "employee_statutory_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_statutory_enrollments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "scheme_id" UUID NOT NULL,
    "enrolled" BOOLEAN NOT NULL DEFAULT true,
    "enrollment_date" DATE NOT NULL,
    "exit_date" DATE,
    "exempt_reason" TEXT,
    "metadata_json" JSONB NOT NULL DEFAULT '{}',
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "employee_statutory_enrollments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_tax_declarations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "tax_year" TEXT NOT NULL,
    "tax_regime" "TaxRegimeType" NOT NULL,
    "total_declared" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_approved" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_rejected" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "declaration_version" INTEGER NOT NULL DEFAULT 1,
    "status" "TaxDeclarationStatus" NOT NULL DEFAULT 'DRAFT',
    "submission_deadline" DATE,
    "approval_request_id" UUID,
    "rejection_reason" TEXT,
    "changes_note" TEXT,
    "submitted_at" TIMESTAMPTZ(3),
    "reviewed_by" UUID,
    "reviewed_at" TIMESTAMPTZ(3),
    "locked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "employee_tax_declarations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_tax_declaration_items" (
    "id" UUID NOT NULL,
    "declaration_id" UUID NOT NULL,
    "category_code" TEXT NOT NULL,
    "category_name" TEXT NOT NULL,
    "declared_amount" DECIMAL(18,2) NOT NULL,
    "approved_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "rejected_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "max_eligible_cap" DECIMAL(18,2),
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "reviewer_remarks" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "employee_tax_declaration_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tax_declaration_proofs" (
    "id" UUID NOT NULL,
    "declaration_id" UUID NOT NULL,
    "item_id" UUID,
    "original_file_name" TEXT NOT NULL,
    "storage_key" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "file_size" INTEGER NOT NULL,
    "content_hash" TEXT NOT NULL,
    "is_encrypted" BOOLEAN NOT NULL DEFAULT true,
    "uploaded_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tax_declaration_proofs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tax_declaration_reviews" (
    "id" UUID NOT NULL,
    "declaration_id" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "actor_id" UUID NOT NULL,
    "remarks" TEXT,
    "snapshot_json" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tax_declaration_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_previous_employer_tax_records" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "tax_year" TEXT NOT NULL,
    "previous_employer_ref" TEXT,
    "taxable_income" DECIMAL(18,2) NOT NULL,
    "tds_deducted" DECIMAL(18,2) NOT NULL,
    "epf_contributed" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "pt_deducted" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "is_verified" BOOLEAN NOT NULL DEFAULT false,
    "verified_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "employee_previous_employer_tax_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "statutory_calculations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "payroll_period_id" UUID,
    "payroll_run_id" UUID,
    "tax_year" TEXT NOT NULL,
    "period_start" DATE NOT NULL,
    "period_end" DATE NOT NULL,
    "total_employee_ded" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_employer_cost" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "gratuity_estimate" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "statutory_bonus_est" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "tds_monthly_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "tds_explanation_json" JSONB,
    "wage_base_snapshot" JSONB NOT NULL,
    "blocking_reasons" JSONB NOT NULL DEFAULT '[]',
    "has_blockers" BOOLEAN NOT NULL DEFAULT false,
    "is_synthetic_preview" BOOLEAN NOT NULL DEFAULT false,
    "formula_version" TEXT NOT NULL DEFAULT '1.0.0',
    "calculated_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "statutory_calculations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "statutory_contributions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "calculation_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "rule_version_id" UUID NOT NULL,
    "scheme_type" "StatutorySchemeType" NOT NULL,
    "wage_base" DECIMAL(18,2) NOT NULL,
    "employee_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "employer_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "eps_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "edli_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "admin_charges_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "rounding_adjustment" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "breakdown_json" JSONB NOT NULL,
    "external_input_ref" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "statutory_contributions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "statutory_settlements" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "scheme_type" "StatutorySchemeType" NOT NULL,
    "period_key" TEXT NOT NULL,
    "total_amount" DECIMAL(18,2) NOT NULL,
    "payment_date" DATE NOT NULL,
    "challan_ref" TEXT NOT NULL,
    "payment_ref" TEXT NOT NULL,
    "recorded_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "statutory_settlements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "statutory_return_periods" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "scheme_type" "StatutorySchemeType" NOT NULL,
    "period_code" TEXT NOT NULL,
    "period_start" DATE NOT NULL,
    "period_end" DATE NOT NULL,
    "due_date" DATE,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "statutory_return_periods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compliance_calendars" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "calendar_name" TEXT NOT NULL,
    "financial_year" TEXT NOT NULL,
    "jurisdiction" TEXT NOT NULL DEFAULT 'INDIA',
    "state_code" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "compliance_calendars_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compliance_obligations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "calendar_id" UUID,
    "scheme_id" UUID,
    "branch_id" UUID,
    "obligation_type" TEXT NOT NULL,
    "jurisdiction" TEXT NOT NULL DEFAULT 'INDIA',
    "state_code" TEXT,
    "period_key" TEXT NOT NULL,
    "due_date" DATE NOT NULL,
    "extension_history_json" JSONB NOT NULL DEFAULT '[]',
    "calculated_liability" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "paid_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "outstanding_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "responsible_user_id" UUID,
    "payment_reference" TEXT,
    "challan_reference" TEXT,
    "filing_acknowledgment" TEXT,
    "filing_date" DATE,
    "status" "ComplianceObligationStatus" NOT NULL DEFAULT 'UPCOMING',
    "reconciled_at" TIMESTAMPTZ(3),
    "reconciled_by" UUID,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "compliance_obligations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compliance_obligation_payments" (
    "id" UUID NOT NULL,
    "obligation_id" UUID NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "payment_date" DATE NOT NULL,
    "payment_reference" TEXT NOT NULL,
    "challan_reference" TEXT,
    "remarks" TEXT,
    "idempotency_key" TEXT NOT NULL,
    "recorded_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "compliance_obligation_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compliance_documents" (
    "id" UUID NOT NULL,
    "obligation_id" UUID NOT NULL,
    "document_type" TEXT NOT NULL,
    "original_file_name" TEXT NOT NULL,
    "storage_key" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "file_size" INTEGER NOT NULL,
    "uploaded_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "compliance_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compliance_reminders" (
    "id" UUID NOT NULL,
    "obligation_id" UUID NOT NULL,
    "reminder_days" INTEGER NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "sent_to_user_id" UUID NOT NULL,
    "sent_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "compliance_reminders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "loan_types_org_cat_active_idx" ON "loan_types"("organization_id", "category", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "loan_types_org_code_key" ON "loan_types"("organization_id", "loan_type_code");

-- CreateIndex
CREATE INDEX "loan_policies_org_type_idx" ON "loan_policies"("organization_id", "loan_type_id");

-- CreateIndex
CREATE UNIQUE INDEX "loan_policies_org_code_key" ON "loan_policies"("organization_id", "policy_code");

-- CreateIndex
CREATE INDEX "loan_policy_versions_status_eff_idx" ON "loan_policy_versions"("policy_id", "status", "effective_from");

-- CreateIndex
CREATE UNIQUE INDEX "loan_policy_versions_num_key" ON "loan_policy_versions"("policy_id", "version_number");

-- CreateIndex
CREATE INDEX "emp_loan_apps_org_emp_status_idx" ON "employee_loan_applications"("organization_id", "employee_profile_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "emp_loan_apps_org_num_key" ON "employee_loan_applications"("organization_id", "application_number");

-- CreateIndex
CREATE UNIQUE INDEX "employee_loans_application_id_key" ON "employee_loans"("application_id");

-- CreateIndex
CREATE INDEX "employee_loans_org_emp_status_idx" ON "employee_loans"("organization_id", "employee_profile_id", "status");

-- CreateIndex
CREATE INDEX "employee_loans_org_branch_status_idx" ON "employee_loans"("organization_id", "payroll_branch_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "employee_loans_org_num_key" ON "employee_loans"("organization_id", "loan_number");

-- CreateIndex
CREATE UNIQUE INDEX "loan_disbursements_idemp_key" ON "loan_disbursements"("organization_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "loan_disbursements_single_loan_key" ON "loan_disbursements"("loan_id");

-- CreateIndex
CREATE INDEX "loan_sched_active_status_idx" ON "loan_repayment_schedules"("loan_id", "is_active", "status", "due_date");

-- CreateIndex
CREATE UNIQUE INDEX "loan_sched_loan_rev_inst_key" ON "loan_repayment_schedules"("loan_id", "schedule_revision", "installment_number");

-- CreateIndex
CREATE INDEX "loan_repayments_loan_rev_date_idx" ON "loan_repayments"("loan_id", "is_reversed", "payment_date");

-- CreateIndex
CREATE UNIQUE INDEX "loan_repayments_idemp_key" ON "loan_repayments"("organization_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "loan_ledger_loan_created_idx" ON "loan_ledger_entries"("loan_id", "created_at");

-- CreateIndex
CREATE INDEX "loan_adjustments_loan_idx" ON "loan_adjustments"("loan_id");

-- CreateIndex
CREATE INDEX "loan_restructures_loan_idx" ON "loan_restructures"("loan_id");

-- CreateIndex
CREATE UNIQUE INDEX "loan_attachments_storage_key_key" ON "loan_attachments"("storage_key");

-- CreateIndex
CREATE INDEX "loan_attachments_app_idx" ON "loan_attachments"("application_id");

-- CreateIndex
CREATE INDEX "loan_attachments_loan_idx" ON "loan_attachments"("loan_id");

-- CreateIndex
CREATE INDEX "expense_cats_org_active_idx" ON "expense_categories"("organization_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "expense_cats_org_code_key" ON "expense_categories"("organization_id", "category_code");

-- CreateIndex
CREATE INDEX "expense_policies_org_cat_idx" ON "expense_policies"("organization_id", "category_id");

-- CreateIndex
CREATE UNIQUE INDEX "expense_policies_org_code_key" ON "expense_policies"("organization_id", "policy_code");

-- CreateIndex
CREATE INDEX "expense_policy_versions_status_idx" ON "expense_policy_versions"("policy_id", "status", "effective_from");

-- CreateIndex
CREATE UNIQUE INDEX "expense_policy_versions_num_key" ON "expense_policy_versions"("policy_id", "version_number");

-- CreateIndex
CREATE INDEX "expense_claims_org_emp_status_idx" ON "expense_claims"("organization_id", "employee_profile_id", "status");

-- CreateIndex
CREATE INDEX "expense_claims_org_branch_status_idx" ON "expense_claims"("organization_id", "branch_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "expense_claims_org_num_key" ON "expense_claims"("organization_id", "claim_number");

-- CreateIndex
CREATE UNIQUE INDEX "expense_claims_idemp_key" ON "expense_claims"("organization_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "expense_claim_items_claim_idx" ON "expense_claim_items"("claim_id");

-- CreateIndex
CREATE INDEX "expense_claim_items_dup_key_idx" ON "expense_claim_items"("duplicate_key");

-- CreateIndex
CREATE UNIQUE INDEX "expense_attachments_storage_key_key" ON "expense_attachments"("storage_key");

-- CreateIndex
CREATE INDEX "expense_attachments_claim_idx" ON "expense_attachments"("claim_id");

-- CreateIndex
CREATE INDEX "expense_attachments_hash_idx" ON "expense_attachments"("content_hash");

-- CreateIndex
CREATE INDEX "expense_approvals_claim_created_idx" ON "expense_approvals"("claim_id", "created_at");

-- CreateIndex
CREATE INDEX "expense_payments_claim_rev_idx" ON "expense_payments"("claim_id", "is_reversed");

-- CreateIndex
CREATE UNIQUE INDEX "expense_payments_idemp_key" ON "expense_payments"("organization_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "expense_ledger_claim_created_idx" ON "expense_ledger_entries"("claim_id", "created_at");

-- CreateIndex
CREATE INDEX "exp_budget_res_lookup_idx" ON "expense_budget_reservations"("employee_profile_id", "policy_version_id", "period_key", "status");

-- CreateIndex
CREATE INDEX "comp_award_types_org_cat_idx" ON "compensation_award_types"("organization_id", "category", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "comp_award_types_org_code_key" ON "compensation_award_types"("organization_id", "award_type_code");

-- CreateIndex
CREATE INDEX "bonus_policies_org_type_idx" ON "bonus_policies"("organization_id", "award_type_id");

-- CreateIndex
CREATE UNIQUE INDEX "bonus_policies_org_code_key" ON "bonus_policies"("organization_id", "policy_code");

-- CreateIndex
CREATE INDEX "bonus_policy_versions_status_idx" ON "bonus_policy_versions"("policy_id", "status", "effective_from");

-- CreateIndex
CREATE UNIQUE INDEX "bonus_policy_versions_num_key" ON "bonus_policy_versions"("policy_id", "version_number");

-- CreateIndex
CREATE INDEX "bonus_applicabilities_ver_idx" ON "bonus_applicabilities"("policy_version_id");

-- CreateIndex
CREATE INDEX "incentive_rules_ver_idx" ON "incentive_rules"("policy_version_id");

-- CreateIndex
CREATE INDEX "incentive_slabs_rule_order_idx" ON "incentive_slabs"("rule_id", "slab_order");

-- CreateIndex
CREATE INDEX "incentive_metrics_lookup_idx" ON "incentive_metric_inputs"("organization_id", "employee_profile_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "incentive_metrics_unique_src_key" ON "incentive_metric_inputs"("organization_id", "employee_profile_id", "metric_code", "source_reference");

-- CreateIndex
CREATE INDEX "emp_bonus_awards_emp_status_idx" ON "employee_bonus_awards"("organization_id", "employee_profile_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "emp_bonus_awards_org_code_key" ON "employee_bonus_awards"("organization_id", "award_code");

-- CreateIndex
CREATE UNIQUE INDEX "emp_bonus_awards_dedup_key" ON "employee_bonus_awards"("organization_id", "employee_profile_id", "policy_version_id", "source_event_key");

-- CreateIndex
CREATE INDEX "bonus_calc_snapshots_award_idx" ON "bonus_calculation_snapshots"("award_id");

-- CreateIndex
CREATE UNIQUE INDEX "bonus_settlement_allocations_reference_code_key" ON "bonus_settlement_allocations"("reference_code");

-- CreateIndex
CREATE INDEX "bonus_settlement_alloc_award_idx" ON "bonus_settlement_allocations"("award_id");

-- CreateIndex
CREATE UNIQUE INDEX "statutory_schemes_org_code_key" ON "statutory_schemes"("organization_id", "scheme_code");

-- CreateIndex
CREATE INDEX "stat_rule_ver_lookup_idx" ON "statutory_rule_versions"("organization_id", "scheme_id", "status", "effective_from");

-- CreateIndex
CREATE UNIQUE INDEX "stat_rule_versions_scheme_num_key" ON "statutory_rule_versions"("scheme_id", "version_number");

-- CreateIndex
CREATE INDEX "stat_rate_slabs_ver_order_idx" ON "statutory_rate_slabs"("rule_version_id", "slab_order");

-- CreateIndex
CREATE UNIQUE INDEX "stat_wage_base_rule_code_key" ON "statutory_wage_base_rules"("rule_version_id", "component_code");

-- CreateIndex
CREATE INDEX "stat_applicability_ver_idx" ON "statutory_applicabilities"("rule_version_id");

-- CreateIndex
CREATE INDEX "est_registrations_org_state_idx" ON "establishment_registrations"("organization_id", "state_code");

-- CreateIndex
CREATE UNIQUE INDEX "employee_statutory_profiles_employee_profile_id_key" ON "employee_statutory_profiles"("employee_profile_id");

-- CreateIndex
CREATE INDEX "emp_stat_profiles_org_state_idx" ON "employee_statutory_profiles"("organization_id", "jurisdiction_state_code");

-- CreateIndex
CREATE UNIQUE INDEX "emp_stat_enroll_emp_scheme_key" ON "employee_statutory_enrollments"("employee_profile_id", "scheme_id");

-- CreateIndex
CREATE INDEX "emp_tax_decl_org_year_status_idx" ON "employee_tax_declarations"("organization_id", "tax_year", "status");

-- CreateIndex
CREATE UNIQUE INDEX "emp_tax_decl_org_emp_year_key" ON "employee_tax_declarations"("organization_id", "employee_profile_id", "tax_year");

-- CreateIndex
CREATE INDEX "emp_tax_decl_items_decl_idx" ON "employee_tax_declaration_items"("declaration_id");

-- CreateIndex
CREATE UNIQUE INDEX "tax_declaration_proofs_storage_key_key" ON "tax_declaration_proofs"("storage_key");

-- CreateIndex
CREATE INDEX "tax_decl_proofs_decl_idx" ON "tax_declaration_proofs"("declaration_id");

-- CreateIndex
CREATE INDEX "tax_decl_reviews_decl_idx" ON "tax_declaration_reviews"("declaration_id", "created_at");

-- CreateIndex
CREATE INDEX "emp_prev_emp_tax_lookup_idx" ON "employee_previous_employer_tax_records"("organization_id", "employee_profile_id", "tax_year");

-- CreateIndex
CREATE INDEX "stat_calcs_org_emp_period_idx" ON "statutory_calculations"("organization_id", "employee_profile_id", "period_start");

-- CreateIndex
CREATE INDEX "stat_contrib_org_emp_scheme_idx" ON "statutory_contributions"("organization_id", "employee_profile_id", "scheme_type");

-- CreateIndex
CREATE UNIQUE INDEX "stat_settlements_org_challan_key" ON "statutory_settlements"("organization_id", "challan_ref");

-- CreateIndex
CREATE UNIQUE INDEX "stat_ret_periods_unique_key" ON "statutory_return_periods"("organization_id", "scheme_type", "period_code");

-- CreateIndex
CREATE UNIQUE INDEX "comp_calendars_org_fy_name_key" ON "compliance_calendars"("organization_id", "financial_year", "calendar_name");

-- CreateIndex
CREATE INDEX "comp_obligations_org_status_due_idx" ON "compliance_obligations"("organization_id", "status", "due_date");

-- CreateIndex
CREATE UNIQUE INDEX "compliance_obligation_payments_idempotency_key_key" ON "compliance_obligation_payments"("idempotency_key");

-- CreateIndex
CREATE INDEX "comp_obl_payments_obl_idx" ON "compliance_obligation_payments"("obligation_id");

-- CreateIndex
CREATE UNIQUE INDEX "compliance_documents_storage_key_key" ON "compliance_documents"("storage_key");

-- CreateIndex
CREATE INDEX "comp_docs_obl_idx" ON "compliance_documents"("obligation_id");

-- CreateIndex
CREATE UNIQUE INDEX "compliance_reminders_idempotency_key_key" ON "compliance_reminders"("idempotency_key");

-- CreateIndex
CREATE INDEX "comp_reminders_obl_idx" ON "compliance_reminders"("obligation_id");

-- AddForeignKey
ALTER TABLE "loan_code_counters" ADD CONSTRAINT "loan_code_counters_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_types" ADD CONSTRAINT "loan_types_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_policies" ADD CONSTRAINT "loan_policies_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_policies" ADD CONSTRAINT "loan_policies_loan_type_id_fkey" FOREIGN KEY ("loan_type_id") REFERENCES "loan_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_policy_versions" ADD CONSTRAINT "loan_policy_versions_policy_id_fkey" FOREIGN KEY ("policy_id") REFERENCES "loan_policies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_loan_applications" ADD CONSTRAINT "employee_loan_applications_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_loan_applications" ADD CONSTRAINT "employee_loan_applications_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_loan_applications" ADD CONSTRAINT "employee_loan_applications_payroll_branch_id_fkey" FOREIGN KEY ("payroll_branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_loan_applications" ADD CONSTRAINT "employee_loan_applications_loan_type_id_fkey" FOREIGN KEY ("loan_type_id") REFERENCES "loan_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_loan_applications" ADD CONSTRAINT "employee_loan_applications_policy_version_id_fkey" FOREIGN KEY ("policy_version_id") REFERENCES "loan_policy_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_loans" ADD CONSTRAINT "employee_loans_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_loans" ADD CONSTRAINT "employee_loans_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_loans" ADD CONSTRAINT "employee_loans_payroll_branch_id_fkey" FOREIGN KEY ("payroll_branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_loans" ADD CONSTRAINT "employee_loans_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "employee_loan_applications"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_loans" ADD CONSTRAINT "employee_loans_loan_type_id_fkey" FOREIGN KEY ("loan_type_id") REFERENCES "loan_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_loans" ADD CONSTRAINT "employee_loans_policy_version_id_fkey" FOREIGN KEY ("policy_version_id") REFERENCES "loan_policy_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_disbursements" ADD CONSTRAINT "loan_disbursements_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_disbursements" ADD CONSTRAINT "loan_disbursements_loan_id_fkey" FOREIGN KEY ("loan_id") REFERENCES "employee_loans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_repayment_schedules" ADD CONSTRAINT "loan_repayment_schedules_loan_id_fkey" FOREIGN KEY ("loan_id") REFERENCES "employee_loans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_repayments" ADD CONSTRAINT "loan_repayments_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_repayments" ADD CONSTRAINT "loan_repayments_loan_id_fkey" FOREIGN KEY ("loan_id") REFERENCES "employee_loans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_repayments" ADD CONSTRAINT "loan_repayments_schedule_id_fkey" FOREIGN KEY ("schedule_id") REFERENCES "loan_repayment_schedules"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_ledger_entries" ADD CONSTRAINT "loan_ledger_entries_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_ledger_entries" ADD CONSTRAINT "loan_ledger_entries_loan_id_fkey" FOREIGN KEY ("loan_id") REFERENCES "employee_loans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_adjustments" ADD CONSTRAINT "loan_adjustments_loan_id_fkey" FOREIGN KEY ("loan_id") REFERENCES "employee_loans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_restructures" ADD CONSTRAINT "loan_restructures_loan_id_fkey" FOREIGN KEY ("loan_id") REFERENCES "employee_loans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_attachments" ADD CONSTRAINT "loan_attachments_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "employee_loan_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_attachments" ADD CONSTRAINT "loan_attachments_loan_id_fkey" FOREIGN KEY ("loan_id") REFERENCES "employee_loans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_code_counters" ADD CONSTRAINT "expense_code_counters_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_categories" ADD CONSTRAINT "expense_categories_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_policies" ADD CONSTRAINT "expense_policies_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_policies" ADD CONSTRAINT "expense_policies_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "expense_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_policy_versions" ADD CONSTRAINT "expense_policy_versions_policy_id_fkey" FOREIGN KEY ("policy_id") REFERENCES "expense_policies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_claims" ADD CONSTRAINT "expense_claims_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_claims" ADD CONSTRAINT "expense_claims_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_claims" ADD CONSTRAINT "expense_claims_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_claim_items" ADD CONSTRAINT "expense_claim_items_claim_id_fkey" FOREIGN KEY ("claim_id") REFERENCES "expense_claims"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_claim_items" ADD CONSTRAINT "expense_claim_items_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "expense_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_attachments" ADD CONSTRAINT "expense_attachments_claim_id_fkey" FOREIGN KEY ("claim_id") REFERENCES "expense_claims"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_attachments" ADD CONSTRAINT "expense_attachments_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "expense_claim_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_approvals" ADD CONSTRAINT "expense_approvals_claim_id_fkey" FOREIGN KEY ("claim_id") REFERENCES "expense_claims"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_payments" ADD CONSTRAINT "expense_payments_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_payments" ADD CONSTRAINT "expense_payments_claim_id_fkey" FOREIGN KEY ("claim_id") REFERENCES "expense_claims"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_ledger_entries" ADD CONSTRAINT "expense_ledger_entries_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_ledger_entries" ADD CONSTRAINT "expense_ledger_entries_claim_id_fkey" FOREIGN KEY ("claim_id") REFERENCES "expense_claims"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_budget_reservations" ADD CONSTRAINT "expense_budget_reservations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_budget_reservations" ADD CONSTRAINT "expense_budget_reservations_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_budget_reservations" ADD CONSTRAINT "expense_budget_reservations_policy_version_id_fkey" FOREIGN KEY ("policy_version_id") REFERENCES "expense_policy_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_budget_reservations" ADD CONSTRAINT "expense_budget_reservations_claim_id_fkey" FOREIGN KEY ("claim_id") REFERENCES "expense_claims"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bonus_code_counters" ADD CONSTRAINT "bonus_code_counters_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compensation_award_types" ADD CONSTRAINT "compensation_award_types_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bonus_policies" ADD CONSTRAINT "bonus_policies_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bonus_policies" ADD CONSTRAINT "bonus_policies_award_type_id_fkey" FOREIGN KEY ("award_type_id") REFERENCES "compensation_award_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bonus_policy_versions" ADD CONSTRAINT "bonus_policy_versions_policy_id_fkey" FOREIGN KEY ("policy_id") REFERENCES "bonus_policies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bonus_applicabilities" ADD CONSTRAINT "bonus_applicabilities_policy_version_id_fkey" FOREIGN KEY ("policy_version_id") REFERENCES "bonus_policy_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incentive_rules" ADD CONSTRAINT "incentive_rules_policy_version_id_fkey" FOREIGN KEY ("policy_version_id") REFERENCES "bonus_policy_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incentive_slabs" ADD CONSTRAINT "incentive_slabs_rule_id_fkey" FOREIGN KEY ("rule_id") REFERENCES "incentive_rules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incentive_metric_inputs" ADD CONSTRAINT "incentive_metric_inputs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incentive_metric_inputs" ADD CONSTRAINT "incentive_metric_inputs_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_bonus_awards" ADD CONSTRAINT "employee_bonus_awards_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_bonus_awards" ADD CONSTRAINT "employee_bonus_awards_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_bonus_awards" ADD CONSTRAINT "employee_bonus_awards_payroll_branch_id_fkey" FOREIGN KEY ("payroll_branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_bonus_awards" ADD CONSTRAINT "employee_bonus_awards_policy_version_id_fkey" FOREIGN KEY ("policy_version_id") REFERENCES "bonus_policy_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_bonus_awards" ADD CONSTRAINT "employee_bonus_awards_target_payroll_period_id_fkey" FOREIGN KEY ("target_payroll_period_id") REFERENCES "payroll_periods"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bonus_calculation_snapshots" ADD CONSTRAINT "bonus_calculation_snapshots_award_id_fkey" FOREIGN KEY ("award_id") REFERENCES "employee_bonus_awards"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bonus_settlement_allocations" ADD CONSTRAINT "bonus_settlement_allocations_award_id_fkey" FOREIGN KEY ("award_id") REFERENCES "employee_bonus_awards"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "statutory_schemes" ADD CONSTRAINT "statutory_schemes_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "statutory_rule_versions" ADD CONSTRAINT "statutory_rule_versions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "statutory_rule_versions" ADD CONSTRAINT "statutory_rule_versions_scheme_id_fkey" FOREIGN KEY ("scheme_id") REFERENCES "statutory_schemes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "statutory_rate_slabs" ADD CONSTRAINT "statutory_rate_slabs_rule_version_id_fkey" FOREIGN KEY ("rule_version_id") REFERENCES "statutory_rule_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "statutory_wage_base_rules" ADD CONSTRAINT "statutory_wage_base_rules_rule_version_id_fkey" FOREIGN KEY ("rule_version_id") REFERENCES "statutory_rule_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "statutory_applicabilities" ADD CONSTRAINT "statutory_applicabilities_rule_version_id_fkey" FOREIGN KEY ("rule_version_id") REFERENCES "statutory_rule_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "establishment_registrations" ADD CONSTRAINT "establishment_registrations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "establishment_registrations" ADD CONSTRAINT "establishment_registrations_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_statutory_profiles" ADD CONSTRAINT "employee_statutory_profiles_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_statutory_profiles" ADD CONSTRAINT "employee_statutory_profiles_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_statutory_enrollments" ADD CONSTRAINT "employee_statutory_enrollments_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_statutory_enrollments" ADD CONSTRAINT "employee_statutory_enrollments_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_statutory_enrollments" ADD CONSTRAINT "employee_statutory_enrollments_scheme_id_fkey" FOREIGN KEY ("scheme_id") REFERENCES "statutory_schemes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_tax_declarations" ADD CONSTRAINT "employee_tax_declarations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_tax_declarations" ADD CONSTRAINT "employee_tax_declarations_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_tax_declaration_items" ADD CONSTRAINT "employee_tax_declaration_items_declaration_id_fkey" FOREIGN KEY ("declaration_id") REFERENCES "employee_tax_declarations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tax_declaration_proofs" ADD CONSTRAINT "tax_declaration_proofs_declaration_id_fkey" FOREIGN KEY ("declaration_id") REFERENCES "employee_tax_declarations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tax_declaration_proofs" ADD CONSTRAINT "tax_declaration_proofs_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "employee_tax_declaration_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tax_declaration_reviews" ADD CONSTRAINT "tax_declaration_reviews_declaration_id_fkey" FOREIGN KEY ("declaration_id") REFERENCES "employee_tax_declarations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_previous_employer_tax_records" ADD CONSTRAINT "employee_previous_employer_tax_records_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_previous_employer_tax_records" ADD CONSTRAINT "employee_previous_employer_tax_records_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "statutory_calculations" ADD CONSTRAINT "statutory_calculations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "statutory_calculations" ADD CONSTRAINT "statutory_calculations_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "statutory_calculations" ADD CONSTRAINT "statutory_calculations_payroll_period_id_fkey" FOREIGN KEY ("payroll_period_id") REFERENCES "payroll_periods"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "statutory_contributions" ADD CONSTRAINT "statutory_contributions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "statutory_contributions" ADD CONSTRAINT "statutory_contributions_calculation_id_fkey" FOREIGN KEY ("calculation_id") REFERENCES "statutory_calculations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "statutory_contributions" ADD CONSTRAINT "statutory_contributions_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "statutory_contributions" ADD CONSTRAINT "statutory_contributions_rule_version_id_fkey" FOREIGN KEY ("rule_version_id") REFERENCES "statutory_rule_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "statutory_settlements" ADD CONSTRAINT "statutory_settlements_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "statutory_return_periods" ADD CONSTRAINT "statutory_return_periods_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compliance_calendars" ADD CONSTRAINT "compliance_calendars_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compliance_obligations" ADD CONSTRAINT "compliance_obligations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compliance_obligations" ADD CONSTRAINT "compliance_obligations_calendar_id_fkey" FOREIGN KEY ("calendar_id") REFERENCES "compliance_calendars"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compliance_obligations" ADD CONSTRAINT "compliance_obligations_scheme_id_fkey" FOREIGN KEY ("scheme_id") REFERENCES "statutory_schemes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compliance_obligations" ADD CONSTRAINT "compliance_obligations_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compliance_obligation_payments" ADD CONSTRAINT "compliance_obligation_payments_obligation_id_fkey" FOREIGN KEY ("obligation_id") REFERENCES "compliance_obligations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compliance_documents" ADD CONSTRAINT "compliance_documents_obligation_id_fkey" FOREIGN KEY ("obligation_id") REFERENCES "compliance_obligations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compliance_reminders" ADD CONSTRAINT "compliance_reminders_obligation_id_fkey" FOREIGN KEY ("obligation_id") REFERENCES "compliance_obligations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ==============================================================================
-- Phase 12 PostgreSQL Financial Integrity CHECK Constraints
-- ==============================================================================

ALTER TABLE "employee_loans"
  ADD CONSTRAINT "chk_emp_loans_positive_principal" CHECK ("approved_principal" > 0),
  ADD CONSTRAINT "chk_emp_loans_non_neg_outstanding" CHECK ("outstanding_principal" >= 0 AND "outstanding_interest" >= 0 AND "outstanding_amount" >= 0),
  ADD CONSTRAINT "chk_emp_loans_non_neg_disbursed" CHECK ("disbursed_amount" >= 0 AND "repayment_months" >= 1);

ALTER TABLE "loan_disbursements"
  ADD CONSTRAINT "chk_loan_disb_positive_amount" CHECK ("disbursed_amount" > 0 AND "approved_amount" > 0);

ALTER TABLE "loan_repayment_schedules"
  ADD CONSTRAINT "chk_loan_sched_non_neg" CHECK ("principal_component" >= 0 AND "interest_component" >= 0 AND "installment_amount" >= 0 AND "amount_paid" >= 0 AND "remaining_balance" >= 0 AND "remaining_principal" >= 0);

ALTER TABLE "loan_repayments"
  ADD CONSTRAINT "chk_loan_repay_positive" CHECK ("amount" > 0 AND "principal_paid" >= 0 AND "interest_paid" >= 0);

ALTER TABLE "expense_claims"
  ADD CONSTRAINT "chk_exp_claims_non_neg" CHECK ("requested_amount" >= 0 AND "approved_amount" >= 0 AND "rejected_amount" >= 0 AND "reimbursed_amount" >= 0 AND "outstanding_amount" >= 0);

ALTER TABLE "expense_claim_items"
  ADD CONSTRAINT "chk_exp_items_positive" CHECK ("amount" > 0 AND "approved_amount" >= 0 AND "rejected_amount" >= 0);

ALTER TABLE "expense_payments"
  ADD CONSTRAINT "chk_exp_payments_positive" CHECK ("amount" > 0);

ALTER TABLE "expense_budget_reservations"
  ADD CONSTRAINT "chk_exp_budget_res_non_neg" CHECK ("reserved_amount" >= 0 AND "released_amount" >= 0 AND "released_amount" <= "reserved_amount");

ALTER TABLE "employee_bonus_awards"
  ADD CONSTRAINT "chk_bonus_awards_non_neg" CHECK ("calculated_amount" >= 0 AND "approved_amount" >= 0);

ALTER TABLE "statutory_contributions"
  ADD CONSTRAINT "chk_stat_contrib_non_neg" CHECK ("wage_base" >= 0 AND "employee_amount" >= 0 AND "employer_amount" >= 0 AND "eps_amount" >= 0 AND "edli_amount" >= 0 AND "admin_charges_amount" >= 0);

ALTER TABLE "compliance_obligations"
  ADD CONSTRAINT "chk_comp_obl_non_neg" CHECK ("calculated_liability" >= 0 AND "paid_amount" >= 0 AND "outstanding_amount" >= 0);

ALTER TABLE "compliance_obligation_payments"
  ADD CONSTRAINT "chk_comp_obl_pay_positive" CHECK ("amount" > 0);

-- Prevent duplicate active reimbursement consumption & duplicate statutory rule publishing ranges
CREATE UNIQUE INDEX "emp_tax_decl_unique_active_idx"
  ON "employee_tax_declarations" ("organization_id", "employee_profile_id", "tax_year");

CREATE INDEX "payroll_ext_input_src_rev_idx"
  ON "payroll_external_inputs" ("organization_id", "source_module", "external_ref_id");
