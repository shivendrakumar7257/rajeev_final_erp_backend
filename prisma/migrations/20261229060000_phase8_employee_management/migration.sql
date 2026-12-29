-- CreateEnum
CREATE TYPE "MaritalStatus" AS ENUM ('SINGLE', 'MARRIED', 'DIVORCED', 'WIDOWED', 'SEPARATED', 'PREFER_NOT_TO_SAY');

-- CreateEnum
CREATE TYPE "DocumentVerificationStatus" AS ENUM ('PENDING', 'VERIFIED', 'REJECTED', 'REUPLOAD_REQUIRED');

-- CreateEnum
CREATE TYPE "QualificationResultType" AS ENUM ('PERCENTAGE', 'CGPA', 'GPA', 'GRADE', 'DIVISION', 'PASS_FAIL');

-- CreateEnum
CREATE TYPE "EmployeeIdCardStatus" AS ENUM ('DRAFT', 'ACTIVE', 'REVOKED', 'LOST', 'REPLACED');

-- CreateEnum
CREATE TYPE "BulkJobStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'PARTIAL_FAILURE', 'FAILED');

-- CreateEnum
CREATE TYPE "OnboardingStatus" AS ENUM ('NOT_STARTED', 'IN_PROGRESS', 'SUBMITTED', 'CHANGES_REQUESTED', 'APPROVED', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "OnboardingTaskStatus" AS ENUM ('PENDING', 'IN_PROGRESS', 'COMPLETED', 'REJECTED', 'SKIPPED');

-- CreateEnum
CREATE TYPE "OnboardingTaskType" AS ENUM ('PROFILE_COMPLETION', 'DOCUMENT_UPLOAD', 'DOCUMENT_VERIFICATION', 'POLICY_ACKNOWLEDGMENT', 'DEPARTMENT_ASSIGNMENT', 'DESIGNATION_ASSIGNMENT', 'REPORTING_MANAGER', 'APPOINTMENT_LETTER', 'ID_CARD_ISSUANCE', 'MANUAL_TASK');

-- CreateEnum
CREATE TYPE "OnboardingResponsibleParty" AS ENUM ('EMPLOYEE', 'HR', 'REPORTING_MANAGER');

-- CreateEnum
CREATE TYPE "EmployeeLetterType" AS ENUM ('OFFER_LETTER', 'APPOINTMENT_LETTER');

-- CreateEnum
CREATE TYPE "EmployeeLetterStatus" AS ENUM ('DRAFT', 'ISSUED', 'REVOKED');

-- CreateEnum
CREATE TYPE "ReminderEntityType" AS ENUM ('DOCUMENT_VERSION', 'PROFESSIONAL_REGISTRATION');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_PROFILE_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_EMERGENCY_CONTACT_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_EMERGENCY_CONTACT_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_EMERGENCY_CONTACT_DELETED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_DEPENDENT_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_DEPENDENT_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_DEPENDENT_DELETED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_QUALIFICATION_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_QUALIFICATION_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_QUALIFICATION_DELETED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_WORK_EXPERIENCE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_WORK_EXPERIENCE_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_WORK_EXPERIENCE_DELETED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_PROFESSIONAL_REG_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_PROFESSIONAL_REG_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_PROFESSIONAL_REG_VERIFIED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_PROFESSIONAL_REG_DELETED';
ALTER TYPE "AuditAction" ADD VALUE 'HR_DOCUMENT_CATEGORY_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'HR_DOCUMENT_CATEGORY_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'HR_DOCUMENT_CATEGORY_DELETED';
ALTER TYPE "AuditAction" ADD VALUE 'HR_DOCUMENT_CATEGORY_RESTORED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_DOCUMENT_UPLOADED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_DOCUMENT_DOWNLOADED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_DOCUMENT_VERSION_UPLOADED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_DOCUMENT_VERIFIED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_DOCUMENT_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_DOCUMENT_REUPLOAD_REQUESTED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_DOCUMENT_DELETED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_DOCUMENT_RESTORED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCUMENT_EXPIRY_REMINDER_SENT';
ALTER TYPE "AuditAction" ADD VALUE 'ID_CARD_SETTINGS_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'ID_CARD_GENERATED';
ALTER TYPE "AuditAction" ADD VALUE 'ID_CARD_DOWNLOADED';
ALTER TYPE "AuditAction" ADD VALUE 'ID_CARD_REGENERATED';
ALTER TYPE "AuditAction" ADD VALUE 'ID_CARD_REVOKED';
ALTER TYPE "AuditAction" ADD VALUE 'ID_CARD_MARKED_LOST';
ALTER TYPE "AuditAction" ADD VALUE 'ID_CARD_REPLACED';
ALTER TYPE "AuditAction" ADD VALUE 'ID_CARD_BULK_JOB_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'ONBOARDING_TEMPLATE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'ONBOARDING_TEMPLATE_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'ONBOARDING_STARTED';
ALTER TYPE "AuditAction" ADD VALUE 'ONBOARDING_TASK_COMPLETED';
ALTER TYPE "AuditAction" ADD VALUE 'ONBOARDING_TASK_REVIEWED';
ALTER TYPE "AuditAction" ADD VALUE 'ONBOARDING_SUBMITTED';
ALTER TYPE "AuditAction" ADD VALUE 'ONBOARDING_APPROVED';
ALTER TYPE "AuditAction" ADD VALUE 'ONBOARDING_CHANGES_REQUESTED';
ALTER TYPE "AuditAction" ADD VALUE 'ONBOARDING_COMPLETED';
ALTER TYPE "AuditAction" ADD VALUE 'HR_POLICY_ACKNOWLEDGED';
ALTER TYPE "AuditAction" ADD VALUE 'LETTER_TEMPLATE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'LETTER_TEMPLATE_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_LETTER_ISSUED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_LETTER_DOWNLOADED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_LETTER_REVOKED';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "HrmsCapability" ADD VALUE 'HR_EMPLOYEE_PROFILE';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_EMPLOYEE_DOCUMENTS';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_DOCUMENT_CATEGORIES';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_DOCUMENT_VERIFICATION';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_SENSITIVE_DOCUMENTS';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_EMPLOYEE_ID_CARDS';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_ONBOARDING';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_ONBOARDING_APPROVAL';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_LETTER_MANAGEMENT';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_ID_CARD_SETTINGS';

-- AlterTable
ALTER TABLE "employee_profiles" ADD COLUMN     "current_address" TEXT,
ADD COLUMN     "marital_status" "MaritalStatus",
ADD COLUMN     "nationality" TEXT,
ADD COLUMN     "permanent_address" TEXT,
ADD COLUMN     "personal_email" TEXT,
ADD COLUMN     "professional_summary" TEXT,
ADD COLUMN     "same_as_current_address" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "work_location" TEXT;

-- CreateTable
CREATE TABLE "employee_emergency_contacts" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "full_name" TEXT NOT NULL,
    "relationship" TEXT NOT NULL,
    "mobile" TEXT NOT NULL,
    "alternate_mobile" TEXT,
    "address" TEXT,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "employee_emergency_contacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_dependents" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "full_name" TEXT NOT NULL,
    "relationship" TEXT NOT NULL,
    "date_of_birth" DATE,
    "gender" "Gender",
    "contact_number" TEXT,
    "is_emergency_contact" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "employee_dependents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_qualifications" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "qualification_name" TEXT NOT NULL,
    "institution_name" TEXT NOT NULL,
    "university_or_board" TEXT NOT NULL,
    "specialization" TEXT,
    "start_year" INTEGER,
    "passing_year" INTEGER,
    "result_type" "QualificationResultType",
    "result_value" TEXT,
    "document_id" UUID,
    "verification_status" "DocumentVerificationStatus" NOT NULL DEFAULT 'PENDING',
    "verified_by" UUID,
    "verified_at" TIMESTAMPTZ(3),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "employee_qualifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_work_experiences" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "company_name" TEXT NOT NULL,
    "designation" TEXT NOT NULL,
    "department" TEXT,
    "joining_date" DATE NOT NULL,
    "relieving_date" DATE,
    "is_current_employment" BOOLEAN NOT NULL DEFAULT false,
    "work_location" TEXT,
    "reason_for_leaving" TEXT,
    "description" TEXT,
    "experience_document_id" UUID,
    "relieving_document_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "employee_work_experiences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_professional_registrations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "registration_type" TEXT NOT NULL,
    "registration_number" TEXT NOT NULL,
    "issuing_authority" TEXT NOT NULL,
    "registration_council" TEXT,
    "specialization" TEXT,
    "issue_date" DATE NOT NULL,
    "expiry_date" DATE,
    "document_id" UUID,
    "previous_registration_id" UUID,
    "verification_status" "DocumentVerificationStatus" NOT NULL DEFAULT 'PENDING',
    "verified_by" UUID,
    "verified_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "employee_professional_registrations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_document_categories" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "category_code" TEXT NOT NULL,
    "category_name" TEXT NOT NULL,
    "description" TEXT,
    "is_required" BOOLEAN NOT NULL DEFAULT false,
    "allow_multiple" BOOLEAN NOT NULL DEFAULT false,
    "requires_verification" BOOLEAN NOT NULL DEFAULT true,
    "requires_expiry_date" BOOLEAN NOT NULL DEFAULT false,
    "is_sensitive" BOOLEAN NOT NULL DEFAULT false,
    "employee_can_upload" BOOLEAN NOT NULL DEFAULT true,
    "employee_can_download" BOOLEAN NOT NULL DEFAULT true,
    "allowed_file_types" TEXT[] DEFAULT ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']::TEXT[],
    "maximum_file_size_mb" INTEGER NOT NULL DEFAULT 10,
    "applicable_branch_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "applicable_department_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "applicable_designation_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "applicable_employment_types" "EmploymentType"[] DEFAULT ARRAY[]::"EmploymentType"[],
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),
    "deleted_by" UUID,

    CONSTRAINT "employee_document_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_documents" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "current_version_id" UUID,
    "uploaded_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),
    "deleted_by" UUID,

    CONSTRAINT "employee_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_document_versions" (
    "id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "version_number" INTEGER NOT NULL,
    "storage_key" TEXT NOT NULL,
    "original_file_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "file_size" INTEGER NOT NULL,
    "is_encrypted" BOOLEAN NOT NULL DEFAULT false,
    "issue_date" DATE,
    "expiry_date" DATE,
    "verification_status" "DocumentVerificationStatus" NOT NULL DEFAULT 'PENDING',
    "verified_by" UUID,
    "verified_at" TIMESTAMPTZ(3),
    "rejection_reason" TEXT,
    "row_version" INTEGER NOT NULL DEFAULT 1,
    "uploaded_by" UUID NOT NULL,
    "uploaded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "replaced_at" TIMESTAMPTZ(3),

    CONSTRAINT "employee_document_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_expiry_reminder_logs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "entity_type" "ReminderEntityType" NOT NULL,
    "entity_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "reminder_days_before" INTEGER NOT NULL,
    "target_expiry_date" DATE NOT NULL,
    "recipient_email" TEXT NOT NULL,
    "delivery_status" "EmailDeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "sanitized_failure_reason" TEXT,
    "sent_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_expiry_reminder_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scheduled_job_locks" (
    "job_name" TEXT NOT NULL,
    "locked_until" TIMESTAMPTZ(3) NOT NULL,
    "locked_by" TEXT NOT NULL,
    "last_run_at" TIMESTAMPTZ(3),
    "last_status" TEXT,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "scheduled_job_locks_pkey" PRIMARY KEY ("job_name")
);

-- CreateTable
CREATE TABLE "employee_id_card_settings" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "organization_display_name" TEXT NOT NULL,
    "logo_storage_key" TEXT,
    "logo_mime_type" TEXT,
    "signature_storage_key" TEXT,
    "signature_mime_type" TEXT,
    "company_address" TEXT NOT NULL,
    "official_contact_number" TEXT NOT NULL,
    "official_website" TEXT,
    "primary_color" TEXT NOT NULL DEFAULT '#0F4C81',
    "secondary_color" TEXT NOT NULL DEFAULT '#1E88E5',
    "validity_months" INTEGER NOT NULL DEFAULT 24,
    "front_display_fields" JSONB NOT NULL,
    "back_display_fields" JSONB NOT NULL,
    "show_blood_group" BOOLEAN NOT NULL DEFAULT false,
    "show_emergency_contact" BOOLEAN NOT NULL DEFAULT false,
    "terms_and_instructions" TEXT,
    "auto_generation_enabled" BOOLEAN NOT NULL DEFAULT false,
    "public_qr_verification_enabled" BOOLEAN NOT NULL DEFAULT false,
    "public_show_employee_name" BOOLEAN NOT NULL DEFAULT true,
    "public_show_masked_code" BOOLEAN NOT NULL DEFAULT true,
    "public_show_designation" BOOLEAN NOT NULL DEFAULT true,
    "template_version" INTEGER NOT NULL DEFAULT 1,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "employee_id_card_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "id_card_number_counters" (
    "organization_id" UUID NOT NULL,
    "last_value" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "id_card_number_counters_pkey" PRIMARY KEY ("organization_id")
);

-- CreateTable
CREATE TABLE "employee_id_cards" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "card_number" TEXT NOT NULL,
    "version_number" INTEGER NOT NULL,
    "verification_token_hash" TEXT NOT NULL,
    "issued_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "valid_from" DATE NOT NULL,
    "valid_until" DATE NOT NULL,
    "status" "EmployeeIdCardStatus" NOT NULL DEFAULT 'ACTIVE',
    "pdf_storage_key" TEXT,
    "template_version" INTEGER NOT NULL,
    "snapshot_data" JSONB NOT NULL,
    "generated_by" UUID NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "revoked_by" UUID,
    "revocation_reason" TEXT,
    "replaced_by_card_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "employee_id_cards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "id_card_bulk_jobs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "requested_by" UUID NOT NULL,
    "status" "BulkJobStatus" NOT NULL DEFAULT 'PENDING',
    "layout" TEXT NOT NULL DEFAULT 'A4',
    "total_requested" INTEGER NOT NULL,
    "processed_count" INTEGER NOT NULL DEFAULT 0,
    "failed_count" INTEGER NOT NULL DEFAULT 0,
    "pending_count" INTEGER NOT NULL DEFAULT 0,
    "pdf_storage_key" TEXT,
    "results" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(3),

    CONSTRAINT "id_card_bulk_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "onboarding_templates" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "template_name" TEXT NOT NULL,
    "description" TEXT,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "applicable_branch_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "applicable_department_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "applicable_designation_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "applicable_employment_types" "EmploymentType"[] DEFAULT ARRAY[]::"EmploymentType"[],
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version_number" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "onboarding_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "onboarding_template_items" (
    "id" UUID NOT NULL,
    "template_id" UUID NOT NULL,
    "item_name" TEXT NOT NULL,
    "description" TEXT,
    "item_type" "OnboardingTaskType" NOT NULL,
    "responsible_party" "OnboardingResponsibleParty" NOT NULL,
    "is_mandatory" BOOLEAN NOT NULL DEFAULT true,
    "display_order" INTEGER NOT NULL DEFAULT 0,
    "required_document_category_id" UUID,
    "policy_version_id" UUID,
    "due_after_days" INTEGER,
    "requires_approval" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "onboarding_template_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_hr_onboardings" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "template_id" UUID NOT NULL,
    "template_version" INTEGER NOT NULL,
    "template_snapshot" JSONB NOT NULL,
    "status" "OnboardingStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "due_date" DATE,
    "submitted_at" TIMESTAMPTZ(3),
    "approved_at" TIMESTAMPTZ(3),
    "approved_by" UUID,
    "completed_at" TIMESTAMPTZ(3),
    "rejection_reason" TEXT,
    "row_version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "employee_hr_onboardings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_onboarding_tasks" (
    "id" UUID NOT NULL,
    "onboarding_id" UUID NOT NULL,
    "task_name" TEXT NOT NULL,
    "description" TEXT,
    "task_type" "OnboardingTaskType" NOT NULL,
    "is_mandatory" BOOLEAN NOT NULL DEFAULT true,
    "responsible_party" "OnboardingResponsibleParty" NOT NULL,
    "display_order" INTEGER NOT NULL DEFAULT 0,
    "required_document_category_id" UUID,
    "policy_version_id" UUID,
    "requires_approval" BOOLEAN NOT NULL DEFAULT false,
    "status" "OnboardingTaskStatus" NOT NULL DEFAULT 'PENDING',
    "due_date" DATE,
    "completed_by" UUID,
    "completed_at" TIMESTAMPTZ(3),
    "reviewed_by" UUID,
    "reviewed_at" TIMESTAMPTZ(3),
    "rejection_reason" TEXT,
    "notes" TEXT,
    "history" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "employee_onboarding_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_policy_acknowledgments" (
    "id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "policy_version_id" UUID NOT NULL,
    "acknowledged_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "request_id" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_policy_acknowledgments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "letter_templates" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "letter_type" "EmployeeLetterType" NOT NULL,
    "template_name" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "body_content" TEXT NOT NULL,
    "version_number" INTEGER NOT NULL DEFAULT 1,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "letter_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "letter_number_counters" (
    "organization_id" UUID NOT NULL,
    "last_value" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "letter_number_counters_pkey" PRIMARY KEY ("organization_id")
);

-- CreateTable
CREATE TABLE "employee_letters" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "template_id" UUID NOT NULL,
    "template_version" INTEGER NOT NULL,
    "letter_type" "EmployeeLetterType" NOT NULL,
    "status" "EmployeeLetterStatus" NOT NULL DEFAULT 'ISSUED',
    "version_number" INTEGER NOT NULL DEFAULT 1,
    "letter_number" TEXT NOT NULL,
    "rendered_subject" TEXT NOT NULL,
    "rendered_body" TEXT NOT NULL,
    "pdf_storage_key" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "issued_by" UUID NOT NULL,
    "issued_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_by" UUID,
    "revoked_at" TIMESTAMPTZ(3),
    "revocation_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "employee_letters_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "emp_emergency_contacts_org_emp_idx" ON "employee_emergency_contacts"("organization_id", "employee_profile_id", "deleted_at");

-- CreateIndex
CREATE INDEX "emp_dependents_org_emp_idx" ON "employee_dependents"("organization_id", "employee_profile_id", "deleted_at");

-- CreateIndex
CREATE INDEX "emp_qualifications_org_emp_idx" ON "employee_qualifications"("organization_id", "employee_profile_id", "deleted_at");

-- CreateIndex
CREATE INDEX "emp_qualifications_doc_idx" ON "employee_qualifications"("document_id");

-- CreateIndex
CREATE INDEX "emp_work_exp_org_emp_idx" ON "employee_work_experiences"("organization_id", "employee_profile_id", "deleted_at");

-- CreateIndex
CREATE INDEX "emp_prof_regs_org_emp_idx" ON "employee_professional_registrations"("organization_id", "employee_profile_id", "deleted_at");

-- CreateIndex
CREATE INDEX "emp_prof_regs_org_expiry_idx" ON "employee_professional_registrations"("organization_id", "expiry_date", "deleted_at");

-- CreateIndex
CREATE INDEX "emp_doc_categories_org_state_idx" ON "employee_document_categories"("organization_id", "deleted_at", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "employee_documents_current_version_id_key" ON "employee_documents"("current_version_id");

-- CreateIndex
CREATE INDEX "emp_documents_org_emp_deleted_idx" ON "employee_documents"("organization_id", "employee_profile_id", "deleted_at");

-- CreateIndex
CREATE INDEX "emp_documents_org_cat_deleted_idx" ON "employee_documents"("organization_id", "category_id", "deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "employee_document_versions_storage_key_key" ON "employee_document_versions"("storage_key");

-- CreateIndex
CREATE INDEX "emp_doc_versions_status_expiry_idx" ON "employee_document_versions"("verification_status", "expiry_date");

-- CreateIndex
CREATE INDEX "emp_doc_versions_expiry_idx" ON "employee_document_versions"("expiry_date");

-- CreateIndex
CREATE UNIQUE INDEX "emp_doc_versions_doc_version_key" ON "employee_document_versions"("document_id", "version_number");

-- CreateIndex
CREATE INDEX "doc_expiry_reminder_org_status_idx" ON "document_expiry_reminder_logs"("organization_id", "delivery_status");

-- CreateIndex
CREATE UNIQUE INDEX "doc_expiry_reminder_idempotent_key" ON "document_expiry_reminder_logs"("entity_type", "entity_id", "reminder_days_before", "target_expiry_date");

-- CreateIndex
CREATE UNIQUE INDEX "employee_id_card_settings_organization_id_key" ON "employee_id_card_settings"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "employee_id_cards_verification_token_hash_key" ON "employee_id_cards"("verification_token_hash");

-- CreateIndex
CREATE UNIQUE INDEX "employee_id_cards_pdf_storage_key_key" ON "employee_id_cards"("pdf_storage_key");

-- CreateIndex
CREATE INDEX "emp_id_cards_org_emp_status_idx" ON "employee_id_cards"("organization_id", "employee_profile_id", "status");

-- CreateIndex
CREATE INDEX "emp_id_cards_status_valid_until_idx" ON "employee_id_cards"("status", "valid_until");

-- CreateIndex
CREATE UNIQUE INDEX "emp_id_cards_org_number_key" ON "employee_id_cards"("organization_id", "card_number");

-- CreateIndex
CREATE INDEX "id_card_bulk_jobs_org_created_idx" ON "id_card_bulk_jobs"("organization_id", "created_at");

-- CreateIndex
CREATE INDEX "onboarding_templates_org_active_idx" ON "onboarding_templates"("organization_id", "is_active");

-- CreateIndex
CREATE INDEX "onboarding_template_items_tpl_order_idx" ON "onboarding_template_items"("template_id", "display_order");

-- CreateIndex
CREATE INDEX "emp_hr_onboardings_org_status_idx" ON "employee_hr_onboardings"("organization_id", "status");

-- CreateIndex
CREATE INDEX "emp_hr_onboardings_emp_status_idx" ON "employee_hr_onboardings"("employee_profile_id", "status");

-- CreateIndex
CREATE INDEX "emp_onboarding_tasks_ob_order_idx" ON "employee_onboarding_tasks"("onboarding_id", "display_order");

-- CreateIndex
CREATE INDEX "emp_onboarding_tasks_status_due_idx" ON "employee_onboarding_tasks"("status", "due_date");

-- CreateIndex
CREATE INDEX "emp_policy_ack_version_idx" ON "employee_policy_acknowledgments"("policy_version_id");

-- CreateIndex
CREATE UNIQUE INDEX "emp_policy_ack_emp_version_key" ON "employee_policy_acknowledgments"("employee_profile_id", "policy_version_id");

-- CreateIndex
CREATE INDEX "letter_templates_org_type_active_idx" ON "letter_templates"("organization_id", "letter_type", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "employee_letters_pdf_storage_key_key" ON "employee_letters"("pdf_storage_key");

-- CreateIndex
CREATE INDEX "emp_letters_org_emp_type_idx" ON "employee_letters"("organization_id", "employee_profile_id", "letter_type");

-- CreateIndex
CREATE UNIQUE INDEX "emp_letters_org_number_key" ON "employee_letters"("organization_id", "letter_number");

-- AddForeignKey
ALTER TABLE "employee_emergency_contacts" ADD CONSTRAINT "employee_emergency_contacts_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_emergency_contacts" ADD CONSTRAINT "employee_emergency_contacts_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_dependents" ADD CONSTRAINT "employee_dependents_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_dependents" ADD CONSTRAINT "employee_dependents_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_qualifications" ADD CONSTRAINT "employee_qualifications_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_qualifications" ADD CONSTRAINT "employee_qualifications_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_qualifications" ADD CONSTRAINT "employee_qualifications_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "employee_documents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_qualifications" ADD CONSTRAINT "employee_qualifications_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_qualifications" ADD CONSTRAINT "employee_qualifications_verified_by_fkey" FOREIGN KEY ("verified_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_work_experiences" ADD CONSTRAINT "employee_work_experiences_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_work_experiences" ADD CONSTRAINT "employee_work_experiences_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_work_experiences" ADD CONSTRAINT "employee_work_experiences_experience_document_id_fkey" FOREIGN KEY ("experience_document_id") REFERENCES "employee_documents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_work_experiences" ADD CONSTRAINT "employee_work_experiences_relieving_document_id_fkey" FOREIGN KEY ("relieving_document_id") REFERENCES "employee_documents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_professional_registrations" ADD CONSTRAINT "employee_professional_registrations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_professional_registrations" ADD CONSTRAINT "employee_professional_registrations_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_professional_registrations" ADD CONSTRAINT "employee_professional_registrations_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "employee_documents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_professional_registrations" ADD CONSTRAINT "employee_professional_registrations_previous_registration__fkey" FOREIGN KEY ("previous_registration_id") REFERENCES "employee_professional_registrations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_professional_registrations" ADD CONSTRAINT "employee_professional_registrations_verified_by_fkey" FOREIGN KEY ("verified_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_document_categories" ADD CONSTRAINT "employee_document_categories_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_document_categories" ADD CONSTRAINT "employee_document_categories_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_document_categories" ADD CONSTRAINT "employee_document_categories_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_document_categories" ADD CONSTRAINT "employee_document_categories_deleted_by_fkey" FOREIGN KEY ("deleted_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_documents" ADD CONSTRAINT "employee_documents_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_documents" ADD CONSTRAINT "employee_documents_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_documents" ADD CONSTRAINT "employee_documents_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "employee_document_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_documents" ADD CONSTRAINT "employee_documents_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_documents" ADD CONSTRAINT "employee_documents_deleted_by_fkey" FOREIGN KEY ("deleted_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_documents" ADD CONSTRAINT "employee_documents_current_version_id_fkey" FOREIGN KEY ("current_version_id") REFERENCES "employee_document_versions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_document_versions" ADD CONSTRAINT "employee_document_versions_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "employee_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_document_versions" ADD CONSTRAINT "employee_document_versions_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_document_versions" ADD CONSTRAINT "employee_document_versions_verified_by_fkey" FOREIGN KEY ("verified_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_expiry_reminder_logs" ADD CONSTRAINT "document_expiry_reminder_logs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_expiry_reminder_logs" ADD CONSTRAINT "document_expiry_reminder_logs_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_id_card_settings" ADD CONSTRAINT "employee_id_card_settings_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_id_card_settings" ADD CONSTRAINT "employee_id_card_settings_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "id_card_number_counters" ADD CONSTRAINT "id_card_number_counters_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_id_cards" ADD CONSTRAINT "employee_id_cards_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_id_cards" ADD CONSTRAINT "employee_id_cards_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_id_cards" ADD CONSTRAINT "employee_id_cards_generated_by_fkey" FOREIGN KEY ("generated_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_id_cards" ADD CONSTRAINT "employee_id_cards_revoked_by_fkey" FOREIGN KEY ("revoked_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_id_cards" ADD CONSTRAINT "employee_id_cards_replaced_by_card_id_fkey" FOREIGN KEY ("replaced_by_card_id") REFERENCES "employee_id_cards"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "id_card_bulk_jobs" ADD CONSTRAINT "id_card_bulk_jobs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "id_card_bulk_jobs" ADD CONSTRAINT "id_card_bulk_jobs_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "onboarding_templates" ADD CONSTRAINT "onboarding_templates_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "onboarding_templates" ADD CONSTRAINT "onboarding_templates_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "onboarding_template_items" ADD CONSTRAINT "onboarding_template_items_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "onboarding_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "onboarding_template_items" ADD CONSTRAINT "onboarding_template_items_required_document_category_id_fkey" FOREIGN KEY ("required_document_category_id") REFERENCES "employee_document_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "onboarding_template_items" ADD CONSTRAINT "onboarding_template_items_policy_version_id_fkey" FOREIGN KEY ("policy_version_id") REFERENCES "hr_policy_versions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_hr_onboardings" ADD CONSTRAINT "employee_hr_onboardings_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_hr_onboardings" ADD CONSTRAINT "employee_hr_onboardings_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_hr_onboardings" ADD CONSTRAINT "employee_hr_onboardings_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "onboarding_templates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_hr_onboardings" ADD CONSTRAINT "employee_hr_onboardings_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_onboarding_tasks" ADD CONSTRAINT "employee_onboarding_tasks_onboarding_id_fkey" FOREIGN KEY ("onboarding_id") REFERENCES "employee_hr_onboardings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_onboarding_tasks" ADD CONSTRAINT "employee_onboarding_tasks_policy_version_id_fkey" FOREIGN KEY ("policy_version_id") REFERENCES "hr_policy_versions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_onboarding_tasks" ADD CONSTRAINT "employee_onboarding_tasks_completed_by_fkey" FOREIGN KEY ("completed_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_onboarding_tasks" ADD CONSTRAINT "employee_onboarding_tasks_reviewed_by_fkey" FOREIGN KEY ("reviewed_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_policy_acknowledgments" ADD CONSTRAINT "employee_policy_acknowledgments_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_policy_acknowledgments" ADD CONSTRAINT "employee_policy_acknowledgments_policy_version_id_fkey" FOREIGN KEY ("policy_version_id") REFERENCES "hr_policy_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "letter_templates" ADD CONSTRAINT "letter_templates_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "letter_templates" ADD CONSTRAINT "letter_templates_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "letter_templates" ADD CONSTRAINT "letter_templates_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "letter_number_counters" ADD CONSTRAINT "letter_number_counters_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_letters" ADD CONSTRAINT "employee_letters_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_letters" ADD CONSTRAINT "employee_letters_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_letters" ADD CONSTRAINT "employee_letters_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "letter_templates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_letters" ADD CONSTRAINT "employee_letters_issued_by_fkey" FOREIGN KEY ("issued_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_letters" ADD CONSTRAINT "employee_letters_revoked_by_fkey" FOREIGN KEY ("revoked_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ==============================================================================
-- Phase 8 Partial Unique Indexes, CHECK Constraints, Safe Backfills & Triggers
-- ==============================================================================

-- 1. Partial Unique Indexes
CREATE UNIQUE INDEX "emp_emergency_contacts_primary_active_idx"
    ON "employee_emergency_contacts"("employee_profile_id")
    WHERE "is_primary" = true AND "deleted_at" IS NULL;

CREATE UNIQUE INDEX "emp_doc_categories_org_code_active_idx"
    ON "employee_document_categories"("organization_id", LOWER(BTRIM("category_code")))
    WHERE "deleted_at" IS NULL;

CREATE UNIQUE INDEX "emp_doc_categories_org_name_active_idx"
    ON "employee_document_categories"("organization_id", LOWER(REGEXP_REPLACE(BTRIM("category_name"), '\s+', ' ', 'g')))
    WHERE "deleted_at" IS NULL;

CREATE UNIQUE INDEX "emp_id_cards_one_active_per_emp_idx"
    ON "employee_id_cards"("employee_profile_id")
    WHERE "status" = 'ACTIVE';

CREATE UNIQUE INDEX "onboarding_templates_one_default_active_idx"
    ON "onboarding_templates"("organization_id")
    WHERE "is_default" = true AND "is_active" = true;

CREATE UNIQUE INDEX "emp_hr_onboardings_one_active_per_emp_idx"
    ON "employee_hr_onboardings"("employee_profile_id")
    WHERE "status" IN ('NOT_STARTED', 'IN_PROGRESS', 'SUBMITTED', 'CHANGES_REQUESTED', 'APPROVED');

-- 2. CHECK Constraints
ALTER TABLE "employee_qualifications"
    ADD CONSTRAINT "emp_qualifications_year_range_chk"
    CHECK ("start_year" IS NULL OR "passing_year" IS NULL OR "passing_year" >= "start_year");

ALTER TABLE "employee_work_experiences"
    ADD CONSTRAINT "emp_work_exp_date_range_chk"
    CHECK ("relieving_date" IS NULL OR "relieving_date" >= "joining_date");

ALTER TABLE "employee_professional_registrations"
    ADD CONSTRAINT "emp_prof_regs_date_range_chk"
    CHECK ("expiry_date" IS NULL OR "expiry_date" >= "issue_date");

ALTER TABLE "employee_document_categories"
    ADD CONSTRAINT "emp_doc_categories_max_size_chk"
    CHECK ("maximum_file_size_mb" BETWEEN 1 AND 50);

ALTER TABLE "employee_document_versions"
    ADD CONSTRAINT "emp_doc_versions_positive_chk"
    CHECK ("file_size" > 0 AND "version_number" >= 1 AND "row_version" >= 1);

ALTER TABLE "employee_id_card_settings"
    ADD CONSTRAINT "emp_id_card_settings_validity_chk"
    CHECK ("validity_months" BETWEEN 1 AND 120);

ALTER TABLE "id_card_number_counters"
    ADD CONSTRAINT "id_card_number_counters_non_neg_chk"
    CHECK ("last_value" >= 0);

ALTER TABLE "letter_number_counters"
    ADD CONSTRAINT "letter_number_counters_non_neg_chk"
    CHECK ("last_value" >= 0);

ALTER TABLE "employee_id_cards"
    ADD CONSTRAINT "emp_id_cards_date_range_chk"
    CHECK ("valid_until" >= "valid_from" AND "version_number" >= 1);

ALTER TABLE "employee_hr_onboardings"
    ADD CONSTRAINT "emp_hr_onboardings_row_version_chk"
    CHECK ("row_version" >= 1);

-- 3. Safe Backward-Compatible Data Backfills (no duplicates, no overwrites)
UPDATE "employee_profiles"
SET "current_address" = "address",
    "permanent_address" = "address",
    "same_as_current_address" = true
WHERE "current_address" IS NULL;

INSERT INTO "employee_emergency_contacts" (
    "id",
    "organization_id",
    "employee_profile_id",
    "full_name",
    "relationship",
    "mobile",
    "is_primary",
    "created_at",
    "updated_at"
)
SELECT
    gen_random_uuid(),
    ep."organization_id",
    ep."id",
    BTRIM(ep."emergency_contact_name"),
    'Emergency Contact',
    BTRIM(ep."emergency_contact_mobile"),
    true,
    NOW(),
    NOW()
FROM "employee_profiles" ep
WHERE ep."emergency_contact_name" IS NOT NULL
  AND BTRIM(ep."emergency_contact_name") <> ''
  AND ep."emergency_contact_mobile" IS NOT NULL
  AND BTRIM(ep."emergency_contact_mobile") <> ''
  AND NOT EXISTS (
      SELECT 1
      FROM "employee_emergency_contacts" ec
      WHERE ec."employee_profile_id" = ep."id"
        AND ec."deleted_at" IS NULL
  );

-- 4. Database-Layer Integrity Triggers
CREATE OR REPLACE FUNCTION enforce_employee_document_integrity()
RETURNS TRIGGER AS $$
DECLARE
    v_emp_org UUID;
    v_cat_org UUID;
    v_ver_doc UUID;
BEGIN
    SELECT "organization_id" INTO v_emp_org FROM "employee_profiles" WHERE "id" = NEW."employee_profile_id";
    SELECT "organization_id" INTO v_cat_org FROM "employee_document_categories" WHERE "id" = NEW."category_id";

    IF v_emp_org IS NULL OR v_cat_org IS NULL OR v_emp_org <> NEW."organization_id" OR v_cat_org <> NEW."organization_id" THEN
        RAISE EXCEPTION 'Cross-organization employee document reference is forbidden'
            USING ERRCODE = '23514';
    END IF;

    IF NEW."current_version_id" IS NOT NULL THEN
        SELECT "document_id" INTO v_ver_doc FROM "employee_document_versions" WHERE "id" = NEW."current_version_id";
        IF v_ver_doc IS NULL OR v_ver_doc <> NEW."id" THEN
            RAISE EXCEPTION 'current_version_id must reference a version belonging to the same document'
                USING ERRCODE = '23514';
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_employee_document_integrity
    BEFORE INSERT OR UPDATE ON "employee_documents"
    FOR EACH ROW EXECUTE FUNCTION enforce_employee_document_integrity();

CREATE OR REPLACE FUNCTION enforce_emp_id_card_org_consistency()
RETURNS TRIGGER AS $$
DECLARE
    v_emp_org UUID;
BEGIN
    SELECT "organization_id" INTO v_emp_org FROM "employee_profiles" WHERE "id" = NEW."employee_profile_id";
    IF v_emp_org IS NULL OR v_emp_org <> NEW."organization_id" THEN
        RAISE EXCEPTION 'Cross-organization employee ID card is forbidden'
            USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_emp_id_card_org_consistency
    BEFORE INSERT OR UPDATE ON "employee_id_cards"
    FOR EACH ROW EXECUTE FUNCTION enforce_emp_id_card_org_consistency();

CREATE OR REPLACE FUNCTION enforce_emp_onboarding_org_consistency()
RETURNS TRIGGER AS $$
DECLARE
    v_emp_org UUID;
    v_tpl_org UUID;
BEGIN
    SELECT "organization_id" INTO v_emp_org FROM "employee_profiles" WHERE "id" = NEW."employee_profile_id";
    SELECT "organization_id" INTO v_tpl_org FROM "onboarding_templates" WHERE "id" = NEW."template_id";
    IF v_emp_org IS NULL OR v_tpl_org IS NULL OR v_emp_org <> NEW."organization_id" OR v_tpl_org <> NEW."organization_id" THEN
        RAISE EXCEPTION 'Cross-organization employee onboarding is forbidden'
            USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_emp_onboarding_org_consistency
    BEFORE INSERT OR UPDATE ON "employee_hr_onboardings"
    FOR EACH ROW EXECUTE FUNCTION enforce_emp_onboarding_org_consistency();