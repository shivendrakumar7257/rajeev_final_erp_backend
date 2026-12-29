-- Phase 7 Additive Migration: HRMS Foundation
-- 1. HRMS Access Control & Module Binding
-- 2. Dynamic Department Management
-- 3. Dynamic Designation Management
-- 4. Employee Department & Designation Assignments
-- 5. Dynamic Versioned HR Policies & Settings
-- Preserves all Phase 1 through Phase 6 tables, records, indexes, and constraints.

-- AlterEnum: Add Phase 7 HRMS audit actions
ALTER TYPE "AuditAction" ADD VALUE 'HRMS_CONFIGURED';
ALTER TYPE "AuditAction" ADD VALUE 'HRMS_PERMISSION_ASSIGNED';
ALTER TYPE "AuditAction" ADD VALUE 'HRMS_PERMISSION_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'HRMS_PERMISSION_REVOKED';
ALTER TYPE "AuditAction" ADD VALUE 'DEPARTMENT_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'DEPARTMENT_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'DEPARTMENT_ACTIVATED';
ALTER TYPE "AuditAction" ADD VALUE 'DEPARTMENT_DEACTIVATED';
ALTER TYPE "AuditAction" ADD VALUE 'DEPARTMENT_DELETED';
ALTER TYPE "AuditAction" ADD VALUE 'DEPARTMENT_RESTORED';
ALTER TYPE "AuditAction" ADD VALUE 'DEPARTMENT_BRANCH_ASSIGNED';
ALTER TYPE "AuditAction" ADD VALUE 'DEPARTMENT_BRANCH_REMOVED';
ALTER TYPE "AuditAction" ADD VALUE 'DEPARTMENT_HEAD_ASSIGNED';
ALTER TYPE "AuditAction" ADD VALUE 'DEPARTMENT_HEAD_REMOVED';
ALTER TYPE "AuditAction" ADD VALUE 'DESIGNATION_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'DESIGNATION_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'DESIGNATION_ACTIVATED';
ALTER TYPE "AuditAction" ADD VALUE 'DESIGNATION_DEACTIVATED';
ALTER TYPE "AuditAction" ADD VALUE 'DESIGNATION_DELETED';
ALTER TYPE "AuditAction" ADD VALUE 'DESIGNATION_RESTORED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_DEPARTMENT_ASSIGNED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_DEPARTMENT_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_DEPARTMENT_ENDED';
ALTER TYPE "AuditAction" ADD VALUE 'HR_POLICY_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'HR_POLICY_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'HR_POLICY_VERSION_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'HR_POLICY_PUBLISHED';

-- CreateEnum: Phase 7 HRMS structural enums
CREATE TYPE "HrmsCapability" AS ENUM (
    'HR_EMPLOYEE_DIRECTORY',
    'HR_EMPLOYEE_ASSIGNMENTS',
    'HR_DEPARTMENTS',
    'HR_DESIGNATIONS',
    'HR_POLICIES'
);

CREATE TYPE "HrPolicyScope" AS ENUM ('ORGANIZATION', 'BRANCH');
CREATE TYPE "HrPolicyVersionStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');
CREATE TYPE "HrPayrollCycle" AS ENUM ('MONTHLY', 'BI_WEEKLY', 'WEEKLY', 'SEMI_MONTHLY');
CREATE TYPE "HrShortMonthPaymentRule" AS ENUM (
    'LAST_DAY_OF_MONTH',
    'PREVIOUS_BUSINESS_DAY',
    'NEXT_BUSINESS_DAY',
    'FIXED_DAY_OR_LAST_DAY'
);
CREATE TYPE "HrWeekday" AS ENUM (
    'MONDAY',
    'TUESDAY',
    'WEDNESDAY',
    'THURSDAY',
    'FRIDAY',
    'SATURDAY',
    'SUNDAY'
);

-- ==============================================================================
-- 1. HRMS Module Binding & Granular Permissions
-- ==============================================================================

CREATE TABLE "hrms_configurations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "erp_module_id" UUID NOT NULL,
    "configured_by" UUID NOT NULL,
    "configured_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "hrms_configurations_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "hrms_configurations_organization_id_key" ON "hrms_configurations"("organization_id");
CREATE INDEX "hrms_configurations_erp_module_id_idx" ON "hrms_configurations"("erp_module_id");

ALTER TABLE "hrms_configurations" ADD CONSTRAINT "hrms_configurations_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hrms_configurations" ADD CONSTRAINT "hrms_configurations_erp_module_id_fkey"
    FOREIGN KEY ("erp_module_id") REFERENCES "erp_modules"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hrms_configurations" ADD CONSTRAINT "hrms_configurations_configured_by_fkey"
    FOREIGN KEY ("configured_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "hrms_permission_grants" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "capability" "HrmsCapability" NOT NULL,
    "can_read" BOOLEAN NOT NULL DEFAULT false,
    "can_write" BOOLEAN NOT NULL DEFAULT false,
    "is_explicit_deny" BOOLEAN NOT NULL DEFAULT false,
    "granted_by" UUID NOT NULL,
    "updated_by" UUID,
    "revoked_by" UUID,
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "hrms_permission_grants_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "hrms_permission_grants_write_implies_read_chk" CHECK (NOT "can_write" OR "can_read"),
    CONSTRAINT "hrms_permission_grants_explicit_deny_chk" CHECK (NOT "is_explicit_deny" OR (NOT "can_read" AND NOT "can_write")),
    CONSTRAINT "hrms_permission_grants_revocation_pair_chk" CHECK (
        ("revoked_at" IS NULL AND "revoked_by" IS NULL)
        OR ("revoked_at" IS NOT NULL)
    )
);

CREATE INDEX "hrms_permission_grants_org_user_active_idx" ON "hrms_permission_grants"("organization_id", "user_id", "revoked_at");
CREATE INDEX "hrms_permission_grants_org_branch_active_idx" ON "hrms_permission_grants"("organization_id", "branch_id", "revoked_at");
CREATE INDEX "hrms_permission_grants_lookup_idx" ON "hrms_permission_grants"("user_id", "branch_id", "capability", "revoked_at");
CREATE UNIQUE INDEX "hrms_permission_grants_active_unique_idx"
    ON "hrms_permission_grants"("organization_id", "user_id", "branch_id", "capability")
    WHERE "revoked_at" IS NULL;

ALTER TABLE "hrms_permission_grants" ADD CONSTRAINT "hrms_permission_grants_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hrms_permission_grants" ADD CONSTRAINT "hrms_permission_grants_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "hrms_permission_grants" ADD CONSTRAINT "hrms_permission_grants_branch_id_fkey"
    FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hrms_permission_grants" ADD CONSTRAINT "hrms_permission_grants_granted_by_fkey"
    FOREIGN KEY ("granted_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hrms_permission_grants" ADD CONSTRAINT "hrms_permission_grants_updated_by_fkey"
    FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "hrms_permission_grants" ADD CONSTRAINT "hrms_permission_grants_revoked_by_fkey"
    FOREIGN KEY ("revoked_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ==============================================================================
-- 2. Dynamic Department Management
-- ==============================================================================

CREATE TABLE "department_code_counters" (
    "organization_id" UUID NOT NULL,
    "last_value" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "department_code_counters_pkey" PRIMARY KEY ("organization_id"),
    CONSTRAINT "department_code_counters_non_negative_chk" CHECK ("last_value" >= 0)
);

ALTER TABLE "department_code_counters" ADD CONSTRAINT "department_code_counters_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "departments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "department_code" TEXT NOT NULL,
    "department_name" TEXT NOT NULL,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "deleted_by" UUID,
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "departments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "departments_name_length_chk" CHECK (char_length(BTRIM("department_name")) BETWEEN 2 AND 150)
);

CREATE UNIQUE INDEX "departments_org_code_key" ON "departments"("organization_id", "department_code");
CREATE UNIQUE INDEX "departments_org_normalized_name_active_idx"
    ON "departments"("organization_id", LOWER(REGEXP_REPLACE(BTRIM("department_name"), '\s+', ' ', 'g')))
    WHERE "deleted_at" IS NULL;
CREATE INDEX "departments_org_deleted_active_idx" ON "departments"("organization_id", "deleted_at", "is_active");
CREATE INDEX "departments_name_idx" ON "departments"("department_name");
CREATE INDEX "departments_created_at_idx" ON "departments"("created_at");

ALTER TABLE "departments" ADD CONSTRAINT "departments_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "departments" ADD CONSTRAINT "departments_created_by_fkey"
    FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "departments" ADD CONSTRAINT "departments_updated_by_fkey"
    FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "departments" ADD CONSTRAINT "departments_deleted_by_fkey"
    FOREIGN KEY ("deleted_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "department_branches" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "department_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "assigned_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "department_branches_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "department_branches_dept_branch_key" ON "department_branches"("department_id", "branch_id");
CREATE INDEX "department_branches_org_branch_active_idx" ON "department_branches"("organization_id", "branch_id", "is_active");
CREATE INDEX "department_branches_dept_active_idx" ON "department_branches"("department_id", "is_active");

ALTER TABLE "department_branches" ADD CONSTRAINT "department_branches_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "department_branches" ADD CONSTRAINT "department_branches_department_id_fkey"
    FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "department_branches" ADD CONSTRAINT "department_branches_branch_id_fkey"
    FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "department_branches" ADD CONSTRAINT "department_branches_assigned_by_fkey"
    FOREIGN KEY ("assigned_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "department_head_assignments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "department_branch_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "assigned_by" UUID NOT NULL,
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "department_head_assignments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "department_head_assignments_date_range_chk" CHECK ("effective_to" IS NULL OR "effective_to" >= "effective_from")
);

CREATE INDEX "department_head_assignments_org_id_idx" ON "department_head_assignments"("organization_id");
CREATE INDEX "department_head_assignments_dept_branch_active_idx" ON "department_head_assignments"("department_branch_id", "effective_to");
CREATE INDEX "department_head_assignments_emp_idx" ON "department_head_assignments"("employee_profile_id");
CREATE UNIQUE INDEX "department_head_assignments_active_unique_idx"
    ON "department_head_assignments"("department_branch_id")
    WHERE "effective_to" IS NULL;

ALTER TABLE "department_head_assignments" ADD CONSTRAINT "department_head_assignments_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "department_head_assignments" ADD CONSTRAINT "department_head_assignments_department_branch_id_fkey"
    FOREIGN KEY ("department_branch_id") REFERENCES "department_branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "department_head_assignments" ADD CONSTRAINT "department_head_assignments_employee_profile_id_fkey"
    FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "department_head_assignments" ADD CONSTRAINT "department_head_assignments_assigned_by_fkey"
    FOREIGN KEY ("assigned_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ==============================================================================
-- 3. Dynamic Designation Management
-- ==============================================================================

CREATE TABLE "designation_code_counters" (
    "organization_id" UUID NOT NULL,
    "last_value" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "designation_code_counters_pkey" PRIMARY KEY ("organization_id"),
    CONSTRAINT "designation_code_counters_non_negative_chk" CHECK ("last_value" >= 0)
);

ALTER TABLE "designation_code_counters" ADD CONSTRAINT "designation_code_counters_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "designations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "department_id" UUID NOT NULL,
    "designation_code" TEXT NOT NULL,
    "designation_name" TEXT NOT NULL,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "deleted_by" UUID,
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "designations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "designations_name_length_chk" CHECK (char_length(BTRIM("designation_name")) BETWEEN 2 AND 150)
);

CREATE UNIQUE INDEX "designations_org_code_key" ON "designations"("organization_id", "designation_code");
CREATE UNIQUE INDEX "designations_org_dept_normalized_name_active_idx"
    ON "designations"("organization_id", "department_id", LOWER(REGEXP_REPLACE(BTRIM("designation_name"), '\s+', ' ', 'g')))
    WHERE "deleted_at" IS NULL;
CREATE INDEX "designations_org_dept_state_idx" ON "designations"("organization_id", "department_id", "deleted_at", "is_active");
CREATE INDEX "designations_name_idx" ON "designations"("designation_name");
CREATE INDEX "designations_created_at_idx" ON "designations"("created_at");

ALTER TABLE "designations" ADD CONSTRAINT "designations_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "designations" ADD CONSTRAINT "designations_department_id_fkey"
    FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "designations" ADD CONSTRAINT "designations_created_by_fkey"
    FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "designations" ADD CONSTRAINT "designations_updated_by_fkey"
    FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "designations" ADD CONSTRAINT "designations_deleted_by_fkey"
    FOREIGN KEY ("deleted_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ==============================================================================
-- 4. Employee Department & Designation Assignments
-- ==============================================================================

CREATE TABLE "employee_department_assignments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "department_id" UUID NOT NULL,
    "designation_id" UUID NOT NULL,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "assigned_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "employee_department_assignments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "emp_dept_assignments_date_range_chk" CHECK ("effective_to" IS NULL OR "effective_to" >= "effective_from")
);

CREATE INDEX "emp_dept_assignments_org_branch_idx" ON "employee_department_assignments"("organization_id", "branch_id");
CREATE INDEX "emp_dept_assignments_emp_active_idx" ON "employee_department_assignments"("employee_profile_id", "effective_to");
CREATE INDEX "emp_dept_assignments_dept_active_idx" ON "employee_department_assignments"("department_id", "effective_to");
CREATE INDEX "emp_dept_assignments_desig_active_idx" ON "employee_department_assignments"("designation_id", "effective_to");
CREATE UNIQUE INDEX "emp_dept_assignments_open_primary_idx"
    ON "employee_department_assignments"("employee_profile_id")
    WHERE "is_primary" = true AND "effective_to" IS NULL;
CREATE UNIQUE INDEX "emp_dept_assignments_open_dup_idx"
    ON "employee_department_assignments"("employee_profile_id", "branch_id", "department_id", "designation_id")
    WHERE "effective_to" IS NULL;

ALTER TABLE "employee_department_assignments" ADD CONSTRAINT "employee_department_assignments_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "employee_department_assignments" ADD CONSTRAINT "employee_department_assignments_employee_profile_id_fkey"
    FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "employee_department_assignments" ADD CONSTRAINT "employee_department_assignments_branch_id_fkey"
    FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "employee_department_assignments" ADD CONSTRAINT "employee_department_assignments_department_id_fkey"
    FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "employee_department_assignments" ADD CONSTRAINT "employee_department_assignments_designation_id_fkey"
    FOREIGN KEY ("designation_id") REFERENCES "designations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "employee_department_assignments" ADD CONSTRAINT "employee_department_assignments_assigned_by_fkey"
    FOREIGN KEY ("assigned_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "employee_department_assignments" ADD CONSTRAINT "employee_department_assignments_updated_by_fkey"
    FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ==============================================================================
-- 5. Dynamic Versioned HR Policies & Settings
-- ==============================================================================

CREATE TABLE "hr_policies" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID,
    "policy_scope" "HrPolicyScope" NOT NULL,
    "policy_name" TEXT NOT NULL,
    "description" TEXT,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "hr_policies_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "hr_policies_scope_branch_chk" CHECK (
        ("policy_scope" = 'ORGANIZATION' AND "branch_id" IS NULL)
        OR ("policy_scope" = 'BRANCH' AND "branch_id" IS NOT NULL)
    ),
    CONSTRAINT "hr_policies_name_length_chk" CHECK (char_length(BTRIM("policy_name")) BETWEEN 2 AND 150)
);

CREATE INDEX "hr_policies_org_scope_branch_idx" ON "hr_policies"("organization_id", "policy_scope", "branch_id");
CREATE INDEX "hr_policies_created_at_idx" ON "hr_policies"("created_at");

ALTER TABLE "hr_policies" ADD CONSTRAINT "hr_policies_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hr_policies" ADD CONSTRAINT "hr_policies_branch_id_fkey"
    FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hr_policies" ADD CONSTRAINT "hr_policies_created_by_fkey"
    FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hr_policies" ADD CONSTRAINT "hr_policies_updated_by_fkey"
    FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "hr_policy_versions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "policy_id" UUID NOT NULL,
    "version_number" INTEGER NOT NULL,
    "status" "HrPolicyVersionStatus" NOT NULL DEFAULT 'DRAFT',
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "timezone" TEXT,
    "financial_year_start_month" INTEGER,
    "working_days_configured" BOOLEAN NOT NULL DEFAULT false,
    "working_days" "HrWeekday"[] NOT NULL DEFAULT ARRAY[]::"HrWeekday"[],
    "weekly_off_days_configured" BOOLEAN NOT NULL DEFAULT false,
    "weekly_off_days" "HrWeekday"[] NOT NULL DEFAULT ARRAY[]::"HrWeekday"[],
    "default_working_minutes" INTEGER,
    "default_break_minutes" INTEGER,
    "grace_period_minutes" INTEGER,
    "minimum_half_day_minutes" INTEGER,
    "minimum_full_day_minutes" INTEGER,
    "early_checkout_tolerance_minutes" INTEGER,
    "attendance_correction_window_days" INTEGER,
    "gps_attendance_enabled" BOOLEAN,
    "geofence_enabled" BOOLEAN,
    "geofence_radius_meters" INTEGER,
    "selfie_attendance_enabled" BOOLEAN,
    "manual_attendance_allowed" BOOLEAN,
    "multiple_breaks_allowed" BOOLEAN,
    "probation_period_days" INTEGER,
    "notice_period_days" INTEGER,
    "retirement_age_years" INTEGER,
    "confirmation_reminder_days" INTEGER,
    "payroll_cycle" "HrPayrollCycle",
    "payroll_processing_day" INTEGER,
    "salary_payment_day" INTEGER,
    "short_month_payment_rule" "HrShortMonthPaymentRule",
    "overtime_enabled" BOOLEAN,
    "overtime_requires_approval" BOOLEAN,
    "minimum_overtime_minutes" INTEGER,
    "leave_approval_required" BOOLEAN,
    "half_day_leave_allowed" BOOLEAN,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "published_by" UUID,
    "published_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "hr_policy_versions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "hr_policy_versions_version_positive_chk" CHECK ("version_number" >= 1),
    CONSTRAINT "hr_policy_versions_date_range_chk" CHECK ("effective_to" IS NULL OR "effective_to" >= "effective_from"),
    CONSTRAINT "hr_policy_versions_fy_month_chk" CHECK ("financial_year_start_month" IS NULL OR "financial_year_start_month" BETWEEN 1 AND 12),
    CONSTRAINT "hr_policy_versions_payroll_day_chk" CHECK ("payroll_processing_day" IS NULL OR "payroll_processing_day" BETWEEN 1 AND 31),
    CONSTRAINT "hr_policy_versions_salary_day_chk" CHECK ("salary_payment_day" IS NULL OR "salary_payment_day" BETWEEN 1 AND 31),
    CONSTRAINT "hr_policy_versions_non_neg_durations_chk" CHECK (
        ("default_working_minutes" IS NULL OR "default_working_minutes" BETWEEN 1 AND 1440)
        AND ("default_break_minutes" IS NULL OR "default_break_minutes" BETWEEN 0 AND 720)
        AND ("grace_period_minutes" IS NULL OR "grace_period_minutes" >= 0)
        AND ("minimum_half_day_minutes" IS NULL OR "minimum_half_day_minutes" >= 0)
        AND ("minimum_full_day_minutes" IS NULL OR "minimum_full_day_minutes" >= 0)
        AND ("early_checkout_tolerance_minutes" IS NULL OR "early_checkout_tolerance_minutes" >= 0)
        AND ("attendance_correction_window_days" IS NULL OR "attendance_correction_window_days" >= 0)
        AND ("geofence_radius_meters" IS NULL OR "geofence_radius_meters" > 0)
        AND ("probation_period_days" IS NULL OR "probation_period_days" >= 0)
        AND ("notice_period_days" IS NULL OR "notice_period_days" >= 0)
        AND ("retirement_age_years" IS NULL OR "retirement_age_years" BETWEEN 18 AND 100)
        AND ("confirmation_reminder_days" IS NULL OR "confirmation_reminder_days" >= 0)
        AND ("minimum_overtime_minutes" IS NULL OR "minimum_overtime_minutes" >= 0)
    ),
    CONSTRAINT "hr_policy_versions_half_le_full_chk" CHECK (
        "minimum_half_day_minutes" IS NULL
        OR "minimum_full_day_minutes" IS NULL
        OR "minimum_half_day_minutes" <= "minimum_full_day_minutes"
    ),
    CONSTRAINT "hr_policy_versions_published_meta_chk" CHECK (
        ("status" = 'DRAFT' AND "published_at" IS NULL AND "published_by" IS NULL)
        OR ("status" IN ('PUBLISHED', 'ARCHIVED') AND "published_at" IS NOT NULL AND "published_by" IS NOT NULL)
    )
);

CREATE UNIQUE INDEX "hr_policy_versions_policy_version_key" ON "hr_policy_versions"("policy_id", "version_number");
CREATE INDEX "hr_policy_versions_org_status_dates_idx" ON "hr_policy_versions"("organization_id", "status", "effective_from", "effective_to");
CREATE INDEX "hr_policy_versions_policy_status_from_idx" ON "hr_policy_versions"("policy_id", "status", "effective_from");

ALTER TABLE "hr_policy_versions" ADD CONSTRAINT "hr_policy_versions_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hr_policy_versions" ADD CONSTRAINT "hr_policy_versions_policy_id_fkey"
    FOREIGN KEY ("policy_id") REFERENCES "hr_policies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "hr_policy_versions" ADD CONSTRAINT "hr_policy_versions_created_by_fkey"
    FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hr_policy_versions" ADD CONSTRAINT "hr_policy_versions_updated_by_fkey"
    FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "hr_policy_versions" ADD CONSTRAINT "hr_policy_versions_published_by_fkey"
    FOREIGN KEY ("published_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ==============================================================================
-- Database-Layer Integrity Triggers
-- ==============================================================================

-- 1. hrms_configurations organization consistency
CREATE OR REPLACE FUNCTION enforce_hrms_configuration_org_consistency()
RETURNS TRIGGER AS $$
DECLARE
    v_mod_org UUID;
BEGIN
    SELECT "organization_id" INTO v_mod_org FROM "erp_modules" WHERE "id" = NEW."erp_module_id";
    IF v_mod_org IS NULL OR v_mod_org <> NEW."organization_id" THEN
        RAISE EXCEPTION 'HRMS configuration erp_module must belong to the same organization'
            USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_hrms_configuration_org_consistency
    BEFORE INSERT OR UPDATE ON "hrms_configurations"
    FOR EACH ROW EXECUTE FUNCTION enforce_hrms_configuration_org_consistency();

-- 2. hrms_permission_grants organization consistency
CREATE OR REPLACE FUNCTION enforce_hrms_permission_grant_org_consistency()
RETURNS TRIGGER AS $$
DECLARE
    v_user_org UUID;
    v_branch_org UUID;
BEGIN
    SELECT "organization_id" INTO v_user_org FROM "users" WHERE "id" = NEW."user_id";
    SELECT "organization_id" INTO v_branch_org FROM "branches" WHERE "id" = NEW."branch_id";
    IF v_user_org IS NULL OR v_branch_org IS NULL OR v_user_org <> NEW."organization_id" OR v_branch_org <> NEW."organization_id" THEN
        RAISE EXCEPTION 'Cross-organization HRMS permission grant is forbidden'
            USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_hrms_permission_grant_org_consistency
    BEFORE INSERT OR UPDATE ON "hrms_permission_grants"
    FOR EACH ROW EXECUTE FUNCTION enforce_hrms_permission_grant_org_consistency();

-- 3. department_branches organization consistency
CREATE OR REPLACE FUNCTION enforce_department_branch_org_consistency()
RETURNS TRIGGER AS $$
DECLARE
    v_dept_org UUID;
    v_branch_org UUID;
BEGIN
    SELECT "organization_id" INTO v_dept_org FROM "departments" WHERE "id" = NEW."department_id";
    SELECT "organization_id" INTO v_branch_org FROM "branches" WHERE "id" = NEW."branch_id";
    IF v_dept_org IS NULL OR v_branch_org IS NULL OR v_dept_org <> NEW."organization_id" OR v_branch_org <> NEW."organization_id" THEN
        RAISE EXCEPTION 'Cross-organization department branch assignment is forbidden'
            USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_department_branch_org_consistency
    BEFORE INSERT OR UPDATE ON "department_branches"
    FOR EACH ROW EXECUTE FUNCTION enforce_department_branch_org_consistency();

-- 4. department_head_assignments organization consistency
CREATE OR REPLACE FUNCTION enforce_department_head_org_consistency()
RETURNS TRIGGER AS $$
DECLARE
    v_db_org UUID;
    v_emp_org UUID;
BEGIN
    SELECT "organization_id" INTO v_db_org FROM "department_branches" WHERE "id" = NEW."department_branch_id";
    SELECT "organization_id" INTO v_emp_org FROM "employee_profiles" WHERE "id" = NEW."employee_profile_id";
    IF v_db_org IS NULL OR v_emp_org IS NULL OR v_db_org <> NEW."organization_id" OR v_emp_org <> NEW."organization_id" THEN
        RAISE EXCEPTION 'Cross-organization department head assignment is forbidden'
            USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_department_head_org_consistency
    BEFORE INSERT OR UPDATE ON "department_head_assignments"
    FOR EACH ROW EXECUTE FUNCTION enforce_department_head_org_consistency();

-- 5. designations organization consistency
CREATE OR REPLACE FUNCTION enforce_designation_org_consistency()
RETURNS TRIGGER AS $$
DECLARE
    v_dept_org UUID;
BEGIN
    SELECT "organization_id" INTO v_dept_org FROM "departments" WHERE "id" = NEW."department_id";
    IF v_dept_org IS NULL OR v_dept_org <> NEW."organization_id" THEN
        RAISE EXCEPTION 'Cross-organization designation department reference is forbidden'
            USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_designation_org_consistency
    BEFORE INSERT OR UPDATE ON "designations"
    FOR EACH ROW EXECUTE FUNCTION enforce_designation_org_consistency();

-- 6. employee_department_assignments org, dept-designation match, and non-overlap integrity
CREATE OR REPLACE FUNCTION enforce_employee_dept_assignment_integrity()
RETURNS TRIGGER AS $$
DECLARE
    v_emp_org UUID;
    v_branch_org UUID;
    v_dept_org UUID;
    v_desig_org UUID;
    v_desig_dept UUID;
    v_conflict_id UUID;
BEGIN
    SELECT "organization_id" INTO v_emp_org FROM "employee_profiles" WHERE "id" = NEW."employee_profile_id";
    SELECT "organization_id" INTO v_branch_org FROM "branches" WHERE "id" = NEW."branch_id";
    SELECT "organization_id" INTO v_dept_org FROM "departments" WHERE "id" = NEW."department_id";
    SELECT "organization_id", "department_id" INTO v_desig_org, v_desig_dept FROM "designations" WHERE "id" = NEW."designation_id";

    IF v_emp_org IS NULL OR v_branch_org IS NULL OR v_dept_org IS NULL OR v_desig_org IS NULL THEN
        RAISE EXCEPTION 'Referenced employee, branch, department, or designation does not exist'
            USING ERRCODE = '23514';
    END IF;

    IF v_emp_org <> NEW."organization_id" OR v_branch_org <> NEW."organization_id"
        OR v_dept_org <> NEW."organization_id" OR v_desig_org <> NEW."organization_id" THEN
        RAISE EXCEPTION 'Cross-organization employee department assignment is forbidden'
            USING ERRCODE = '23514';
    END IF;

    IF v_desig_dept <> NEW."department_id" THEN
        RAISE EXCEPTION 'Designation does not belong to the specified department'
            USING ERRCODE = '23514';
    END IF;

    -- Prevent overlapping duplicate identical assignment
    SELECT "id" INTO v_conflict_id
    FROM "employee_department_assignments"
    WHERE "employee_profile_id" = NEW."employee_profile_id"
      AND "branch_id" = NEW."branch_id"
      AND "department_id" = NEW."department_id"
      AND "designation_id" = NEW."designation_id"
      AND "id" <> NEW."id"
      AND daterange("effective_from", COALESCE("effective_to", 'infinity'::date), '[]')
          && daterange(NEW."effective_from", COALESCE(NEW."effective_to", 'infinity'::date), '[]')
    LIMIT 1;

    IF v_conflict_id IS NOT NULL THEN
        RAISE EXCEPTION 'Overlapping duplicate employee department assignment is not allowed'
            USING ERRCODE = '23P01';
    END IF;

    -- Prevent overlapping primary assignments for the same employee
    IF NEW."is_primary" = true THEN
        SELECT "id" INTO v_conflict_id
        FROM "employee_department_assignments"
        WHERE "employee_profile_id" = NEW."employee_profile_id"
          AND "is_primary" = true
          AND "id" <> NEW."id"
          AND daterange("effective_from", COALESCE("effective_to", 'infinity'::date), '[]')
              && daterange(NEW."effective_from", COALESCE(NEW."effective_to", 'infinity'::date), '[]')
        LIMIT 1;

        IF v_conflict_id IS NOT NULL THEN
            RAISE EXCEPTION 'Overlapping primary department assignment is not allowed for the same employee'
                USING ERRCODE = '23P01';
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_employee_dept_assignment_integrity
    BEFORE INSERT OR UPDATE ON "employee_department_assignments"
    FOR EACH ROW EXECUTE FUNCTION enforce_employee_dept_assignment_integrity();

-- 7. hr_policies organization consistency
CREATE OR REPLACE FUNCTION enforce_hr_policy_org_consistency()
RETURNS TRIGGER AS $$
DECLARE
    v_branch_org UUID;
BEGIN
    IF NEW."branch_id" IS NOT NULL THEN
        SELECT "organization_id" INTO v_branch_org FROM "branches" WHERE "id" = NEW."branch_id";
        IF v_branch_org IS NULL OR v_branch_org <> NEW."organization_id" THEN
            RAISE EXCEPTION 'Cross-organization HR policy branch reference is forbidden'
                USING ERRCODE = '23514';
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_hr_policy_org_consistency
    BEFORE INSERT OR UPDATE ON "hr_policies"
    FOR EACH ROW EXECUTE FUNCTION enforce_hr_policy_org_consistency();

-- 8. hr_policy_versions immutability and non-overlapping published periods
CREATE OR REPLACE FUNCTION enforce_hr_policy_version_integrity()
RETURNS TRIGGER AS $$
DECLARE
    v_policy_org UUID;
    v_policy_scope "HrPolicyScope";
    v_policy_branch UUID;
    v_overlap_id UUID;
BEGIN
    SELECT "organization_id", "policy_scope", "branch_id"
    INTO v_policy_org, v_policy_scope, v_policy_branch
    FROM "hr_policies"
    WHERE "id" = NEW."policy_id";

    IF v_policy_org IS NULL OR v_policy_org <> NEW."organization_id" THEN
        RAISE EXCEPTION 'Cross-organization HR policy version is forbidden'
            USING ERRCODE = '23514';
    END IF;

    IF TG_OP = 'UPDATE' AND OLD."status" IN ('PUBLISHED', 'ARCHIVED') THEN
        IF OLD."status" = 'ARCHIVED' THEN
            RAISE EXCEPTION 'Archived HR policy versions are immutable'
                USING ERRCODE = '23514';
        END IF;

        -- On PUBLISHED rows, only closing effective_to or transitioning status to ARCHIVED (plus updated_at/updated_by) is allowed
        IF NEW."policy_id" IS DISTINCT FROM OLD."policy_id"
            OR NEW."version_number" IS DISTINCT FROM OLD."version_number"
            OR NEW."effective_from" IS DISTINCT FROM OLD."effective_from"
            OR NEW."timezone" IS DISTINCT FROM OLD."timezone"
            OR NEW."financial_year_start_month" IS DISTINCT FROM OLD."financial_year_start_month"
            OR NEW."working_days_configured" IS DISTINCT FROM OLD."working_days_configured"
            OR NEW."working_days" IS DISTINCT FROM OLD."working_days"
            OR NEW."weekly_off_days_configured" IS DISTINCT FROM OLD."weekly_off_days_configured"
            OR NEW."weekly_off_days" IS DISTINCT FROM OLD."weekly_off_days"
            OR NEW."default_working_minutes" IS DISTINCT FROM OLD."default_working_minutes"
            OR NEW."default_break_minutes" IS DISTINCT FROM OLD."default_break_minutes"
            OR NEW."grace_period_minutes" IS DISTINCT FROM OLD."grace_period_minutes"
            OR NEW."minimum_half_day_minutes" IS DISTINCT FROM OLD."minimum_half_day_minutes"
            OR NEW."minimum_full_day_minutes" IS DISTINCT FROM OLD."minimum_full_day_minutes"
            OR NEW."early_checkout_tolerance_minutes" IS DISTINCT FROM OLD."early_checkout_tolerance_minutes"
            OR NEW."attendance_correction_window_days" IS DISTINCT FROM OLD."attendance_correction_window_days"
            OR NEW."gps_attendance_enabled" IS DISTINCT FROM OLD."gps_attendance_enabled"
            OR NEW."geofence_enabled" IS DISTINCT FROM OLD."geofence_enabled"
            OR NEW."geofence_radius_meters" IS DISTINCT FROM OLD."geofence_radius_meters"
            OR NEW."selfie_attendance_enabled" IS DISTINCT FROM OLD."selfie_attendance_enabled"
            OR NEW."manual_attendance_allowed" IS DISTINCT FROM OLD."manual_attendance_allowed"
            OR NEW."multiple_breaks_allowed" IS DISTINCT FROM OLD."multiple_breaks_allowed"
            OR NEW."probation_period_days" IS DISTINCT FROM OLD."probation_period_days"
            OR NEW."notice_period_days" IS DISTINCT FROM OLD."notice_period_days"
            OR NEW."retirement_age_years" IS DISTINCT FROM OLD."retirement_age_years"
            OR NEW."confirmation_reminder_days" IS DISTINCT FROM OLD."confirmation_reminder_days"
            OR NEW."payroll_cycle" IS DISTINCT FROM OLD."payroll_cycle"
            OR NEW."payroll_processing_day" IS DISTINCT FROM OLD."payroll_processing_day"
            OR NEW."salary_payment_day" IS DISTINCT FROM OLD."salary_payment_day"
            OR NEW."short_month_payment_rule" IS DISTINCT FROM OLD."short_month_payment_rule"
            OR NEW."overtime_enabled" IS DISTINCT FROM OLD."overtime_enabled"
            OR NEW."overtime_requires_approval" IS DISTINCT FROM OLD."overtime_requires_approval"
            OR NEW."minimum_overtime_minutes" IS DISTINCT FROM OLD."minimum_overtime_minutes"
            OR NEW."leave_approval_required" IS DISTINCT FROM OLD."leave_approval_required"
            OR NEW."half_day_leave_allowed" IS DISTINCT FROM OLD."half_day_leave_allowed"
            OR NEW."published_by" IS DISTINCT FROM OLD."published_by"
            OR NEW."published_at" IS DISTINCT FROM OLD."published_at"
            OR NEW."status" NOT IN ('PUBLISHED', 'ARCHIVED') THEN
            RAISE EXCEPTION 'Published HR policy version configuration is immutable'
                USING ERRCODE = '23514';
        END IF;
    END IF;

    IF NEW."status" = 'PUBLISHED' THEN
        SELECT pv."id" INTO v_overlap_id
        FROM "hr_policy_versions" pv
        INNER JOIN "hr_policies" p ON p."id" = pv."policy_id"
        WHERE p."organization_id" = NEW."organization_id"
          AND p."policy_scope" = v_policy_scope
          AND (
              (v_policy_scope = 'ORGANIZATION' AND p."branch_id" IS NULL)
              OR (v_policy_scope = 'BRANCH' AND p."branch_id" = v_policy_branch)
          )
          AND pv."status" = 'PUBLISHED'
          AND pv."id" <> NEW."id"
          AND daterange(pv."effective_from", COALESCE(pv."effective_to", 'infinity'::date), '[]')
              && daterange(NEW."effective_from", COALESCE(NEW."effective_to", 'infinity'::date), '[]')
        LIMIT 1;

        IF v_overlap_id IS NOT NULL THEN
            RAISE EXCEPTION 'Overlapping published HR policy version exists for this scope and date range'
                USING ERRCODE = '23P01';
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_hr_policy_version_integrity
    BEFORE INSERT OR UPDATE ON "hr_policy_versions"
    FOR EACH ROW EXECUTE FUNCTION enforce_hr_policy_version_integrity();
