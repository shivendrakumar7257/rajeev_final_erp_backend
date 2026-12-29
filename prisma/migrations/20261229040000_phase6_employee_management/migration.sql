-- Phase 6 Additive Migration: Centralized Employee Management, Module Head Assignment & Shared Aadhaar Registry
-- Preserves all Phase 1 through Phase 5 tables, records, indexes, and constraints.

-- AlterEnum: Add Phase 6 Employee Management & Onboarding audit actions
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_ACTIVATED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_DEACTIVATED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_ASSIGNMENT_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_ASSIGNMENT_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_ASSIGNMENT_REVOKED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_HEAD_ASSIGNED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_HEAD_REMOVED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_INVITATION_SENT';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_INVITATION_FAILED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_INVITATION_RESENT';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_FIRST_PASSWORD_CHANGED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_DOCUMENT_VIEWED';

-- CreateEnum: Phase 6 structural enums
CREATE TYPE "Gender" AS ENUM ('MALE', 'FEMALE', 'OTHER', 'PREFER_NOT_TO_SAY');
CREATE TYPE "EmploymentType" AS ENUM ('FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERN', 'CONSULTANT', 'PROBATION');
CREATE TYPE "EmployeeAssignmentRole" AS ENUM ('HEAD', 'EMPLOYEE');

-- CreateTable: Shared Aadhaar identity registry preventing duplicates across Admin and Employee identities
CREATE TABLE "aadhaar_identity_registry" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "aadhaar_fingerprint" TEXT NOT NULL,
    "identity_type" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "aadhaar_identity_registry_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "aadhaar_identity_registry_type_chk" CHECK ("identity_type" IN ('ADMIN', 'EMPLOYEE'))
);

-- CreateTable: Transaction-safe per-organization Employee ID counter (EMP-0001, EMP-0002, ...)
CREATE TABLE "employee_code_counters" (
    "organization_id" UUID NOT NULL,
    "last_value" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "employee_code_counters_pkey" PRIMARY KEY ("organization_id"),
    CONSTRAINT "employee_code_counters_non_negative_chk" CHECK ("last_value" >= 0)
);

-- CreateTable: Centralized Employee profile (1-to-1 with users table)
CREATE TABLE "employee_profiles" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_code" TEXT NOT NULL,
    "gender" "Gender" NOT NULL,
    "date_of_birth" DATE NOT NULL,
    "address" TEXT NOT NULL,
    "secondary_mobile" TEXT,
    "emergency_contact_name" TEXT,
    "emergency_contact_mobile" TEXT,
    "blood_group" TEXT,
    "designation" TEXT NOT NULL,
    "joining_date" DATE NOT NULL,
    "employment_type" "EmploymentType",
    "reporting_manager_id" UUID,
    "aadhaar_last_four" TEXT NOT NULL,
    "aadhaar_fingerprint" TEXT NOT NULL,
    "profile_photo_key" TEXT NOT NULL,
    "onboarding_completed_at" TIMESTAMPTZ(3),
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "employee_profiles_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "employee_profiles_aadhaar_last_four_chk" CHECK ("aadhaar_last_four" ~ '^[0-9]{4}$'),
    CONSTRAINT "employee_profiles_dob_before_joining_chk" CHECK ("date_of_birth" < "joining_date")
);

-- CreateTable: Encrypted Employee identity documents (1 PDF or front/back images)
CREATE TABLE "employee_identity_documents" (
    "id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "encrypted_file_key" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "file_size" INTEGER NOT NULL,
    "uploaded_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "employee_identity_documents_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "employee_identity_documents_file_size_positive_chk" CHECK ("file_size" > 0)
);

-- CreateTable: Normalized Employee branch/module assignments with structural role (HEAD / EMPLOYEE)
CREATE TABLE "employee_module_assignments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "module_id" UUID NOT NULL,
    "assignment_role" "EmployeeAssignmentRole" NOT NULL,
    "can_read" BOOLEAN NOT NULL DEFAULT true,
    "can_write" BOOLEAN NOT NULL DEFAULT false,
    "assigned_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "revoked_by" UUID,

    CONSTRAINT "employee_module_assignments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "employee_module_assignments_write_implies_read_chk" CHECK (NOT "can_write" OR "can_read"),
    CONSTRAINT "employee_module_assignments_revocation_pair_chk" CHECK (
        ("revoked_at" IS NULL AND "revoked_by" IS NULL)
        OR ("revoked_at" IS NOT NULL)
    )
);

-- CreateIndex: aadhaar_identity_registry
CREATE UNIQUE INDEX "aadhaar_identity_registry_user_id_key" ON "aadhaar_identity_registry"("user_id");
CREATE UNIQUE INDEX "aadhaar_identity_registry_org_fp_key" ON "aadhaar_identity_registry"("organization_id", "aadhaar_fingerprint");
CREATE INDEX "aadhaar_identity_registry_org_id_idx" ON "aadhaar_identity_registry"("organization_id");

-- CreateIndex: employee_profiles
CREATE UNIQUE INDEX "employee_profiles_user_id_key" ON "employee_profiles"("user_id");
CREATE UNIQUE INDEX "employee_profiles_profile_photo_key_key" ON "employee_profiles"("profile_photo_key");
CREATE UNIQUE INDEX "employee_profiles_org_code_key" ON "employee_profiles"("organization_id", "employee_code");
CREATE UNIQUE INDEX "employee_profiles_org_aadhaar_fp_key" ON "employee_profiles"("organization_id", "aadhaar_fingerprint");
CREATE INDEX "employee_profiles_org_id_idx" ON "employee_profiles"("organization_id");
CREATE INDEX "employee_profiles_code_idx" ON "employee_profiles"("employee_code");
CREATE INDEX "employee_profiles_reporting_manager_idx" ON "employee_profiles"("reporting_manager_id");
CREATE INDEX "employee_profiles_onboarding_completed_idx" ON "employee_profiles"("onboarding_completed_at");
CREATE INDEX "employee_profiles_created_at_idx" ON "employee_profiles"("created_at");

-- CreateIndex: employee_identity_documents
CREATE UNIQUE INDEX "employee_identity_documents_encrypted_file_key_key" ON "employee_identity_documents"("encrypted_file_key");
CREATE INDEX "employee_identity_docs_emp_deleted_idx" ON "employee_identity_documents"("employee_profile_id", "deleted_at");

-- CreateIndex: employee_module_assignments
CREATE INDEX "employee_module_assignments_org_id_idx" ON "employee_module_assignments"("organization_id");
CREATE INDEX "employee_module_assignments_emp_active_idx" ON "employee_module_assignments"("employee_profile_id", "revoked_at");
CREATE INDEX "employee_module_assignments_branch_module_active_idx" ON "employee_module_assignments"("branch_id", "module_id", "revoked_at");
CREATE INDEX "employee_module_assignments_org_bm_active_idx" ON "employee_module_assignments"("organization_id", "branch_id", "module_id", "revoked_at");

-- Prevent duplicate active employee + branch + module assignments
CREATE UNIQUE INDEX "employee_module_assignments_active_unique_idx"
    ON "employee_module_assignments"("employee_profile_id", "branch_id", "module_id")
    WHERE "revoked_at" IS NULL;

-- AddForeignKey: aadhaar_identity_registry
ALTER TABLE "aadhaar_identity_registry" ADD CONSTRAINT "aadhaar_identity_registry_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "aadhaar_identity_registry" ADD CONSTRAINT "aadhaar_identity_registry_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey: employee_code_counters
ALTER TABLE "employee_code_counters" ADD CONSTRAINT "employee_code_counters_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey: employee_profiles
ALTER TABLE "employee_profiles" ADD CONSTRAINT "employee_profiles_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "employee_profiles" ADD CONSTRAINT "employee_profiles_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "employee_profiles" ADD CONSTRAINT "employee_profiles_reporting_manager_id_fkey"
    FOREIGN KEY ("reporting_manager_id") REFERENCES "employee_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "employee_profiles" ADD CONSTRAINT "employee_profiles_created_by_fkey"
    FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "employee_profiles" ADD CONSTRAINT "employee_profiles_updated_by_fkey"
    FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey: employee_identity_documents
ALTER TABLE "employee_identity_documents" ADD CONSTRAINT "employee_identity_documents_employee_profile_id_fkey"
    FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "employee_identity_documents" ADD CONSTRAINT "employee_identity_documents_uploaded_by_fkey"
    FOREIGN KEY ("uploaded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey: employee_module_assignments
ALTER TABLE "employee_module_assignments" ADD CONSTRAINT "employee_module_assignments_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "employee_module_assignments" ADD CONSTRAINT "employee_module_assignments_employee_profile_id_fkey"
    FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "employee_module_assignments" ADD CONSTRAINT "employee_module_assignments_branch_id_fkey"
    FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "employee_module_assignments" ADD CONSTRAINT "employee_module_assignments_module_id_fkey"
    FOREIGN KEY ("module_id") REFERENCES "erp_modules"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "employee_module_assignments" ADD CONSTRAINT "employee_module_assignments_assigned_by_fkey"
    FOREIGN KEY ("assigned_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "employee_module_assignments" ADD CONSTRAINT "employee_module_assignments_updated_by_fkey"
    FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "employee_module_assignments" ADD CONSTRAINT "employee_module_assignments_revoked_by_fkey"
    FOREIGN KEY ("revoked_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Enforce cross-organization consistency at the database layer via trigger
CREATE OR REPLACE FUNCTION enforce_employee_module_assignment_org_consistency()
RETURNS TRIGGER AS $$
DECLARE
    v_emp_org UUID;
    v_branch_org UUID;
    v_module_org UUID;
BEGIN
    SELECT "organization_id" INTO v_emp_org FROM "employee_profiles" WHERE "id" = NEW."employee_profile_id";
    SELECT "organization_id" INTO v_branch_org FROM "branches" WHERE "id" = NEW."branch_id";
    SELECT "organization_id" INTO v_module_org FROM "erp_modules" WHERE "id" = NEW."module_id";

    IF v_emp_org IS NULL OR v_branch_org IS NULL OR v_module_org IS NULL THEN
        RAISE EXCEPTION 'Referenced employee_profile, branch, or erp_module does not exist';
    END IF;

    IF v_emp_org <> NEW."organization_id" OR v_branch_org <> NEW."organization_id" OR v_module_org <> NEW."organization_id" THEN
        RAISE EXCEPTION 'Cross-organization employee module assignment is forbidden'
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_employee_module_assignment_org_consistency
    BEFORE INSERT OR UPDATE ON "employee_module_assignments"
    FOR EACH ROW EXECUTE FUNCTION enforce_employee_module_assignment_org_consistency();

-- Backfill existing Admin Aadhaar fingerprints into the shared identity registry (idempotent)
INSERT INTO "aadhaar_identity_registry" ("id", "organization_id", "user_id", "aadhaar_fingerprint", "identity_type", "created_at", "updated_at")
SELECT gen_random_uuid(), "organization_id", "user_id", "aadhaar_fingerprint", 'ADMIN', NOW(), NOW()
FROM "admin_profiles"
ON CONFLICT DO NOTHING;
