-- CreateEnum
CREATE TYPE "CompanyAssetStatus" AS ENUM ('AVAILABLE', 'ASSIGNED', 'UNDER_MAINTENANCE', 'DAMAGED', 'LOST', 'RETIRED');

-- CreateEnum
CREATE TYPE "AssetCondition" AS ENUM ('NEW', 'GOOD', 'FAIR', 'POOR', 'DAMAGED');

-- CreateEnum
CREATE TYPE "TrainingStatus" AS ENUM ('DRAFT', 'SCHEDULED', 'ONGOING', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AnnouncementStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "AnnouncementPriority" AS ENUM ('LOW', 'NORMAL', 'HIGH', 'URGENT');

-- CreateEnum
CREATE TYPE "AnnouncementAudienceType" AS ENUM ('ORGANIZATION', 'BRANCH', 'DEPARTMENT', 'DESIGNATION', 'EMPLOYEE');

-- CreateEnum
CREATE TYPE "GrievanceStatus" AS ENUM ('SUBMITTED', 'ACKNOWLEDGED', 'UNDER_REVIEW', 'INVESTIGATING', 'WAITING_FOR_RESPONSE', 'RESOLVED', 'CLOSED', 'REOPENED');

-- CreateEnum
CREATE TYPE "DisciplinaryCaseStatus" AS ENUM ('OPEN', 'NOTICE_ISSUED', 'EXPLANATION_RECEIVED', 'HEARING_SCHEDULED', 'DECISION_MADE', 'APPEALED', 'CLOSED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'ASSET_CATEGORY_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'ASSET_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'ASSET_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'ASSET_ASSIGNED';
ALTER TYPE "AuditAction" ADD VALUE 'ASSET_ACKNOWLEDGED';
ALTER TYPE "AuditAction" ADD VALUE 'ASSET_RETURNED';
ALTER TYPE "AuditAction" ADD VALUE 'ASSET_REPLACED';
ALTER TYPE "AuditAction" ADD VALUE 'ASSET_MAINTENANCE_RECORDED';
ALTER TYPE "AuditAction" ADD VALUE 'ASSET_DAMAGE_REPORTED';
ALTER TYPE "AuditAction" ADD VALUE 'ASSET_LOSS_REPORTED';
ALTER TYPE "AuditAction" ADD VALUE 'TRAINING_CATEGORY_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'TRAINING_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'TRAINING_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'TRAINING_ENROLLED';
ALTER TYPE "AuditAction" ADD VALUE 'TRAINING_ATTENDANCE_RECORDED';
ALTER TYPE "AuditAction" ADD VALUE 'TRAINING_RESULT_RECORDED';
ALTER TYPE "AuditAction" ADD VALUE 'TRAINING_CERTIFICATE_ISSUED';
ALTER TYPE "AuditAction" ADD VALUE 'TRAINING_FEEDBACK_SUBMITTED';
ALTER TYPE "AuditAction" ADD VALUE 'ANNOUNCEMENT_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'ANNOUNCEMENT_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'ANNOUNCEMENT_SUBMITTED';
ALTER TYPE "AuditAction" ADD VALUE 'ANNOUNCEMENT_APPROVED';
ALTER TYPE "AuditAction" ADD VALUE 'ANNOUNCEMENT_PUBLISHED';
ALTER TYPE "AuditAction" ADD VALUE 'ANNOUNCEMENT_ARCHIVED';
ALTER TYPE "AuditAction" ADD VALUE 'ANNOUNCEMENT_READ';
ALTER TYPE "AuditAction" ADD VALUE 'ANNOUNCEMENT_ACKNOWLEDGED';
ALTER TYPE "AuditAction" ADD VALUE 'GRIEVANCE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'GRIEVANCE_VIEWED';
ALTER TYPE "AuditAction" ADD VALUE 'GRIEVANCE_ASSIGNED';
ALTER TYPE "AuditAction" ADD VALUE 'GRIEVANCE_RESPONDED';
ALTER TYPE "AuditAction" ADD VALUE 'GRIEVANCE_ESCALATED';
ALTER TYPE "AuditAction" ADD VALUE 'GRIEVANCE_RESOLVED';
ALTER TYPE "AuditAction" ADD VALUE 'GRIEVANCE_CLOSED';
ALTER TYPE "AuditAction" ADD VALUE 'GRIEVANCE_REOPENED';
ALTER TYPE "AuditAction" ADD VALUE 'DISCIPLINARY_CASE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'DISCIPLINARY_NOTICE_ISSUED';
ALTER TYPE "AuditAction" ADD VALUE 'DISCIPLINARY_EXPLANATION_SUBMITTED';
ALTER TYPE "AuditAction" ADD VALUE 'DISCIPLINARY_HEARING_RECORDED';
ALTER TYPE "AuditAction" ADD VALUE 'DISCIPLINARY_DECISION_RECORDED';
ALTER TYPE "AuditAction" ADD VALUE 'DISCIPLINARY_APPEAL_SUBMITTED';
ALTER TYPE "AuditAction" ADD VALUE 'DISCIPLINARY_CASE_CLOSED';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "HrmsCapability" ADD VALUE 'HR_ASSET_MANAGEMENT';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_ASSET_ASSIGNMENT';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_ASSET_RECOVERY';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_TRAINING';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_TRAINING_CERTIFICATES';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_ANNOUNCEMENTS';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_CIRCULAR_APPROVAL';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_GRIEVANCES';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_CONFIDENTIAL_GRIEVANCES';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_DISCIPLINARY_ACTION';

-- CreateTable
CREATE TABLE "asset_code_counters" (
    "organization_id" UUID NOT NULL,
    "last_number" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "asset_code_counters_pkey" PRIMARY KEY ("organization_id")
);

-- CreateTable
CREATE TABLE "asset_categories" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "category_code" TEXT NOT NULL,
    "category_name" TEXT NOT NULL,
    "description" TEXT,
    "is_trackable" BOOLEAN NOT NULL DEFAULT true,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "asset_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "company_assets" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "asset_code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "brand" TEXT,
    "model" TEXT,
    "serial_number" TEXT,
    "purchase_date" DATE,
    "purchase_value" DECIMAL(14,2),
    "warranty_expiry" DATE,
    "condition" "AssetCondition" NOT NULL DEFAULT 'GOOD',
    "status" "CompanyAssetStatus" NOT NULL DEFAULT 'AVAILABLE',
    "current_location" TEXT,
    "photo_key" TEXT,
    "invoice_key" TEXT,
    "remarks" TEXT,
    "current_assignee_id" UUID,
    "warehouse_ref_code" TEXT,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "company_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asset_assignments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "assigned_date" DATE NOT NULL,
    "returned_at" TIMESTAMPTZ(3),
    "condition_at_assign" "AssetCondition" NOT NULL,
    "remarks" TEXT,
    "assigned_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "asset_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asset_acknowledgments" (
    "id" UUID NOT NULL,
    "assignment_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "acknowledged_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "remarks" TEXT,

    CONSTRAINT "asset_acknowledgments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asset_returns" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "assignment_id" UUID NOT NULL,
    "return_date" DATE NOT NULL,
    "condition_at_return" "AssetCondition" NOT NULL,
    "remarks" TEXT,
    "received_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "asset_returns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asset_condition_history" (
    "id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "from_condition" "AssetCondition",
    "to_condition" "AssetCondition" NOT NULL,
    "event_type" TEXT NOT NULL,
    "notes" TEXT,
    "recorded_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "asset_condition_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asset_maintenances" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "maintenance_type" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "vendor_name" TEXT,
    "cost_amount" DECIMAL(14,2),
    "start_date" DATE NOT NULL,
    "completed_date" DATE,
    "status" TEXT NOT NULL DEFAULT 'IN_PROGRESS',
    "recorded_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "asset_maintenances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asset_damage_reports" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "report_type" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "estimated_cost" DECIMAL(14,2),
    "recovery_proposed" BOOLEAN NOT NULL DEFAULT false,
    "recovery_approved" BOOLEAN NOT NULL DEFAULT false,
    "reported_by" UUID NOT NULL,
    "reported_by_employee" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "asset_damage_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "training_categories" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "category_code" TEXT NOT NULL,
    "category_name" TEXT NOT NULL,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "training_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "training_programs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "training_code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "category_id" UUID NOT NULL,
    "trainer_name" TEXT NOT NULL,
    "is_external_trainer" BOOLEAN NOT NULL DEFAULT false,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "location" TEXT,
    "meeting_link" TEXT,
    "applicable_branch_ids" JSONB NOT NULL DEFAULT '[]',
    "applicable_department_ids" JSONB NOT NULL DEFAULT '[]',
    "max_seats" INTEGER NOT NULL,
    "is_mandatory" BOOLEAN NOT NULL DEFAULT false,
    "passing_score" DECIMAL(6,2),
    "certificate_validity_days" INTEGER,
    "status" "TrainingStatus" NOT NULL DEFAULT 'SCHEDULED',
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "training_programs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "training_sessions" (
    "id" UUID NOT NULL,
    "training_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "start_at" TIMESTAMPTZ(3) NOT NULL,
    "end_at" TIMESTAMPTZ(3) NOT NULL,
    "location" TEXT,

    CONSTRAINT "training_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "training_enrollments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "training_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ENROLLED',
    "enrolled_by" UUID NOT NULL,
    "enrolled_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "training_enrollments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "training_attendances" (
    "id" UUID NOT NULL,
    "training_id" UUID NOT NULL,
    "session_id" UUID,
    "employee_profile_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PRESENT',
    "attendance_date" DATE NOT NULL,
    "recorded_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "training_attendances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "training_assessments" (
    "id" UUID NOT NULL,
    "training_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "max_score" DECIMAL(6,2) NOT NULL DEFAULT 100,
    "pass_score" DECIMAL(6,2) NOT NULL DEFAULT 60,

    CONSTRAINT "training_assessments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "training_results" (
    "id" UUID NOT NULL,
    "enrollment_id" UUID NOT NULL,
    "training_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "score" DECIMAL(6,2),
    "passed" BOOLEAN NOT NULL,
    "remarks" TEXT,
    "recorded_by" UUID NOT NULL,
    "recorded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "training_results_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "training_certificates" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "training_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "certificate_number" TEXT NOT NULL,
    "issued_date" DATE NOT NULL,
    "expiry_date" DATE,
    "storage_key" TEXT NOT NULL,
    "issued_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "training_certificates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "training_feedbacks" (
    "id" UUID NOT NULL,
    "training_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "rating" INTEGER NOT NULL,
    "comments" TEXT,
    "submitted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "training_feedbacks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "announcements" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "reference_number" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "announcement_type" TEXT NOT NULL DEFAULT 'ANNOUNCEMENT',
    "priority" "AnnouncementPriority" NOT NULL DEFAULT 'NORMAL',
    "is_pinned" BOOLEAN NOT NULL DEFAULT false,
    "requires_acknowledgment" BOOLEAN NOT NULL DEFAULT false,
    "notify_email" BOOLEAN NOT NULL DEFAULT false,
    "notify_in_app" BOOLEAN NOT NULL DEFAULT true,
    "publish_at" TIMESTAMPTZ(3),
    "expires_at" TIMESTAMPTZ(3),
    "status" "AnnouncementStatus" NOT NULL DEFAULT 'DRAFT',
    "current_version" INTEGER NOT NULL DEFAULT 1,
    "circular_storage_key" TEXT,
    "approved_by" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "published_by" UUID,
    "published_at" TIMESTAMPTZ(3),
    "archived_at" TIMESTAMPTZ(3),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "announcements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "announcement_versions" (
    "id" UUID NOT NULL,
    "announcement_id" UUID NOT NULL,
    "version_number" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "edited_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "announcement_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "announcement_audiences" (
    "id" UUID NOT NULL,
    "announcement_id" UUID NOT NULL,
    "audience_type" "AnnouncementAudienceType" NOT NULL,
    "target_id" UUID,

    CONSTRAINT "announcement_audiences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "announcement_attachments" (
    "id" UUID NOT NULL,
    "announcement_id" UUID NOT NULL,
    "original_file_name" TEXT NOT NULL,
    "storage_key" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "file_size" INTEGER NOT NULL,
    "uploaded_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "announcement_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "announcement_acknowledgments" (
    "id" UUID NOT NULL,
    "announcement_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "read_at" TIMESTAMPTZ(3),
    "acknowledged_at" TIMESTAMPTZ(3),

    CONSTRAINT "announcement_acknowledgments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "announcement_delivery_logs" (
    "id" UUID NOT NULL,
    "announcement_id" UUID NOT NULL,
    "recipient_id" UUID NOT NULL,
    "channel" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "announcement_delivery_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "grievance_code_counters" (
    "organization_id" UUID NOT NULL,
    "last_number" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "grievance_code_counters_pkey" PRIMARY KEY ("organization_id")
);

-- CreateTable
CREATE TABLE "grievance_categories" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "category_code" TEXT NOT NULL,
    "category_name" TEXT NOT NULL,
    "default_sla_days" INTEGER NOT NULL DEFAULT 14,
    "is_confidential" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "grievance_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_grievances" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "complaint_number" TEXT NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "category_id" UUID,
    "subject" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "priority" TEXT NOT NULL DEFAULT 'NORMAL',
    "is_confidential" BOOLEAN NOT NULL DEFAULT false,
    "accused_user_id" UUID,
    "incident_date" DATE,
    "assigned_officer_id" UUID,
    "resolution_deadline" DATE,
    "escalation_level" INTEGER NOT NULL DEFAULT 0,
    "status" "GrievanceStatus" NOT NULL DEFAULT 'SUBMITTED',
    "closed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "employee_grievances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "grievance_assignments" (
    "id" UUID NOT NULL,
    "grievance_id" UUID NOT NULL,
    "officer_id" UUID NOT NULL,
    "assigned_by" UUID NOT NULL,
    "notes" TEXT,
    "assigned_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "grievance_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "grievance_attachments" (
    "id" UUID NOT NULL,
    "grievance_id" UUID NOT NULL,
    "original_file_name" TEXT NOT NULL,
    "storage_key" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "file_size" INTEGER NOT NULL,
    "uploaded_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "grievance_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "grievance_messages" (
    "id" UUID NOT NULL,
    "grievance_id" UUID NOT NULL,
    "sender_id" UUID NOT NULL,
    "is_internal" BOOLEAN NOT NULL DEFAULT false,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "grievance_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "grievance_history" (
    "id" UUID NOT NULL,
    "grievance_id" UUID NOT NULL,
    "from_status" "GrievanceStatus",
    "to_status" "GrievanceStatus" NOT NULL,
    "action" TEXT NOT NULL,
    "remarks" TEXT,
    "actor_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "grievance_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "grievance_resolutions" (
    "id" UUID NOT NULL,
    "grievance_id" UUID NOT NULL,
    "summary" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "resolved_by" UUID NOT NULL,
    "resolved_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "grievance_resolutions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "disciplinary_cases" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "case_number" TEXT NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "subject" TEXT NOT NULL,
    "incident_date" DATE NOT NULL,
    "description" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'MINOR',
    "status" "DisciplinaryCaseStatus" NOT NULL DEFAULT 'OPEN',
    "closed_at" TIMESTAMPTZ(3),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "disciplinary_cases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "disciplinary_notices" (
    "id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "notice_number" TEXT NOT NULL,
    "notice_type" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "response_due_date" DATE,
    "storage_key" TEXT,
    "issued_by" UUID NOT NULL,
    "issued_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "disciplinary_notices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_explanations" (
    "id" UUID NOT NULL,
    "notice_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "response_text" TEXT NOT NULL,
    "submitted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_explanations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "disciplinary_hearings" (
    "id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "scheduled_at" TIMESTAMPTZ(3) NOT NULL,
    "location" TEXT,
    "panel_notes" TEXT,
    "minutes" TEXT,
    "recorded_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "disciplinary_hearings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "disciplinary_decisions" (
    "id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "decision_type" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "decided_by" UUID NOT NULL,
    "decided_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "disciplinary_decisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "disciplinary_appeals" (
    "id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "appeal_reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SUBMITTED',
    "submitted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "disciplinary_appeals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "asset_categories_org_code_key" ON "asset_categories"("organization_id", "category_code");

-- CreateIndex
CREATE INDEX "company_assets_org_br_status_idx" ON "company_assets"("organization_id", "branch_id", "status");

-- CreateIndex
CREATE INDEX "company_assets_assignee_idx" ON "company_assets"("current_assignee_id");

-- CreateIndex
CREATE UNIQUE INDEX "company_assets_org_code_key" ON "company_assets"("organization_id", "asset_code");

-- CreateIndex
CREATE INDEX "asset_assignments_org_emp_active_idx" ON "asset_assignments"("organization_id", "employee_profile_id", "returned_at");

-- CreateIndex
CREATE INDEX "asset_assignments_asset_active_idx" ON "asset_assignments"("asset_id", "returned_at");

-- CreateIndex
CREATE UNIQUE INDEX "asset_acknowledgments_assignment_id_key" ON "asset_acknowledgments"("assignment_id");

-- CreateIndex
CREATE UNIQUE INDEX "asset_returns_assignment_id_key" ON "asset_returns"("assignment_id");

-- CreateIndex
CREATE INDEX "asset_cond_hist_asset_idx" ON "asset_condition_history"("asset_id");

-- CreateIndex
CREATE INDEX "asset_maint_asset_idx" ON "asset_maintenances"("asset_id");

-- CreateIndex
CREATE INDEX "asset_damage_asset_idx" ON "asset_damage_reports"("asset_id");

-- CreateIndex
CREATE UNIQUE INDEX "training_cats_org_code_key" ON "training_categories"("organization_id", "category_code");

-- CreateIndex
CREATE INDEX "training_programs_org_status_idx" ON "training_programs"("organization_id", "status", "start_date");

-- CreateIndex
CREATE UNIQUE INDEX "training_programs_org_code_key" ON "training_programs"("organization_id", "training_code");

-- CreateIndex
CREATE INDEX "training_enroll_emp_idx" ON "training_enrollments"("employee_profile_id");

-- CreateIndex
CREATE UNIQUE INDEX "training_enroll_prog_emp_key" ON "training_enrollments"("training_id", "employee_profile_id");

-- CreateIndex
CREATE UNIQUE INDEX "training_att_unique_idx" ON "training_attendances"("training_id", "employee_profile_id", "attendance_date");

-- CreateIndex
CREATE UNIQUE INDEX "training_results_enrollment_id_key" ON "training_results"("enrollment_id");

-- CreateIndex
CREATE UNIQUE INDEX "training_cert_prog_emp_key" ON "training_certificates"("training_id", "employee_profile_id");

-- CreateIndex
CREATE UNIQUE INDEX "training_cert_org_num_key" ON "training_certificates"("organization_id", "certificate_number");

-- CreateIndex
CREATE UNIQUE INDEX "training_fb_prog_emp_key" ON "training_feedbacks"("training_id", "employee_profile_id");

-- CreateIndex
CREATE INDEX "announcements_org_status_pub_idx" ON "announcements"("organization_id", "status", "publish_at");

-- CreateIndex
CREATE UNIQUE INDEX "announcements_org_ref_key" ON "announcements"("organization_id", "reference_number");

-- CreateIndex
CREATE UNIQUE INDEX "ann_versions_ann_num_key" ON "announcement_versions"("announcement_id", "version_number");

-- CreateIndex
CREATE INDEX "ann_audience_lookup_idx" ON "announcement_audiences"("announcement_id", "audience_type", "target_id");

-- CreateIndex
CREATE UNIQUE INDEX "announcement_attachments_storage_key_key" ON "announcement_attachments"("storage_key");

-- CreateIndex
CREATE UNIQUE INDEX "ann_ack_ann_emp_key" ON "announcement_acknowledgments"("announcement_id", "employee_profile_id");

-- CreateIndex
CREATE UNIQUE INDEX "grievance_cats_org_code_key" ON "grievance_categories"("organization_id", "category_code");

-- CreateIndex
CREATE INDEX "emp_grievances_org_status_conf_idx" ON "employee_grievances"("organization_id", "status", "is_confidential");

-- CreateIndex
CREATE INDEX "emp_grievances_emp_idx" ON "employee_grievances"("employee_profile_id");

-- CreateIndex
CREATE UNIQUE INDEX "emp_grievances_org_num_key" ON "employee_grievances"("organization_id", "complaint_number");

-- CreateIndex
CREATE UNIQUE INDEX "grievance_attachments_storage_key_key" ON "grievance_attachments"("storage_key");

-- CreateIndex
CREATE INDEX "grievance_msgs_grv_internal_idx" ON "grievance_messages"("grievance_id", "is_internal");

-- CreateIndex
CREATE UNIQUE INDEX "grievance_resolutions_grievance_id_key" ON "grievance_resolutions"("grievance_id");

-- CreateIndex
CREATE INDEX "disc_cases_org_emp_idx" ON "disciplinary_cases"("organization_id", "employee_profile_id");

-- CreateIndex
CREATE UNIQUE INDEX "disc_cases_org_num_key" ON "disciplinary_cases"("organization_id", "case_number");

-- AddForeignKey
ALTER TABLE "asset_code_counters" ADD CONSTRAINT "asset_code_counters_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_categories" ADD CONSTRAINT "asset_categories_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_assets" ADD CONSTRAINT "company_assets_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_assets" ADD CONSTRAINT "company_assets_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "asset_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_assignments" ADD CONSTRAINT "asset_assignments_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "company_assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_acknowledgments" ADD CONSTRAINT "asset_acknowledgments_assignment_id_fkey" FOREIGN KEY ("assignment_id") REFERENCES "asset_assignments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_returns" ADD CONSTRAINT "asset_returns_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "company_assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_returns" ADD CONSTRAINT "asset_returns_assignment_id_fkey" FOREIGN KEY ("assignment_id") REFERENCES "asset_assignments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_condition_history" ADD CONSTRAINT "asset_condition_history_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "company_assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_maintenances" ADD CONSTRAINT "asset_maintenances_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "company_assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_damage_reports" ADD CONSTRAINT "asset_damage_reports_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "company_assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_categories" ADD CONSTRAINT "training_categories_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_programs" ADD CONSTRAINT "training_programs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_programs" ADD CONSTRAINT "training_programs_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "training_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_sessions" ADD CONSTRAINT "training_sessions_training_id_fkey" FOREIGN KEY ("training_id") REFERENCES "training_programs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_enrollments" ADD CONSTRAINT "training_enrollments_training_id_fkey" FOREIGN KEY ("training_id") REFERENCES "training_programs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_attendances" ADD CONSTRAINT "training_attendances_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "training_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_assessments" ADD CONSTRAINT "training_assessments_training_id_fkey" FOREIGN KEY ("training_id") REFERENCES "training_programs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_results" ADD CONSTRAINT "training_results_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "training_enrollments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_certificates" ADD CONSTRAINT "training_certificates_training_id_fkey" FOREIGN KEY ("training_id") REFERENCES "training_programs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_feedbacks" ADD CONSTRAINT "training_feedbacks_training_id_fkey" FOREIGN KEY ("training_id") REFERENCES "training_programs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "announcement_versions" ADD CONSTRAINT "announcement_versions_announcement_id_fkey" FOREIGN KEY ("announcement_id") REFERENCES "announcements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "announcement_audiences" ADD CONSTRAINT "announcement_audiences_announcement_id_fkey" FOREIGN KEY ("announcement_id") REFERENCES "announcements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "announcement_attachments" ADD CONSTRAINT "announcement_attachments_announcement_id_fkey" FOREIGN KEY ("announcement_id") REFERENCES "announcements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "announcement_acknowledgments" ADD CONSTRAINT "announcement_acknowledgments_announcement_id_fkey" FOREIGN KEY ("announcement_id") REFERENCES "announcements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "announcement_delivery_logs" ADD CONSTRAINT "announcement_delivery_logs_announcement_id_fkey" FOREIGN KEY ("announcement_id") REFERENCES "announcements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grievance_code_counters" ADD CONSTRAINT "grievance_code_counters_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grievance_categories" ADD CONSTRAINT "grievance_categories_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_grievances" ADD CONSTRAINT "employee_grievances_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_grievances" ADD CONSTRAINT "employee_grievances_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "grievance_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grievance_assignments" ADD CONSTRAINT "grievance_assignments_grievance_id_fkey" FOREIGN KEY ("grievance_id") REFERENCES "employee_grievances"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grievance_attachments" ADD CONSTRAINT "grievance_attachments_grievance_id_fkey" FOREIGN KEY ("grievance_id") REFERENCES "employee_grievances"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grievance_messages" ADD CONSTRAINT "grievance_messages_grievance_id_fkey" FOREIGN KEY ("grievance_id") REFERENCES "employee_grievances"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grievance_history" ADD CONSTRAINT "grievance_history_grievance_id_fkey" FOREIGN KEY ("grievance_id") REFERENCES "employee_grievances"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grievance_resolutions" ADD CONSTRAINT "grievance_resolutions_grievance_id_fkey" FOREIGN KEY ("grievance_id") REFERENCES "employee_grievances"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disciplinary_cases" ADD CONSTRAINT "disciplinary_cases_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disciplinary_notices" ADD CONSTRAINT "disciplinary_notices_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "disciplinary_cases"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_explanations" ADD CONSTRAINT "employee_explanations_notice_id_fkey" FOREIGN KEY ("notice_id") REFERENCES "disciplinary_notices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disciplinary_hearings" ADD CONSTRAINT "disciplinary_hearings_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "disciplinary_cases"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disciplinary_decisions" ADD CONSTRAINT "disciplinary_decisions_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "disciplinary_cases"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disciplinary_appeals" ADD CONSTRAINT "disciplinary_appeals_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "disciplinary_cases"("id") ON DELETE CASCADE ON UPDATE CASCADE;

