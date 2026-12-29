-- CreateEnum
CREATE TYPE "SalaryComponentType" AS ENUM ('EARNING', 'DEDUCTION', 'EMPLOYER_COST', 'INFORMATIONAL');

-- CreateEnum
CREATE TYPE "SalaryCalculationType" AS ENUM ('FIXED_AMOUNT', 'PERCENTAGE_OF_COMPONENT', 'PERCENTAGE_OF_DEFINED_BASE', 'PERCENTAGE_OF_TARGET_GROSS', 'PER_DAY_RATE', 'PER_HOUR_RATE', 'OVERTIME_RATE', 'APPROVED_VARIABLE_AMOUNT');

-- CreateEnum
CREATE TYPE "SalaryBasis" AS ENUM ('MONTHLY', 'DAILY', 'HOURLY');

-- CreateEnum
CREATE TYPE "SalaryStructureVersionStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "SalaryStructureStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "SalaryApplicabilityType" AS ENUM ('ORGANIZATION', 'BRANCH', 'DEPARTMENT', 'DESIGNATION', 'EMPLOYMENT_TYPE', 'EMPLOYEE');

-- CreateEnum
CREATE TYPE "SalaryAssignmentStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'ACTIVE', 'SUPERSEDED', 'CANCELLED', 'REJECTED');

-- CreateEnum
CREATE TYPE "SalaryRevisionType" AS ENUM ('NEW_ASSIGNMENT', 'INCREASE', 'DECREASE', 'COMPONENT_REVISION', 'STRUCTURE_CHANGE');

-- CreateEnum
CREATE TYPE "SalaryRevisionStatus" AS ENUM ('PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'APPLIED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SalaryPaymentMode" AS ENUM ('BANK_TRANSFER', 'CASH', 'CHEQUE');

-- CreateEnum
CREATE TYPE "BankAccountType" AS ENUM ('SAVINGS', 'CURRENT', 'SALARY', 'OTHER');

-- CreateEnum
CREATE TYPE "BankVerificationStatus" AS ENUM ('PENDING_VERIFICATION', 'VERIFIED', 'REJECTED', 'INACTIVE', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "PayrollProrationBasis" AS ENUM ('ACTUAL_CALENDAR_DAYS', 'SCHEDULED_WORKING_DAYS', 'CONFIGURED_FIXED_DIVISOR', 'SCHEDULED_WORKING_SECONDS');

-- CreateEnum
CREATE TYPE "PayrollRoundingMethod" AS ENUM ('HALF_UP', 'HALF_EVEN', 'ROUND_UP', 'ROUND_DOWN', 'NEAREST_RUPEE', 'NEAREST_5', 'NEAREST_10');

-- CreateEnum
CREATE TYPE "UnpaidLeaveRepresentation" AS ENUM ('FULL_SALARY_WITH_DEDUCTION', 'DIRECT_PRORATION');

-- CreateEnum
CREATE TYPE "PayrollOvertimeBase" AS ENUM ('CONFIGURED_HOURLY_RATE', 'SALARY_DERIVED_HOURLY_RATE', 'BASIC_DERIVED_HOURLY_RATE');

-- CreateEnum
CREATE TYPE "PayrollPolicyVersionStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "PayrollPeriodStatus" AS ENUM ('OPEN', 'VALIDATING', 'LOCKED', 'CLOSED');

-- CreateEnum
CREATE TYPE "PayrollRunType" AS ENUM ('REGULAR', 'CORRECTION', 'OFF_CYCLE', 'ARREARS');

-- CreateEnum
CREATE TYPE "PayrollRunStatus" AS ENUM ('DRAFT', 'VALIDATING', 'CALCULATING', 'CALCULATED', 'UNDER_REVIEW', 'CHANGES_REQUESTED', 'APPROVED', 'LOCKED', 'PARTIALLY_PAID', 'PAID', 'CANCELLED', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "PayrollPaymentStatus" AS ENUM ('UNPAID', 'PAYMENT_PENDING', 'PARTIALLY_PAID', 'PAID', 'FAILED', 'HELD', 'REVERSED');

-- CreateEnum
CREATE TYPE "PayrollAdjustmentType" AS ENUM ('ADDITIONAL_EARNING', 'AUTHORIZED_DEDUCTION', 'ARREARS', 'CORRECTION', 'PREVIOUS_PERIOD_ADJUSTMENT', 'ROUNDING_ADJUSTMENT');

-- CreateEnum
CREATE TYPE "PayrollAdjustmentStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'INCLUDED', 'SETTLED', 'REVERSED');

-- CreateEnum
CREATE TYPE "PayrollHoldStatus" AS ENUM ('PENDING_APPROVAL', 'HELD', 'RELEASED', 'REJECTED');

-- CreateEnum
CREATE TYPE "PayrollPaymentRecordStatus" AS ENUM ('PAYMENT_PENDING', 'PAID', 'FAILED', 'REVERSED');

-- CreateEnum
CREATE TYPE "PayrollExportType" AS ENUM ('BANK_TRANSFER_CSV', 'BANK_TRANSFER_XLSX', 'SALARY_REGISTER_CSV', 'SALARY_REGISTER_XLSX', 'PAYROLL_REPORT_CSV', 'PAYROLL_REPORT_XLSX', 'PAYROLL_SUMMARY_PDF');

-- CreateEnum
CREATE TYPE "PayrollExportStatus" AS ENUM ('PREVIEW', 'GENERATED', 'CANCELLED', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "PayrollArrearsStatus" AS ENUM ('PENDING_REVIEW', 'APPROVED', 'INCLUDED', 'SETTLED', 'REVERSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PayrollExternalInputCategory" AS ENUM ('STATUTORY_DEDUCTION', 'STATUTORY_EMPLOYER_CONTRIBUTION', 'LOAN_RECOVERY', 'SALARY_ADVANCE_RECOVERY', 'REIMBURSEMENT', 'BONUS_INCENTIVE', 'OTHER_VERIFIED_INPUT');

-- CreateEnum
CREATE TYPE "PayrollExternalInputStatus" AS ENUM ('PENDING_VERIFICATION', 'VERIFIED', 'MISSING_REQUIRED', 'CONSUMED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PayrollOvertimeReservationStatus" AS ENUM ('DRAFT_RESERVED', 'COMMITTED', 'SETTLED', 'RELEASED');

-- CreateEnum
CREATE TYPE "PayslipStatus" AS ENUM ('DRAFT', 'GENERATED', 'PUBLISHED', 'REVOKED', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "PayrollJobType" AS ENUM ('BULK_SALARY_ASSIGN', 'PAYROLL_VALIDATION', 'PAYROLL_CALCULATION', 'PAYROLL_RECALCULATION', 'PAYSLIP_GENERATION', 'PAYSLIP_NOTIFICATION', 'PAYMENT_RECONCILIATION');

-- CreateEnum
CREATE TYPE "PayrollJobStatus" AS ENUM ('QUEUED', 'RUNNING', 'COMPLETED', 'COMPLETED_WITH_ERRORS', 'FAILED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ApprovalRequestType" ADD VALUE 'SALARY_ASSIGNMENT';
ALTER TYPE "ApprovalRequestType" ADD VALUE 'SALARY_REVISION';
ALTER TYPE "ApprovalRequestType" ADD VALUE 'PAYROLL_RUN';
ALTER TYPE "ApprovalRequestType" ADD VALUE 'PAYROLL_ADJUSTMENT';
ALTER TYPE "ApprovalRequestType" ADD VALUE 'PAYROLL_HOLD';
ALTER TYPE "ApprovalRequestType" ADD VALUE 'PAYROLL_CORRECTION';
ALTER TYPE "ApprovalRequestType" ADD VALUE 'BANK_ACCOUNT_CHANGE';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'SALARY_COMPONENT_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'SALARY_COMPONENT_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'SALARY_COMPONENT_STATUS_CHANGED';
ALTER TYPE "AuditAction" ADD VALUE 'SALARY_COMPONENT_DELETED';
ALTER TYPE "AuditAction" ADD VALUE 'SALARY_COMPONENT_RESTORED';
ALTER TYPE "AuditAction" ADD VALUE 'SALARY_STRUCTURE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'SALARY_STRUCTURE_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'SALARY_STRUCTURE_VERSION_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'SALARY_STRUCTURE_PUBLISHED';
ALTER TYPE "AuditAction" ADD VALUE 'SALARY_STRUCTURE_STATUS_CHANGED';
ALTER TYPE "AuditAction" ADD VALUE 'SALARY_STRUCTURE_DUPLICATED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_SALARY_ASSIGNED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_SALARY_REVISED';
ALTER TYPE "AuditAction" ADD VALUE 'SALARY_REVISION_APPROVED';
ALTER TYPE "AuditAction" ADD VALUE 'SALARY_REVISION_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE 'BANK_ACCOUNT_SUBMITTED';
ALTER TYPE "AuditAction" ADD VALUE 'BANK_ACCOUNT_VERIFIED';
ALTER TYPE "AuditAction" ADD VALUE 'BANK_ACCOUNT_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE 'BANK_ACCOUNT_CHANGED';
ALTER TYPE "AuditAction" ADD VALUE 'BANK_ACCOUNT_PRIMARY_CHANGED';
ALTER TYPE "AuditAction" ADD VALUE 'BANK_ACCOUNT_DEACTIVATED';
ALTER TYPE "AuditAction" ADD VALUE 'BANK_PROOF_ACCESSED';
ALTER TYPE "AuditAction" ADD VALUE 'PAYROLL_POLICY_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'PAYROLL_POLICY_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'PAYROLL_POLICY_VERSION_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'PAYROLL_POLICY_PUBLISHED';
ALTER TYPE "AuditAction" ADD VALUE 'PAYROLL_PERIOD_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'PAYROLL_PERIOD_VALIDATED';
ALTER TYPE "AuditAction" ADD VALUE 'PAYROLL_RUN_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'PAYROLL_CALCULATED';
ALTER TYPE "AuditAction" ADD VALUE 'PAYROLL_RECALCULATED';
ALTER TYPE "AuditAction" ADD VALUE 'PAYROLL_SUBMITTED';
ALTER TYPE "AuditAction" ADD VALUE 'PAYROLL_APPROVED';
ALTER TYPE "AuditAction" ADD VALUE 'PAYROLL_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE 'PAYROLL_CHANGES_REQUESTED';
ALTER TYPE "AuditAction" ADD VALUE 'PAYROLL_LOCKED';
ALTER TYPE "AuditAction" ADD VALUE 'PAYROLL_CANCELLED';
ALTER TYPE "AuditAction" ADD VALUE 'PAYROLL_CORRECTION_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'PAYROLL_ADJUSTMENT_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'PAYROLL_ADJUSTMENT_APPROVED';
ALTER TYPE "AuditAction" ADD VALUE 'PAYROLL_ADJUSTMENT_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE 'SALARY_HELD';
ALTER TYPE "AuditAction" ADD VALUE 'SALARY_RELEASED';
ALTER TYPE "AuditAction" ADD VALUE 'PAYMENT_RECORDED';
ALTER TYPE "AuditAction" ADD VALUE 'PAYMENT_REVERSED';
ALTER TYPE "AuditAction" ADD VALUE 'BANK_EXPORT_GENERATED';
ALTER TYPE "AuditAction" ADD VALUE 'BANK_EXPORT_DOWNLOADED';
ALTER TYPE "AuditAction" ADD VALUE 'BANK_EXPORT_CANCELLED';
ALTER TYPE "AuditAction" ADD VALUE 'PAYSLIP_GENERATED';
ALTER TYPE "AuditAction" ADD VALUE 'PAYSLIP_PUBLISHED';
ALTER TYPE "AuditAction" ADD VALUE 'PAYSLIP_DOWNLOADED';
ALTER TYPE "AuditAction" ADD VALUE 'PAYSLIP_REISSUED';
ALTER TYPE "AuditAction" ADD VALUE 'PAYSLIP_REVOKED';
ALTER TYPE "AuditAction" ADD VALUE 'PAYSLIP_NOTIFICATION_SENT';
ALTER TYPE "AuditAction" ADD VALUE 'PAYROLL_REPORT_EXPORTED';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "HrmsCapability" ADD VALUE 'HR_SALARY_COMPONENTS';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_SALARY_STRUCTURES';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_SALARY_ASSIGNMENT';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_SALARY_VIEW';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_SALARY_REVISION';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_BANK_DETAILS';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_BANK_VERIFICATION';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_BANK_SENSITIVE_VIEW';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_PAYROLL_PROCESSING';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_PAYROLL_REVIEW';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_PAYROLL_APPROVAL';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_PAYROLL_LOCK';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_PAYROLL_ADJUSTMENT';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_PAYROLL_HOLD_RELEASE';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_PAYROLL_PAYMENT_RECORDING';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_PAYROLL_REPORT_EXPORT';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_BANK_TRANSFER_EXPORT';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_PAYSLIP_GENERATION';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_PAYSLIP_MANAGEMENT';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_PAYROLL_SETTINGS';

-- CreateTable
CREATE TABLE "salary_component_code_counters" (
    "organization_id" UUID NOT NULL,
    "last_value" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "salary_component_code_counters_pkey" PRIMARY KEY ("organization_id")
);

-- CreateTable
CREATE TABLE "salary_components" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "component_code" TEXT NOT NULL,
    "component_name" TEXT NOT NULL,
    "normalized_name" TEXT NOT NULL,
    "component_type" "SalaryComponentType" NOT NULL,
    "calculation_type" "SalaryCalculationType" NOT NULL,
    "description" TEXT,
    "is_recurring" BOOLEAN NOT NULL DEFAULT true,
    "is_proratable" BOOLEAN NOT NULL DEFAULT true,
    "include_in_gross" BOOLEAN NOT NULL DEFAULT false,
    "include_in_ctc" BOOLEAN NOT NULL DEFAULT false,
    "affects_net_pay" BOOLEAN NOT NULL DEFAULT false,
    "is_taxable_metadata" BOOLEAN NOT NULL DEFAULT false,
    "is_statutory_component" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "display_order" INTEGER NOT NULL DEFAULT 0,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "salary_components_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "salary_structure_code_counters" (
    "organization_id" UUID NOT NULL,
    "last_value" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "salary_structure_code_counters_pkey" PRIMARY KEY ("organization_id")
);

-- CreateTable
CREATE TABLE "salary_structures" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "structure_code" TEXT NOT NULL,
    "structure_name" TEXT NOT NULL,
    "normalized_name" TEXT NOT NULL,
    "description" TEXT,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "payment_frequency" TEXT NOT NULL DEFAULT 'MONTHLY',
    "salary_basis" "SalaryBasis" NOT NULL DEFAULT 'MONTHLY',
    "status" "SalaryStructureStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "salary_structures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "salary_structure_versions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "salary_structure_id" UUID NOT NULL,
    "version_number" INTEGER NOT NULL,
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "status" "SalaryStructureVersionStatus" NOT NULL DEFAULT 'DRAFT',
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "salary_basis" "SalaryBasis" NOT NULL DEFAULT 'MONTHLY',
    "change_notes" TEXT,
    "approval_request_id" UUID,
    "created_by" UUID NOT NULL,
    "published_by" UUID,
    "published_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "salary_structure_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "salary_structure_components" (
    "id" UUID NOT NULL,
    "salary_structure_version_id" UUID NOT NULL,
    "salary_component_id" UUID NOT NULL,
    "calculation_type" "SalaryCalculationType" NOT NULL,
    "fixed_amount" DECIMAL(18,4),
    "percentage_value" DECIMAL(8,4),
    "base_component_id" UUID,
    "base_component_ids" JSONB,
    "per_day_rate" DECIMAL(18,4),
    "per_hour_rate" DECIMAL(18,4),
    "overtime_multiplier" DECIMAL(8,4),
    "min_amount" DECIMAL(18,2),
    "max_amount" DECIMAL(18,2),
    "is_proratable_override" BOOLEAN,
    "is_mandatory" BOOLEAN NOT NULL DEFAULT false,
    "display_order" INTEGER NOT NULL DEFAULT 0,
    "formula_config" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "salary_structure_components_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "salary_structure_applicabilities" (
    "id" UUID NOT NULL,
    "salary_structure_id" UUID NOT NULL,
    "applicability_type" "SalaryApplicabilityType" NOT NULL,
    "branch_id" UUID,
    "department_id" UUID,
    "designation_id" UUID,
    "employment_type" "EmploymentType",
    "employee_profile_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "salary_structure_applicabilities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_salary_assignments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "payroll_branch_id" UUID NOT NULL,
    "salary_structure_version_id" UUID NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "salary_basis" "SalaryBasis" NOT NULL DEFAULT 'MONTHLY',
    "monthly_gross" DECIMAL(18,2),
    "monthly_deductions" DECIMAL(18,2),
    "monthly_employer_cost" DECIMAL(18,2),
    "monthly_non_cash_benefits" DECIMAL(18,2),
    "annualized_recurring_cost" DECIMAL(18,2),
    "annual_ctc" DECIMAL(18,2),
    "daily_rate" DECIMAL(18,4),
    "hourly_rate" DECIMAL(18,4),
    "target_gross_input" DECIMAL(18,2),
    "payment_mode" "SalaryPaymentMode" NOT NULL DEFAULT 'BANK_TRANSFER',
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "revision_reason" TEXT,
    "previous_assignment_id" UUID,
    "calculation_snapshot" JSONB,
    "approval_request_id" UUID,
    "approved_by" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "status" "SalaryAssignmentStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "employee_salary_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_salary_component_overrides" (
    "id" UUID NOT NULL,
    "salary_assignment_id" UUID NOT NULL,
    "salary_component_id" UUID NOT NULL,
    "calculation_type" "SalaryCalculationType",
    "fixed_amount" DECIMAL(18,4),
    "percentage_value" DECIMAL(8,4),
    "per_day_rate" DECIMAL(18,4),
    "per_hour_rate" DECIMAL(18,4),
    "overtime_multiplier" DECIMAL(8,4),
    "reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_salary_component_overrides_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "salary_revision_requests" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "payroll_branch_id" UUID NOT NULL,
    "previous_assignment_id" UUID,
    "salary_structure_version_id" UUID NOT NULL,
    "revision_type" "SalaryRevisionType" NOT NULL,
    "effective_from" DATE NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "salary_basis" "SalaryBasis" NOT NULL DEFAULT 'MONTHLY',
    "target_gross_input" DECIMAL(18,2),
    "daily_rate" DECIMAL(18,4),
    "hourly_rate" DECIMAL(18,4),
    "payment_mode" "SalaryPaymentMode" NOT NULL DEFAULT 'BANK_TRANSFER',
    "overrides_json" JSONB,
    "preview_snapshot" JSONB,
    "previous_monthly_gross" DECIMAL(18,2),
    "proposed_monthly_gross" DECIMAL(18,2),
    "reason" TEXT NOT NULL,
    "rejection_reason" TEXT,
    "approval_request_id" UUID,
    "resulting_assignment_id" UUID,
    "affects_locked_payroll" BOOLEAN NOT NULL DEFAULT false,
    "status" "SalaryRevisionStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
    "requested_by" UUID NOT NULL,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "salary_revision_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_bank_accounts" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "account_holder_name" TEXT NOT NULL,
    "bank_name" TEXT NOT NULL,
    "encrypted_account_number" TEXT NOT NULL,
    "account_number_last_four" TEXT NOT NULL,
    "account_fingerprint" TEXT NOT NULL,
    "encryption_key_version" INTEGER NOT NULL DEFAULT 1,
    "ifsc_code" TEXT NOT NULL,
    "branch_name" TEXT NOT NULL,
    "account_type" "BankAccountType" NOT NULL,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "requested_primary" BOOLEAN NOT NULL DEFAULT false,
    "verification_status" "BankVerificationStatus" NOT NULL DEFAULT 'PENDING_VERIFICATION',
    "external_verified" BOOLEAN NOT NULL DEFAULT false,
    "shared_account_flagged" BOOLEAN NOT NULL DEFAULT false,
    "shared_account_note" TEXT,
    "replaces_account_id" UUID,
    "remarks" TEXT,
    "submitted_by" UUID NOT NULL,
    "verified_by" UUID,
    "verified_at" TIMESTAMPTZ(3),
    "rejection_reason" TEXT,
    "bank_proof_storage_key" TEXT NOT NULL,
    "bank_proof_original_name" TEXT NOT NULL,
    "bank_proof_mime_type" TEXT NOT NULL,
    "bank_proof_size" INTEGER NOT NULL,
    "bank_proof_scan_status" TEXT NOT NULL DEFAULT 'UNSCANNED',
    "bank_proof_encrypted" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deactivated_at" TIMESTAMPTZ(3),

    CONSTRAINT "employee_bank_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_bank_account_history" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "bank_account_id" UUID NOT NULL,
    "event_type" TEXT NOT NULL,
    "previous_status" "BankVerificationStatus",
    "new_status" "BankVerificationStatus",
    "actor_user_id" UUID NOT NULL,
    "reason" TEXT,
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_bank_account_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_policies" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID,
    "policy_name" TEXT NOT NULL,
    "normalized_name" TEXT NOT NULL,
    "description" TEXT,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payroll_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_policy_versions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "payroll_policy_id" UUID NOT NULL,
    "version_number" INTEGER NOT NULL,
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "status" "PayrollPolicyVersionStatus" NOT NULL DEFAULT 'DRAFT',
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "payroll_frequency" TEXT NOT NULL DEFAULT 'MONTHLY',
    "salary_period_start_day" INTEGER NOT NULL DEFAULT 1,
    "salary_period_end_day" INTEGER,
    "attendance_cutoff_day" INTEGER,
    "payment_day" INTEGER,
    "proration_basis" "PayrollProrationBasis" NOT NULL,
    "configured_fixed_divisor" DECIMAL(8,4),
    "rounding_method" "PayrollRoundingMethod" NOT NULL DEFAULT 'HALF_UP',
    "rounding_scale" INTEGER NOT NULL DEFAULT 2,
    "unpaid_leave_representation" "UnpaidLeaveRepresentation" NOT NULL DEFAULT 'FULL_SALARY_WITH_DEDUCTION',
    "overtime_calculation_base" "PayrollOvertimeBase" NOT NULL DEFAULT 'CONFIGURED_HOURLY_RATE',
    "default_overtime_hourly_rate" DECIMAL(18,4),
    "default_overtime_multiplier" DECIMAL(8,4),
    "partial_paid_leave_ratio" DECIMAL(6,4),
    "variable_input_cutoff_days_before" INTEGER,
    "require_approval_workflow" BOOLEAN NOT NULL DEFAULT true,
    "require_maker_checker" BOOLEAN NOT NULL DEFAULT true,
    "require_verified_bank_for_export" BOOLEAN NOT NULL DEFAULT true,
    "require_verified_bank_for_payment" BOOLEAN NOT NULL DEFAULT true,
    "require_statutory_inputs_verified" BOOLEAN NOT NULL DEFAULT false,
    "allow_lock_with_pending_review" BOOLEAN NOT NULL DEFAULT false,
    "auto_lock_after_approval" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "created_by" UUID NOT NULL,
    "published_by" UUID,
    "published_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payroll_policy_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_code_counters" (
    "organization_id" UUID NOT NULL,
    "period_key" TEXT NOT NULL,
    "last_value" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payroll_code_counters_pkey" PRIMARY KEY ("organization_id","period_key")
);

-- CreateTable
CREATE TABLE "payroll_periods" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "period_code" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "period_start" DATE NOT NULL,
    "period_end" DATE NOT NULL,
    "attendance_cutoff" DATE NOT NULL,
    "payment_date" DATE NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "status" "PayrollPeriodStatus" NOT NULL DEFAULT 'OPEN',
    "validation_result" JSONB,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payroll_periods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_runs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "payroll_period_id" UUID NOT NULL,
    "payroll_policy_version_id" UUID,
    "payroll_code" TEXT NOT NULL,
    "branch_id" UUID,
    "revision_number" INTEGER NOT NULL DEFAULT 1,
    "previous_run_id" UUID,
    "run_type" "PayrollRunType" NOT NULL DEFAULT 'REGULAR',
    "status" "PayrollRunStatus" NOT NULL DEFAULT 'DRAFT',
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "employee_count" INTEGER NOT NULL DEFAULT 0,
    "blocker_count" INTEGER NOT NULL DEFAULT 0,
    "total_gross" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_variable_earnings" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_earnings" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_deductions" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_net_pay" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_employer_cost" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_paid_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_held_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_outstanding" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "calculation_version" INTEGER NOT NULL DEFAULT 0,
    "source_revision_hash" TEXT,
    "notes" TEXT,
    "rejection_reason" TEXT,
    "changes_requested_note" TEXT,
    "approval_request_id" UUID,
    "calculated_at" TIMESTAMPTZ(3),
    "submitted_at" TIMESTAMPTZ(3),
    "submitted_by" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "approved_by" UUID,
    "locked_at" TIMESTAMPTZ(3),
    "locked_by" UUID,
    "cancelled_at" TIMESTAMPTZ(3),
    "cancelled_by" UUID,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payroll_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_run_employees" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "payroll_run_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "payroll_branch_id" UUID NOT NULL,
    "salary_assignment_id" UUID,
    "salary_structure_version_id" UUID,
    "bank_account_id" UUID,
    "payment_mode" "SalaryPaymentMode" NOT NULL DEFAULT 'BANK_TRANSFER',
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "calendar_days" INTEGER NOT NULL DEFAULT 0,
    "eligible_days" DECIMAL(10,4) NOT NULL DEFAULT 0,
    "scheduled_days" DECIMAL(10,4) NOT NULL DEFAULT 0,
    "scheduled_seconds" INTEGER NOT NULL DEFAULT 0,
    "worked_seconds" INTEGER NOT NULL DEFAULT 0,
    "present_units" DECIMAL(10,4) NOT NULL DEFAULT 0,
    "half_day_units" DECIMAL(10,4) NOT NULL DEFAULT 0,
    "paid_leave_units" DECIMAL(10,4) NOT NULL DEFAULT 0,
    "unpaid_leave_units" DECIMAL(10,4) NOT NULL DEFAULT 0,
    "partially_paid_leave_units" DECIMAL(10,4) NOT NULL DEFAULT 0,
    "paid_holiday_units" DECIMAL(10,4) NOT NULL DEFAULT 0,
    "weekly_off_units" DECIMAL(10,4) NOT NULL DEFAULT 0,
    "approved_overtime_seconds" INTEGER NOT NULL DEFAULT 0,
    "proration_divisor" DECIMAL(12,4) NOT NULL DEFAULT 0,
    "proration_basis" "PayrollProrationBasis",
    "gross_earnings" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "variable_earnings" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "overtime_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "adjustment_earnings" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_earnings" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "unpaid_absence_deduction" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "component_deductions" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "adjustment_deductions" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_deductions" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "rounding_adjustment" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "net_pay" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "employer_cost" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "paid_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "reversed_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "outstanding_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "payroll_status" TEXT NOT NULL DEFAULT 'DRAFT',
    "payment_status" "PayrollPaymentStatus" NOT NULL DEFAULT 'UNPAID',
    "is_held" BOOLEAN NOT NULL DEFAULT false,
    "has_blockers" BOOLEAN NOT NULL DEFAULT false,
    "blocking_reasons" JSONB NOT NULL DEFAULT '[]',
    "calculation_version" INTEGER NOT NULL DEFAULT 1,
    "source_revision" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payroll_run_employees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_run_employee_segments" (
    "id" UUID NOT NULL,
    "payroll_run_employee_id" UUID NOT NULL,
    "segment_index" INTEGER NOT NULL,
    "salary_assignment_id" UUID NOT NULL,
    "salary_structure_version_id" UUID NOT NULL,
    "segment_start" DATE NOT NULL,
    "segment_end" DATE NOT NULL,
    "eligible_days" DECIMAL(10,4) NOT NULL,
    "divisor" DECIMAL(12,4) NOT NULL,
    "proration_factor" DECIMAL(12,6) NOT NULL,
    "segment_gross" DECIMAL(18,2) NOT NULL,
    "segment_deductions" DECIMAL(18,2) NOT NULL,
    "segment_employer_cost" DECIMAL(18,2) NOT NULL,
    "breakdown_json" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payroll_run_employee_segments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_employee_components" (
    "id" UUID NOT NULL,
    "payroll_run_employee_id" UUID NOT NULL,
    "salary_component_id" UUID,
    "segment_index" INTEGER,
    "component_code" TEXT NOT NULL,
    "component_name" TEXT NOT NULL,
    "component_type" "SalaryComponentType" NOT NULL,
    "calculation_type" "SalaryCalculationType" NOT NULL,
    "base_amount" DECIMAL(18,4),
    "rate_or_percentage" DECIMAL(12,4),
    "quantity" DECIMAL(12,4),
    "proration_factor" DECIMAL(12,6),
    "calculated_amount" DECIMAL(18,4) NOT NULL,
    "rounded_amount" DECIMAL(18,2) NOT NULL,
    "include_in_gross" BOOLEAN NOT NULL DEFAULT false,
    "include_in_ctc" BOOLEAN NOT NULL DEFAULT false,
    "affects_net_pay" BOOLEAN NOT NULL DEFAULT false,
    "source_reference" TEXT,
    "explanation" TEXT,
    "display_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payroll_employee_components_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_input_snapshots" (
    "id" UUID NOT NULL,
    "payroll_run_employee_id" UUID NOT NULL,
    "formula_version" TEXT NOT NULL DEFAULT '1.0.0',
    "employee_identity_json" JSONB NOT NULL,
    "salary_structure_json" JSONB NOT NULL,
    "attendance_summary_json" JSONB NOT NULL,
    "leave_summary_json" JSONB NOT NULL,
    "overtime_references_json" JSONB NOT NULL,
    "adjustment_refs_json" JSONB NOT NULL,
    "external_inputs_json" JSONB NOT NULL DEFAULT '[]',
    "bank_account_ref_json" JSONB,
    "policy_version_ref_json" JSONB,
    "calculation_inputs_json" JSONB NOT NULL,
    "totals_json" JSONB NOT NULL,
    "snapshot_hash" TEXT NOT NULL,
    "is_locked" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payroll_input_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_calculation_history" (
    "id" UUID NOT NULL,
    "payroll_run_id" UUID NOT NULL,
    "calculation_version" INTEGER NOT NULL,
    "employee_count" INTEGER NOT NULL,
    "blocker_count" INTEGER NOT NULL,
    "total_gross" DECIMAL(18,2) NOT NULL,
    "total_earnings" DECIMAL(18,2) NOT NULL,
    "total_deductions" DECIMAL(18,2) NOT NULL,
    "total_net_pay" DECIMAL(18,2) NOT NULL,
    "total_employer_cost" DECIMAL(18,2) NOT NULL,
    "source_revision_hash" TEXT,
    "reason" TEXT,
    "calculated_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payroll_calculation_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_overtime_reservations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "overtime_record_id" UUID NOT NULL,
    "payroll_run_id" UUID NOT NULL,
    "payroll_run_employee_id" UUID NOT NULL,
    "reserved_seconds" INTEGER NOT NULL,
    "hourly_rate" DECIMAL(18,4) NOT NULL,
    "multiplier" DECIMAL(8,4) NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "status" "PayrollOvertimeReservationStatus" NOT NULL DEFAULT 'DRAFT_RESERVED',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payroll_overtime_reservations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_adjustments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "payroll_period_id" UUID NOT NULL,
    "adjustment_type" "PayrollAdjustmentType" NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "reference_code" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "supporting_evidence" TEXT,
    "external_source_type" TEXT,
    "external_source_id" TEXT,
    "approval_request_id" UUID,
    "status" "PayrollAdjustmentStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
    "rejection_reason" TEXT,
    "included_in_run_id" UUID,
    "created_by" UUID NOT NULL,
    "approved_by" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payroll_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_approvals" (
    "id" UUID NOT NULL,
    "payroll_run_id" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "actor_user_id" UUID NOT NULL,
    "comments" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payroll_approvals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_holds" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "payroll_run_employee_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "held_amount" DECIMAL(18,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "remarks" TEXT,
    "supporting_doc_ref" TEXT,
    "status" "PayrollHoldStatus" NOT NULL DEFAULT 'HELD',
    "approval_request_id" UUID,
    "held_by" UUID NOT NULL,
    "held_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "released_by" UUID,
    "released_at" TIMESTAMPTZ(3),
    "release_remarks" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payroll_holds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_payment_records" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID,
    "payment_date" DATE NOT NULL,
    "payment_mode" "SalaryPaymentMode" NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "total_amount" DECIMAL(18,2) NOT NULL,
    "transaction_reference" TEXT,
    "batch_reference" TEXT,
    "bank_account_id" UUID,
    "idempotency_key" TEXT NOT NULL,
    "status" "PayrollPaymentRecordStatus" NOT NULL DEFAULT 'PAID',
    "remarks" TEXT,
    "reversal_of_payment_id" UUID,
    "reversal_reason" TEXT,
    "recorded_by" UUID NOT NULL,
    "reversed_by" UUID,
    "reversed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payroll_payment_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_payment_allocations" (
    "id" UUID NOT NULL,
    "payment_record_id" UUID NOT NULL,
    "payroll_run_employee_id" UUID NOT NULL,
    "allocation_reference" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "status" "PayrollPaymentRecordStatus" NOT NULL DEFAULT 'PAID',
    "reversed_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payroll_payment_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_reconciliations" (
    "id" UUID NOT NULL,
    "payroll_run_id" UUID NOT NULL,
    "expected_net_total" DECIMAL(18,2) NOT NULL,
    "total_paid" DECIMAL(18,2) NOT NULL,
    "total_reversed" DECIMAL(18,2) NOT NULL,
    "total_held" DECIMAL(18,2) NOT NULL,
    "total_outstanding" DECIMAL(18,2) NOT NULL,
    "variance" DECIMAL(18,2) NOT NULL,
    "is_balanced" BOOLEAN NOT NULL,
    "reconciled_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payroll_reconciliations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_revisions" (
    "id" UUID NOT NULL,
    "payroll_run_id" UUID NOT NULL,
    "previous_run_id" UUID,
    "revision_number" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "delta_gross" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "delta_deductions" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "delta_net_pay" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payroll_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_arrears_requirements" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "affected_period_id" UUID NOT NULL,
    "salary_revision_id" UUID,
    "delta_amount" DECIMAL(18,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "reason" TEXT NOT NULL,
    "status" "PayrollArrearsStatus" NOT NULL DEFAULT 'PENDING_REVIEW',
    "included_in_run_id" UUID,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payroll_arrears_requirements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_external_inputs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "payroll_period_id" UUID NOT NULL,
    "category" "PayrollExternalInputCategory" NOT NULL,
    "input_code" TEXT NOT NULL,
    "input_name" TEXT NOT NULL,
    "affects_net_pay" BOOLEAN NOT NULL DEFAULT true,
    "is_deduction" BOOLEAN NOT NULL DEFAULT true,
    "is_required" BOOLEAN NOT NULL DEFAULT false,
    "amount" DECIMAL(18,2),
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "status" "PayrollExternalInputStatus" NOT NULL DEFAULT 'PENDING_VERIFICATION',
    "source_module" TEXT NOT NULL DEFAULT 'PHASE_12',
    "external_ref_id" TEXT,
    "verified_by" UUID,
    "verified_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payroll_external_inputs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_export_histories" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "payroll_run_id" UUID,
    "batch_code" TEXT NOT NULL,
    "export_type" "PayrollExportType" NOT NULL,
    "status" "PayrollExportStatus" NOT NULL DEFAULT 'GENERATED',
    "employee_count" INTEGER NOT NULL DEFAULT 0,
    "total_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "file_storage_key" TEXT,
    "file_encrypted" BOOLEAN NOT NULL DEFAULT true,
    "expires_at" TIMESTAMPTZ(3),
    "cancel_reason" TEXT,
    "generated_by" UUID NOT NULL,
    "cancelled_by" UUID,
    "cancelled_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payroll_export_histories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_bank_export_allocations" (
    "id" UUID NOT NULL,
    "export_history_id" UUID NOT NULL,
    "payroll_run_employee_id" UUID NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "bank_account_id" UUID NOT NULL,
    "payment_reference" TEXT NOT NULL,
    "status" "PayrollExportStatus" NOT NULL DEFAULT 'GENERATED',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payroll_bank_export_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payslip_number_counters" (
    "organization_id" UUID NOT NULL,
    "period_key" TEXT NOT NULL,
    "last_value" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payslip_number_counters_pkey" PRIMARY KEY ("organization_id","period_key")
);

-- CreateTable
CREATE TABLE "payslips" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "payroll_run_id" UUID NOT NULL,
    "payroll_run_employee_id" UUID NOT NULL,
    "payslip_number" TEXT NOT NULL,
    "version_number" INTEGER NOT NULL DEFAULT 1,
    "period_start" DATE NOT NULL,
    "period_end" DATE NOT NULL,
    "pdf_storage_key" TEXT NOT NULL,
    "file_size" INTEGER NOT NULL,
    "is_encrypted" BOOLEAN NOT NULL DEFAULT true,
    "calculation_snapshot_id" UUID NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "net_pay" DECIMAL(18,2) NOT NULL,
    "status" "PayslipStatus" NOT NULL DEFAULT 'GENERATED',
    "reissue_reason" TEXT,
    "revocation_reason" TEXT,
    "previous_payslip_id" UUID,
    "generated_by" UUID NOT NULL,
    "generated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "published_by" UUID,
    "published_at" TIMESTAMPTZ(3),
    "revoked_by" UUID,
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payslips_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payslip_notification_logs" (
    "id" UUID NOT NULL,
    "payslip_id" UUID NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "recipient_email" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "sanitized_error" TEXT,
    "sent_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payslip_notification_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_jobs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "job_type" "PayrollJobType" NOT NULL,
    "operation_key" TEXT NOT NULL,
    "status" "PayrollJobStatus" NOT NULL DEFAULT 'QUEUED',
    "payload_json" JSONB NOT NULL,
    "total_count" INTEGER NOT NULL DEFAULT 0,
    "processed_count" INTEGER NOT NULL DEFAULT 0,
    "success_count" INTEGER NOT NULL DEFAULT 0,
    "failure_count" INTEGER NOT NULL DEFAULT 0,
    "errors_json" JSONB NOT NULL DEFAULT '[]',
    "progress_json" JSONB NOT NULL DEFAULT '{}',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "requested_by" UUID NOT NULL,
    "started_at" TIMESTAMPTZ(3),
    "completed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payroll_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "salary_components_org_active_idx" ON "salary_components"("organization_id", "deleted_at", "is_active");

-- CreateIndex
CREATE INDEX "salary_components_org_type_idx" ON "salary_components"("organization_id", "component_type");

-- CreateIndex
CREATE UNIQUE INDEX "salary_components_org_code_key" ON "salary_components"("organization_id", "component_code");

-- CreateIndex
CREATE INDEX "salary_structures_org_status_idx" ON "salary_structures"("organization_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "salary_structures_org_code_key" ON "salary_structures"("organization_id", "structure_code");

-- CreateIndex
CREATE INDEX "salary_struct_versions_org_status_idx" ON "salary_structure_versions"("organization_id", "status", "effective_from");

-- CreateIndex
CREATE UNIQUE INDEX "salary_struct_versions_num_key" ON "salary_structure_versions"("salary_structure_id", "version_number");

-- CreateIndex
CREATE INDEX "salary_struct_comps_comp_idx" ON "salary_structure_components"("salary_component_id");

-- CreateIndex
CREATE UNIQUE INDEX "salary_struct_comps_ver_comp_key" ON "salary_structure_components"("salary_structure_version_id", "salary_component_id");

-- CreateIndex
CREATE INDEX "salary_struct_applicability_struct_idx" ON "salary_structure_applicabilities"("salary_structure_id");

-- CreateIndex
CREATE INDEX "emp_salary_assign_org_emp_eff_idx" ON "employee_salary_assignments"("organization_id", "employee_profile_id", "effective_from");

-- CreateIndex
CREATE INDEX "emp_salary_assign_org_branch_status_idx" ON "employee_salary_assignments"("organization_id", "payroll_branch_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "emp_salary_overrides_assign_comp_key" ON "employee_salary_component_overrides"("salary_assignment_id", "salary_component_id");

-- CreateIndex
CREATE INDEX "salary_revisions_org_status_idx" ON "salary_revision_requests"("organization_id", "status");

-- CreateIndex
CREATE INDEX "salary_revisions_emp_eff_idx" ON "salary_revision_requests"("employee_profile_id", "effective_from");

-- CreateIndex
CREATE UNIQUE INDEX "employee_bank_accounts_bank_proof_storage_key_key" ON "employee_bank_accounts"("bank_proof_storage_key");

-- CreateIndex
CREATE INDEX "emp_bank_accounts_org_emp_status_idx" ON "employee_bank_accounts"("organization_id", "employee_profile_id", "verification_status");

-- CreateIndex
CREATE INDEX "emp_bank_accounts_org_fp_idx" ON "employee_bank_accounts"("organization_id", "account_fingerprint");

-- CreateIndex
CREATE INDEX "emp_bank_accounts_org_status_idx" ON "employee_bank_accounts"("organization_id", "verification_status");

-- CreateIndex
CREATE INDEX "emp_bank_history_emp_created_idx" ON "employee_bank_account_history"("employee_profile_id", "created_at");

-- CreateIndex
CREATE INDEX "emp_bank_history_acct_idx" ON "employee_bank_account_history"("bank_account_id");

-- CreateIndex
CREATE INDEX "payroll_policies_org_branch_idx" ON "payroll_policies"("organization_id", "branch_id");

-- CreateIndex
CREATE INDEX "payroll_policy_versions_org_eff_idx" ON "payroll_policy_versions"("organization_id", "status", "effective_from");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_policy_versions_num_key" ON "payroll_policy_versions"("payroll_policy_id", "version_number");

-- CreateIndex
CREATE INDEX "payroll_periods_org_ym_idx" ON "payroll_periods"("organization_id", "year", "month");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_periods_org_code_key" ON "payroll_periods"("organization_id", "period_code");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_periods_org_range_key" ON "payroll_periods"("organization_id", "period_start", "period_end");

-- CreateIndex
CREATE INDEX "payroll_runs_org_period_status_idx" ON "payroll_runs"("organization_id", "payroll_period_id", "status");

-- CreateIndex
CREATE INDEX "payroll_runs_org_branch_idx" ON "payroll_runs"("organization_id", "branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_runs_org_code_key" ON "payroll_runs"("organization_id", "payroll_code");

-- CreateIndex
CREATE INDEX "payroll_run_emp_org_emp_idx" ON "payroll_run_employees"("organization_id", "employee_profile_id");

-- CreateIndex
CREATE INDEX "payroll_run_emp_branch_pay_idx" ON "payroll_run_employees"("organization_id", "payroll_branch_id", "payment_status");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_run_emp_unique_key" ON "payroll_run_employees"("payroll_run_id", "employee_profile_id");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_emp_segments_idx_key" ON "payroll_run_employee_segments"("payroll_run_employee_id", "segment_index");

-- CreateIndex
CREATE INDEX "payroll_emp_comps_emp_type_idx" ON "payroll_employee_components"("payroll_run_employee_id", "component_type");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_input_snapshots_payroll_run_employee_id_key" ON "payroll_input_snapshots"("payroll_run_employee_id");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_calc_history_ver_key" ON "payroll_calculation_history"("payroll_run_id", "calculation_version");

-- CreateIndex
CREATE INDEX "payroll_ot_res_record_status_idx" ON "payroll_overtime_reservations"("overtime_record_id", "status");

-- CreateIndex
CREATE INDEX "payroll_ot_res_run_idx" ON "payroll_overtime_reservations"("payroll_run_id");

-- CreateIndex
CREATE INDEX "payroll_adj_org_period_status_idx" ON "payroll_adjustments"("organization_id", "payroll_period_id", "status");

-- CreateIndex
CREATE INDEX "payroll_adj_emp_period_idx" ON "payroll_adjustments"("employee_profile_id", "payroll_period_id");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_adjustments_org_ref_key" ON "payroll_adjustments"("organization_id", "reference_code");

-- CreateIndex
CREATE INDEX "payroll_approvals_run_idx" ON "payroll_approvals"("payroll_run_id");

-- CreateIndex
CREATE INDEX "payroll_holds_emp_status_idx" ON "payroll_holds"("payroll_run_employee_id", "status");

-- CreateIndex
CREATE INDEX "payroll_payments_org_date_idx" ON "payroll_payment_records"("organization_id", "payment_date");

-- CreateIndex
CREATE INDEX "payroll_payments_org_txref_idx" ON "payroll_payment_records"("organization_id", "transaction_reference");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_payments_org_idemp_key" ON "payroll_payment_records"("organization_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "payroll_payment_alloc_emp_idx" ON "payroll_payment_allocations"("payroll_run_employee_id");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_payment_alloc_ref_key" ON "payroll_payment_allocations"("allocation_reference");

-- CreateIndex
CREATE INDEX "payroll_reconciliations_run_idx" ON "payroll_reconciliations"("payroll_run_id", "created_at");

-- CreateIndex
CREATE INDEX "payroll_revisions_run_idx" ON "payroll_revisions"("payroll_run_id");

-- CreateIndex
CREATE INDEX "payroll_arrears_org_status_idx" ON "payroll_arrears_requirements"("organization_id", "status");

-- CreateIndex
CREATE INDEX "payroll_ext_input_org_period_idx" ON "payroll_external_inputs"("organization_id", "payroll_period_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_ext_input_unique_key" ON "payroll_external_inputs"("organization_id", "employee_profile_id", "payroll_period_id", "input_code");

-- CreateIndex
CREATE INDEX "payroll_exports_org_run_status_idx" ON "payroll_export_histories"("organization_id", "payroll_run_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_exports_org_batch_key" ON "payroll_export_histories"("organization_id", "batch_code");

-- CreateIndex
CREATE INDEX "payroll_bank_export_alloc_emp_idx" ON "payroll_bank_export_allocations"("payroll_run_employee_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "payslips_pdf_storage_key_key" ON "payslips"("pdf_storage_key");

-- CreateIndex
CREATE INDEX "payslips_org_emp_status_idx" ON "payslips"("organization_id", "employee_profile_id", "status");

-- CreateIndex
CREATE INDEX "payslips_org_run_idx" ON "payslips"("organization_id", "payroll_run_id");

-- CreateIndex
CREATE UNIQUE INDEX "payslips_org_number_key" ON "payslips"("organization_id", "payslip_number");

-- CreateIndex
CREATE UNIQUE INDEX "payslips_emp_version_key" ON "payslips"("payroll_run_employee_id", "version_number");

-- CreateIndex
CREATE UNIQUE INDEX "payslip_notification_logs_idempotency_key_key" ON "payslip_notification_logs"("idempotency_key");

-- CreateIndex
CREATE INDEX "payslip_notif_logs_payslip_idx" ON "payslip_notification_logs"("payslip_id");

-- CreateIndex
CREATE INDEX "payroll_jobs_org_status_idx" ON "payroll_jobs"("organization_id", "status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_jobs_org_op_key" ON "payroll_jobs"("organization_id", "operation_key");

-- AddForeignKey
ALTER TABLE "salary_component_code_counters" ADD CONSTRAINT "salary_component_code_counters_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_components" ADD CONSTRAINT "salary_components_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_structure_code_counters" ADD CONSTRAINT "salary_structure_code_counters_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_structures" ADD CONSTRAINT "salary_structures_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_structure_versions" ADD CONSTRAINT "salary_structure_versions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_structure_versions" ADD CONSTRAINT "salary_structure_versions_salary_structure_id_fkey" FOREIGN KEY ("salary_structure_id") REFERENCES "salary_structures"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_structure_components" ADD CONSTRAINT "salary_structure_components_salary_structure_version_id_fkey" FOREIGN KEY ("salary_structure_version_id") REFERENCES "salary_structure_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_structure_components" ADD CONSTRAINT "salary_structure_components_salary_component_id_fkey" FOREIGN KEY ("salary_component_id") REFERENCES "salary_components"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_structure_applicabilities" ADD CONSTRAINT "salary_structure_applicabilities_salary_structure_id_fkey" FOREIGN KEY ("salary_structure_id") REFERENCES "salary_structures"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_salary_assignments" ADD CONSTRAINT "employee_salary_assignments_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_salary_assignments" ADD CONSTRAINT "employee_salary_assignments_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_salary_assignments" ADD CONSTRAINT "employee_salary_assignments_payroll_branch_id_fkey" FOREIGN KEY ("payroll_branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_salary_assignments" ADD CONSTRAINT "employee_salary_assignments_salary_structure_version_id_fkey" FOREIGN KEY ("salary_structure_version_id") REFERENCES "salary_structure_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_salary_component_overrides" ADD CONSTRAINT "employee_salary_component_overrides_salary_assignment_id_fkey" FOREIGN KEY ("salary_assignment_id") REFERENCES "employee_salary_assignments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_salary_component_overrides" ADD CONSTRAINT "employee_salary_component_overrides_salary_component_id_fkey" FOREIGN KEY ("salary_component_id") REFERENCES "salary_components"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_revision_requests" ADD CONSTRAINT "salary_revision_requests_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_revision_requests" ADD CONSTRAINT "salary_revision_requests_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_bank_accounts" ADD CONSTRAINT "employee_bank_accounts_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_bank_accounts" ADD CONSTRAINT "employee_bank_accounts_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_bank_account_history" ADD CONSTRAINT "employee_bank_account_history_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_bank_account_history" ADD CONSTRAINT "employee_bank_account_history_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_bank_account_history" ADD CONSTRAINT "employee_bank_account_history_bank_account_id_fkey" FOREIGN KEY ("bank_account_id") REFERENCES "employee_bank_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_policies" ADD CONSTRAINT "payroll_policies_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_policies" ADD CONSTRAINT "payroll_policies_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_policy_versions" ADD CONSTRAINT "payroll_policy_versions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_policy_versions" ADD CONSTRAINT "payroll_policy_versions_payroll_policy_id_fkey" FOREIGN KEY ("payroll_policy_id") REFERENCES "payroll_policies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_code_counters" ADD CONSTRAINT "payroll_code_counters_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_periods" ADD CONSTRAINT "payroll_periods_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_runs" ADD CONSTRAINT "payroll_runs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_runs" ADD CONSTRAINT "payroll_runs_payroll_period_id_fkey" FOREIGN KEY ("payroll_period_id") REFERENCES "payroll_periods"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_runs" ADD CONSTRAINT "payroll_runs_payroll_policy_version_id_fkey" FOREIGN KEY ("payroll_policy_version_id") REFERENCES "payroll_policy_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_runs" ADD CONSTRAINT "payroll_runs_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_run_employees" ADD CONSTRAINT "payroll_run_employees_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_run_employees" ADD CONSTRAINT "payroll_run_employees_payroll_run_id_fkey" FOREIGN KEY ("payroll_run_id") REFERENCES "payroll_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_run_employees" ADD CONSTRAINT "payroll_run_employees_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_run_employees" ADD CONSTRAINT "payroll_run_employees_payroll_branch_id_fkey" FOREIGN KEY ("payroll_branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_run_employee_segments" ADD CONSTRAINT "payroll_run_employee_segments_payroll_run_employee_id_fkey" FOREIGN KEY ("payroll_run_employee_id") REFERENCES "payroll_run_employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_run_employee_segments" ADD CONSTRAINT "payroll_run_employee_segments_salary_assignment_id_fkey" FOREIGN KEY ("salary_assignment_id") REFERENCES "employee_salary_assignments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_run_employee_segments" ADD CONSTRAINT "payroll_run_employee_segments_salary_structure_version_id_fkey" FOREIGN KEY ("salary_structure_version_id") REFERENCES "salary_structure_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_employee_components" ADD CONSTRAINT "payroll_employee_components_payroll_run_employee_id_fkey" FOREIGN KEY ("payroll_run_employee_id") REFERENCES "payroll_run_employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_employee_components" ADD CONSTRAINT "payroll_employee_components_salary_component_id_fkey" FOREIGN KEY ("salary_component_id") REFERENCES "salary_components"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_input_snapshots" ADD CONSTRAINT "payroll_input_snapshots_payroll_run_employee_id_fkey" FOREIGN KEY ("payroll_run_employee_id") REFERENCES "payroll_run_employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_calculation_history" ADD CONSTRAINT "payroll_calculation_history_payroll_run_id_fkey" FOREIGN KEY ("payroll_run_id") REFERENCES "payroll_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_overtime_reservations" ADD CONSTRAINT "payroll_overtime_reservations_overtime_record_id_fkey" FOREIGN KEY ("overtime_record_id") REFERENCES "overtime_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_overtime_reservations" ADD CONSTRAINT "payroll_overtime_reservations_payroll_run_employee_id_fkey" FOREIGN KEY ("payroll_run_employee_id") REFERENCES "payroll_run_employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_adjustments" ADD CONSTRAINT "payroll_adjustments_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_adjustments" ADD CONSTRAINT "payroll_adjustments_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_adjustments" ADD CONSTRAINT "payroll_adjustments_payroll_period_id_fkey" FOREIGN KEY ("payroll_period_id") REFERENCES "payroll_periods"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_approvals" ADD CONSTRAINT "payroll_approvals_payroll_run_id_fkey" FOREIGN KEY ("payroll_run_id") REFERENCES "payroll_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_holds" ADD CONSTRAINT "payroll_holds_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_holds" ADD CONSTRAINT "payroll_holds_payroll_run_employee_id_fkey" FOREIGN KEY ("payroll_run_employee_id") REFERENCES "payroll_run_employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_holds" ADD CONSTRAINT "payroll_holds_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_payment_records" ADD CONSTRAINT "payroll_payment_records_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_payment_records" ADD CONSTRAINT "payroll_payment_records_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_payment_allocations" ADD CONSTRAINT "payroll_payment_allocations_payment_record_id_fkey" FOREIGN KEY ("payment_record_id") REFERENCES "payroll_payment_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_payment_allocations" ADD CONSTRAINT "payroll_payment_allocations_payroll_run_employee_id_fkey" FOREIGN KEY ("payroll_run_employee_id") REFERENCES "payroll_run_employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_reconciliations" ADD CONSTRAINT "payroll_reconciliations_payroll_run_id_fkey" FOREIGN KEY ("payroll_run_id") REFERENCES "payroll_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_revisions" ADD CONSTRAINT "payroll_revisions_payroll_run_id_fkey" FOREIGN KEY ("payroll_run_id") REFERENCES "payroll_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_revisions" ADD CONSTRAINT "payroll_revisions_previous_run_id_fkey" FOREIGN KEY ("previous_run_id") REFERENCES "payroll_runs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_arrears_requirements" ADD CONSTRAINT "payroll_arrears_requirements_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_arrears_requirements" ADD CONSTRAINT "payroll_arrears_requirements_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_arrears_requirements" ADD CONSTRAINT "payroll_arrears_requirements_affected_period_id_fkey" FOREIGN KEY ("affected_period_id") REFERENCES "payroll_periods"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_external_inputs" ADD CONSTRAINT "payroll_external_inputs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_external_inputs" ADD CONSTRAINT "payroll_external_inputs_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_external_inputs" ADD CONSTRAINT "payroll_external_inputs_payroll_period_id_fkey" FOREIGN KEY ("payroll_period_id") REFERENCES "payroll_periods"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_export_histories" ADD CONSTRAINT "payroll_export_histories_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_export_histories" ADD CONSTRAINT "payroll_export_histories_payroll_run_id_fkey" FOREIGN KEY ("payroll_run_id") REFERENCES "payroll_runs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_bank_export_allocations" ADD CONSTRAINT "payroll_bank_export_allocations_export_history_id_fkey" FOREIGN KEY ("export_history_id") REFERENCES "payroll_export_histories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_bank_export_allocations" ADD CONSTRAINT "payroll_bank_export_allocations_payroll_run_employee_id_fkey" FOREIGN KEY ("payroll_run_employee_id") REFERENCES "payroll_run_employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payslip_number_counters" ADD CONSTRAINT "payslip_number_counters_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payslips" ADD CONSTRAINT "payslips_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payslips" ADD CONSTRAINT "payslips_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payslips" ADD CONSTRAINT "payslips_payroll_run_id_fkey" FOREIGN KEY ("payroll_run_id") REFERENCES "payroll_runs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payslips" ADD CONSTRAINT "payslips_payroll_run_employee_id_fkey" FOREIGN KEY ("payroll_run_employee_id") REFERENCES "payroll_run_employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payslips" ADD CONSTRAINT "payslips_calculation_snapshot_id_fkey" FOREIGN KEY ("calculation_snapshot_id") REFERENCES "payroll_input_snapshots"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payslip_notification_logs" ADD CONSTRAINT "payslip_notification_logs_payslip_id_fkey" FOREIGN KEY ("payslip_id") REFERENCES "payslips"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_jobs" ADD CONSTRAINT "payroll_jobs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ==============================================================================
-- Phase 11 Custom PostgreSQL Partial Unique Indexes & CHECK Constraints
-- ==============================================================================

-- Concurrency-safe counters must never go negative
ALTER TABLE "salary_component_code_counters"
  ADD CONSTRAINT "salary_comp_counter_non_neg_chk" CHECK ("last_value" >= 0);

ALTER TABLE "salary_structure_code_counters"
  ADD CONSTRAINT "salary_struct_counter_non_neg_chk" CHECK ("last_value" >= 0);

ALTER TABLE "payroll_code_counters"
  ADD CONSTRAINT "payroll_code_counter_non_neg_chk" CHECK ("last_value" >= 0);

ALTER TABLE "payslip_number_counters"
  ADD CONSTRAINT "payslip_num_counter_non_neg_chk" CHECK ("last_value" >= 0);

-- Prevent duplicate active normalized component names within an organization
CREATE UNIQUE INDEX "salary_components_org_norm_name_active_key"
  ON "salary_components" ("organization_id", "normalized_name")
  WHERE "deleted_at" IS NULL;

-- Prevent duplicate normalized salary structure names within an organization
CREATE UNIQUE INDEX "salary_structures_org_norm_name_key"
  ON "salary_structures" ("organization_id", "normalized_name");

-- Prevent employer-only cost components from reducing employee net pay
ALTER TABLE "salary_components"
  ADD CONSTRAINT "salary_components_employer_net_pay_chk"
  CHECK (NOT ("component_type" = 'EMPLOYER_COST' AND "affects_net_pay" = true));

ALTER TABLE "salary_components"
  ADD CONSTRAINT "salary_components_info_net_pay_chk"
  CHECK (NOT ("component_type" = 'INFORMATIONAL' AND ("affects_net_pay" = true OR "include_in_gross" = true)));

-- Enforce single active verified primary bank account per employee
CREATE UNIQUE INDEX "emp_bank_accounts_single_verified_primary_key"
  ON "employee_bank_accounts" ("employee_profile_id")
  WHERE "is_primary" = true
    AND "verification_status" = 'VERIFIED'
    AND "deactivated_at" IS NULL;

-- Enforce valid IFSC format & masked last four digits at DB level
ALTER TABLE "employee_bank_accounts"
  ADD CONSTRAINT "emp_bank_accounts_ifsc_chk"
  CHECK ("ifsc_code" ~ '^[A-Z]{4}0[A-Z0-9]{6}$');

ALTER TABLE "employee_bank_accounts"
  ADD CONSTRAINT "emp_bank_accounts_last_four_chk"
  CHECK (char_length("account_number_last_four") = 4);

ALTER TABLE "employee_bank_accounts"
  ADD CONSTRAINT "emp_bank_accounts_key_ver_chk"
  CHECK ("encryption_key_version" >= 1);

-- Valid date range checks
ALTER TABLE "salary_structure_versions"
  ADD CONSTRAINT "salary_struct_ver_dates_chk"
  CHECK ("effective_to" IS NULL OR "effective_to" >= "effective_from");

ALTER TABLE "employee_salary_assignments"
  ADD CONSTRAINT "emp_salary_assign_dates_chk"
  CHECK ("effective_to" IS NULL OR "effective_to" >= "effective_from");

ALTER TABLE "payroll_periods"
  ADD CONSTRAINT "payroll_periods_dates_chk"
  CHECK ("period_end" >= "period_start");

ALTER TABLE "payroll_periods"
  ADD CONSTRAINT "payroll_periods_month_chk"
  CHECK ("month" >= 1 AND "month" <= 12);

-- Prevent double overtime settlement across active/committed/settled payroll runs
CREATE UNIQUE INDEX "payroll_ot_res_active_record_key"
  ON "payroll_overtime_reservations" ("overtime_record_id")
  WHERE "status" <> 'RELEASED';

-- Prevent overlapping active bank export allocations for the same employee payroll line
CREATE UNIQUE INDEX "payroll_bank_export_alloc_active_key"
  ON "payroll_bank_export_allocations" ("payroll_run_employee_id")
  WHERE "status" = 'GENERATED';

-- Non-negative financial amount checks
ALTER TABLE "payroll_adjustments"
  ADD CONSTRAINT "payroll_adjustments_amount_pos_chk"
  CHECK ("amount" > 0);

ALTER TABLE "payroll_holds"
  ADD CONSTRAINT "payroll_holds_amount_pos_chk"
  CHECK ("held_amount" > 0);

ALTER TABLE "payroll_payment_records"
  ADD CONSTRAINT "payroll_payments_amount_pos_chk"
  CHECK ("total_amount" > 0);

ALTER TABLE "payroll_payment_allocations"
  ADD CONSTRAINT "payroll_payment_alloc_amount_pos_chk"
  CHECK ("amount" > 0 AND "reversed_amount" >= 0 AND "reversed_amount" <= "amount");

-- Prevent duplicate active regular payroll runs for the same employee + period
-- (Enforced via unique index on regular run employees within service transaction lock as well.)
CREATE UNIQUE INDEX "payslips_active_emp_run_key"
  ON "payslips" ("payroll_run_employee_id")
  WHERE "status" IN ('GENERATED', 'PUBLISHED');

-- Unique non-null transaction reference for PAID payments per organization (excluding batch refs which share across employees via allocations)
CREATE UNIQUE INDEX "payroll_payments_org_txref_paid_key"
  ON "payroll_payment_records" ("organization_id", "transaction_reference")
  WHERE "transaction_reference" IS NOT NULL
    AND "batch_reference" IS NULL
    AND "status" IN ('PAID', 'PAYMENT_PENDING');
