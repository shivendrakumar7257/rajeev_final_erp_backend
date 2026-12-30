-- CreateEnum
CREATE TYPE "LabCapability" AS ENUM ('LAB_CONFIGURATION_MANAGE', 'LAB_EMPLOYEE_ASSIGN', 'LAB_CATEGORY_MANAGE', 'LAB_TEST_MASTER_MANAGE', 'LAB_PRICING_MANAGE', 'LAB_PACKAGE_MANAGE', 'LAB_ORDER_CREATE', 'LAB_ORDER_READ', 'LAB_ORDER_UPDATE', 'LAB_ORDER_CANCEL', 'LAB_STATUS_UPDATE', 'LAB_REPORT_UPLOAD', 'LAB_REPORT_READ', 'LAB_REPORT_REVIEW', 'LAB_REPORT_APPROVE', 'LAB_REPORT_RELEASE', 'LAB_REPORT_CORRECT', 'LAB_EXTERNAL_PARTNER_MANAGE', 'LAB_BILLING_VIEW', 'LAB_PAYMENT_COLLECT', 'LAB_DASHBOARD_READ', 'LAB_REPORT_EXPORT', 'LAB_AUDIT_READ');

-- CreateEnum
CREATE TYPE "LabOperationalRole" AS ENUM ('LAB_ADMIN', 'LAB_TECHNICIAN', 'AUTHORIZED_REVIEWER', 'PATHOLOGIST', 'LAB_COORDINATOR');

-- CreateEnum
CREATE TYPE "LabMasterStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "LabServiceType" AS ENUM ('INTERNAL', 'EXTERNAL', 'BOTH');

-- CreateEnum
CREATE TYPE "LabBookingSource" AS ENUM ('DOCTOR_REFERRAL', 'WALK_IN', 'EXISTING_PATIENT', 'WEBSITE', 'INTERNAL_REFERRAL', 'EXTERNAL_REFERRAL');

-- CreateEnum
CREATE TYPE "LabPriority" AS ENUM ('ROUTINE', 'URGENT', 'STAT');

-- CreateEnum
CREATE TYPE "LabOrderStatus" AS ENUM ('DRAFT', 'REGISTERED', 'PENDING_PAYMENT', 'CONFIRMED', 'IN_PROGRESS', 'REPORT_RECEIVED', 'UNDER_REVIEW', 'APPROVED', 'RELEASED', 'CANCELLED', 'ON_HOLD');

-- CreateEnum
CREATE TYPE "LabReportStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'REJECTED', 'APPROVED', 'RELEASED', 'SUPERSEDED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "PatientPortalAccountStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'LOCKED', 'PENDING_VERIFICATION');

-- CreateEnum
CREATE TYPE "PatientPortalLinkStatus" AS ENUM ('PENDING', 'VERIFIED', 'REJECTED', 'REVOKED');

-- CreateEnum
CREATE TYPE "PatientPortalNotificationType" AS ENUM ('APPOINTMENT_CONFIRMED', 'APPOINTMENT_REMINDER', 'APPOINTMENT_CANCELLED', 'PAYMENT_RECEIVED', 'INVOICE_AVAILABLE', 'REFUND_UPDATED', 'PRESCRIPTION_AVAILABLE', 'LAB_REPORT_AVAILABLE', 'LAB_REPORT_CORRECTED', 'LAB_REPORT_WITHDRAWN', 'FOLLOW_UP_REMINDER', 'PROFILE_UPDATED', 'FAMILY_ACCESS_UPDATED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'LAB_CONFIGURATION_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'LAB_STAFF_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'LAB_STAFF_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'LAB_STAFF_SUSPENDED';
ALTER TYPE "AuditAction" ADD VALUE 'LAB_PERMISSION_GRANTED';
ALTER TYPE "AuditAction" ADD VALUE 'LAB_CATEGORY_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'LAB_CATEGORY_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'LAB_CATEGORY_ARCHIVED';
ALTER TYPE "AuditAction" ADD VALUE 'LAB_TEST_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'LAB_TEST_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'LAB_TEST_ARCHIVED';
ALTER TYPE "AuditAction" ADD VALUE 'LAB_TEST_RESTORED';
ALTER TYPE "AuditAction" ADD VALUE 'LAB_TEST_IMPORTED';
ALTER TYPE "AuditAction" ADD VALUE 'LAB_PRICE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'LAB_PACKAGE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'LAB_PACKAGE_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'LAB_PACKAGE_ARCHIVED';
ALTER TYPE "AuditAction" ADD VALUE 'LAB_EXTERNAL_PARTNER_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'LAB_EXTERNAL_PARTNER_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'LAB_ORDER_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'LAB_ORDER_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'LAB_ORDER_STATUS_CHANGED';
ALTER TYPE "AuditAction" ADD VALUE 'LAB_ORDER_CANCELLED';
ALTER TYPE "AuditAction" ADD VALUE 'LAB_ORDER_BILLED';
ALTER TYPE "AuditAction" ADD VALUE 'LAB_REPORT_UPLOADED';
ALTER TYPE "AuditAction" ADD VALUE 'LAB_REPORT_SUBMITTED';
ALTER TYPE "AuditAction" ADD VALUE 'LAB_REPORT_REVIEWED';
ALTER TYPE "AuditAction" ADD VALUE 'LAB_REPORT_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE 'LAB_REPORT_APPROVED';
ALTER TYPE "AuditAction" ADD VALUE 'LAB_REPORT_RELEASED';
ALTER TYPE "AuditAction" ADD VALUE 'LAB_REPORT_CORRECTED';
ALTER TYPE "AuditAction" ADD VALUE 'LAB_REPORT_WITHDRAWN';
ALTER TYPE "AuditAction" ADD VALUE 'LAB_REPORT_DOWNLOADED';
ALTER TYPE "AuditAction" ADD VALUE 'PORTAL_OTP_REQUESTED';
ALTER TYPE "AuditAction" ADD VALUE 'PORTAL_LOGIN_SUCCESS';
ALTER TYPE "AuditAction" ADD VALUE 'PORTAL_LOGIN_FAILED';
ALTER TYPE "AuditAction" ADD VALUE 'PORTAL_LOGOUT';
ALTER TYPE "AuditAction" ADD VALUE 'PORTAL_LOGOUT_ALL';
ALTER TYPE "AuditAction" ADD VALUE 'PORTAL_TOKEN_REFRESHED';
ALTER TYPE "AuditAction" ADD VALUE 'PORTAL_PROFILE_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'PORTAL_PROFILE_CHANGE_REQUESTED';
ALTER TYPE "AuditAction" ADD VALUE 'PORTAL_FAMILY_LINK_REQUESTED';
ALTER TYPE "AuditAction" ADD VALUE 'PORTAL_FAMILY_CONTEXT_SWITCHED';
ALTER TYPE "AuditAction" ADD VALUE 'PORTAL_APPOINTMENT_BOOKED';
ALTER TYPE "AuditAction" ADD VALUE 'PORTAL_APPOINTMENT_RESCHEDULED';
ALTER TYPE "AuditAction" ADD VALUE 'PORTAL_APPOINTMENT_CANCELLED';
ALTER TYPE "AuditAction" ADD VALUE 'PORTAL_PAYMENT_ORDER_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'PORTAL_PAYMENT_VERIFIED';
ALTER TYPE "AuditAction" ADD VALUE 'PORTAL_DOCUMENT_DOWNLOADED';
ALTER TYPE "AuditAction" ADD VALUE 'PORTAL_LAB_REPORT_DOWNLOADED';
ALTER TYPE "AuditAction" ADD VALUE 'PORTAL_PRESCRIPTION_DOWNLOADED';
ALTER TYPE "AuditAction" ADD VALUE 'PORTAL_INVOICE_DOWNLOADED';
ALTER TYPE "AuditAction" ADD VALUE 'PORTAL_CONSENT_UPDATED';

-- CreateTable
CREATE TABLE "lab_code_counters" (
    "organization_id" UUID NOT NULL,
    "last_value" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "lab_code_counters_pkey" PRIMARY KEY ("organization_id")
);

-- CreateTable
CREATE TABLE "lab_order_number_counters" (
    "organization_id" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "last_value" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "lab_order_number_counters_pkey" PRIMARY KEY ("organization_id")
);

-- CreateTable
CREATE TABLE "lab_report_number_counters" (
    "organization_id" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "last_value" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "lab_report_number_counters_pkey" PRIMARY KEY ("organization_id")
);

-- CreateTable
CREATE TABLE "lab_configurations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "erp_module_id" UUID NOT NULL,
    "order_prefix" TEXT NOT NULL DEFAULT 'LAB',
    "report_prefix" TEXT NOT NULL DEFAULT 'LREP',
    "staff_code_prefix" TEXT NOT NULL DEFAULT 'LAB-EMP',
    "allow_walk_in_orders" BOOLEAN NOT NULL DEFAULT true,
    "require_approval_before_release" BOOLEAN NOT NULL DEFAULT true,
    "allow_external_referrals" BOOLEAN NOT NULL DEFAULT true,
    "max_report_size_mb" INTEGER NOT NULL DEFAULT 15,
    "default_timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "configured_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "lab_configurations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lab_staff_profiles" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "lab_staff_code" TEXT NOT NULL,
    "operational_role" "LabOperationalRole" NOT NULL,
    "qualification" TEXT,
    "registration_reference" TEXT,
    "can_sign_reports" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "effective_from" DATE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effective_to" DATE,
    "remarks" TEXT,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "lab_staff_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lab_staff_branch_assignments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "lab_staff_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "assigned_by" UUID NOT NULL,
    "assigned_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ(3),

    CONSTRAINT "lab_staff_branch_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lab_permission_grants" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "branch_id" UUID,
    "capability" "LabCapability" NOT NULL,
    "can_read" BOOLEAN NOT NULL DEFAULT true,
    "can_write" BOOLEAN NOT NULL DEFAULT false,
    "is_deny" BOOLEAN NOT NULL DEFAULT false,
    "reason" TEXT,
    "granted_by" UUID NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "lab_permission_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lab_categories" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "category_code" TEXT NOT NULL,
    "category_name" TEXT NOT NULL,
    "description" TEXT,
    "display_order" INTEGER NOT NULL DEFAULT 0,
    "status" "LabMasterStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "lab_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lab_tests" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "test_code" TEXT NOT NULL,
    "test_name" TEXT NOT NULL,
    "display_name" TEXT NOT NULL,
    "description" TEXT,
    "service_type" "LabServiceType" NOT NULL DEFAULT 'INTERNAL',
    "expected_reporting_hours" INTEGER NOT NULL DEFAULT 24,
    "patient_facing_info" TEXT,
    "booking_enabled" BOOLEAN NOT NULL DEFAULT true,
    "website_visible" BOOLEAN NOT NULL DEFAULT false,
    "status" "LabMasterStatus" NOT NULL DEFAULT 'ACTIVE',
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "lab_tests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lab_test_branch_availability" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "test_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "is_available" BOOLEAN NOT NULL DEFAULT true,
    "override_reporting_hours" INTEGER,
    "updated_by" UUID,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "lab_test_branch_availability_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lab_test_prices" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "test_id" UUID NOT NULL,
    "branch_id" UUID,
    "price" DECIMAL(14,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "remarks" TEXT,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lab_test_prices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lab_packages" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "package_code" TEXT NOT NULL,
    "package_name" TEXT NOT NULL,
    "description" TEXT,
    "regular_price" DECIMAL(14,2) NOT NULL,
    "package_price" DECIMAL(14,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "booking_enabled" BOOLEAN NOT NULL DEFAULT true,
    "website_visible" BOOLEAN NOT NULL DEFAULT false,
    "status" "LabMasterStatus" NOT NULL DEFAULT 'ACTIVE',
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "lab_packages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lab_package_items" (
    "id" UUID NOT NULL,
    "package_id" UUID NOT NULL,
    "test_id" UUID NOT NULL,

    CONSTRAINT "lab_package_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lab_package_branch_availability" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "package_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "is_available" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "lab_package_branch_availability_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lab_external_partners" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "partner_code" TEXT NOT NULL,
    "laboratory_name" TEXT NOT NULL,
    "contact_person" TEXT,
    "email" TEXT,
    "contact_number" TEXT,
    "address" TEXT,
    "agreement_reference" TEXT,
    "data_sharing_allowed" BOOLEAN NOT NULL DEFAULT false,
    "status" "LabMasterStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "lab_external_partners_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lab_external_partner_branches" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "partner_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "lab_external_partner_branches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lab_external_partner_services" (
    "id" UUID NOT NULL,
    "partner_id" UUID NOT NULL,
    "test_id" UUID NOT NULL,
    "partner_cost" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "lab_external_partner_services_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lab_orders" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "order_number" TEXT NOT NULL,
    "patient_id" UUID NOT NULL,
    "doctor_id" UUID,
    "investigation_request_id" UUID,
    "appointment_id" UUID,
    "invoice_id" UUID,
    "external_partner_id" UUID,
    "external_order_ref" TEXT,
    "booking_source" "LabBookingSource" NOT NULL DEFAULT 'WALK_IN',
    "priority" "LabPriority" NOT NULL DEFAULT 'ROUTINE',
    "expected_report_date" TIMESTAMPTZ(3),
    "operational_remarks" TEXT,
    "cancellation_reason" TEXT,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "subtotal" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "discount_total" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "tax_total" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "grand_total" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "status" "LabOrderStatus" NOT NULL DEFAULT 'REGISTERED',
    "idempotency_key" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "lab_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lab_order_items" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "test_id" UUID,
    "package_id" UUID,
    "investigation_item_id" UUID,
    "item_type" TEXT NOT NULL DEFAULT 'TEST',
    "item_code_snapshot" TEXT NOT NULL,
    "item_name_snapshot" TEXT NOT NULL,
    "unit_price_snapshot" DECIMAL(14,2) NOT NULL,
    "discount_snapshot" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "tax_snapshot" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "line_total_snapshot" DECIMAL(14,2) NOT NULL,
    "is_external" BOOLEAN NOT NULL DEFAULT false,
    "external_partner_id" UUID,
    "external_order_ref" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ORDERED',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lab_order_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lab_order_status_history" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "from_status" "LabOrderStatus",
    "to_status" "LabOrderStatus" NOT NULL,
    "reason" TEXT,
    "changed_by" UUID NOT NULL,
    "changed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lab_order_status_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lab_report_documents" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "report_number" TEXT NOT NULL,
    "version_number" INTEGER NOT NULL DEFAULT 1,
    "is_current" BOOLEAN NOT NULL DEFAULT true,
    "reporting_organization" TEXT,
    "storage_key" TEXT NOT NULL,
    "original_file_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "file_size" INTEGER NOT NULL,
    "checksum_sha256" TEXT NOT NULL,
    "report_date" DATE NOT NULL,
    "remarks" TEXT,
    "uploaded_by" UUID NOT NULL,
    "reviewed_by" UUID,
    "reviewed_at" TIMESTAMPTZ(3),
    "review_note" TEXT,
    "approved_by" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "released_by" UUID,
    "released_at" TIMESTAMPTZ(3),
    "rejection_reason" TEXT,
    "correction_reason" TEXT,
    "withdrawal_reason" TEXT,
    "previous_version_id" UUID,
    "superseded_by_id" UUID,
    "status" "LabReportStatus" NOT NULL DEFAULT 'DRAFT',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "lab_report_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lab_report_access_logs" (
    "id" UUID NOT NULL,
    "report_id" UUID NOT NULL,
    "actor_type" TEXT NOT NULL,
    "actor_id" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "ip_address" TEXT,
    "user_agent" TEXT,
    "accessed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lab_report_access_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_portal_accounts" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "primary_patient_id" UUID,
    "normalized_mobile" TEXT NOT NULL,
    "normalized_email" TEXT,
    "mobile_verified_at" TIMESTAMPTZ(3),
    "email_verified_at" TIMESTAMPTZ(3),
    "preferred_language" TEXT NOT NULL DEFAULT 'en',
    "communication_preferences" JSONB NOT NULL DEFAULT '{}',
    "status" "PatientPortalAccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "failed_attempts" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(3),
    "last_login_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "patient_portal_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_portal_sessions" (
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "active_patient_id" UUID,
    "device_name" TEXT,
    "ip_address" TEXT,
    "user_agent" TEXT,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "revoked_reason" TEXT,
    "last_used_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "patient_portal_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_portal_refresh_tokens" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "consumed_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "replaced_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "patient_portal_refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_portal_patient_links" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "link_type" TEXT NOT NULL DEFAULT 'SELF',
    "relationship" TEXT,
    "representative_grant_id" UUID,
    "scopes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" "PatientPortalLinkStatus" NOT NULL DEFAULT 'PENDING',
    "requested_reason" TEXT,
    "verified_at" TIMESTAMPTZ(3),
    "verified_by" UUID,
    "valid_from" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "revocation_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "patient_portal_patient_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_portal_notifications" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "patient_id" UUID,
    "type" "PatientPortalNotificationType" NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "entity_type" TEXT,
    "entity_id" TEXT,
    "is_read" BOOLEAN NOT NULL DEFAULT false,
    "read_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "patient_portal_notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_portal_login_history" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "account_id" UUID,
    "masked_identifier" TEXT NOT NULL,
    "ip_address" TEXT,
    "user_agent" TEXT,
    "status" "LoginStatus" NOT NULL,
    "failure_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "patient_portal_login_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_portal_profile_change_requests" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "field_name" TEXT NOT NULL,
    "requested_value" TEXT NOT NULL,
    "reason" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "reviewed_by" UUID,
    "reviewed_at" TIMESTAMPTZ(3),
    "review_note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "patient_portal_profile_change_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "lab_configurations_organization_id_key" ON "lab_configurations"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "lab_staff_profiles_employee_profile_id_key" ON "lab_staff_profiles"("employee_profile_id");

-- CreateIndex
CREATE INDEX "lab_staff_org_status_role_idx" ON "lab_staff_profiles"("organization_id", "status", "operational_role");

-- CreateIndex
CREATE UNIQUE INDEX "lab_staff_org_code_key" ON "lab_staff_profiles"("organization_id", "lab_staff_code");

-- CreateIndex
CREATE INDEX "lab_staff_branch_org_idx" ON "lab_staff_branch_assignments"("organization_id", "branch_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "lab_staff_branch_key" ON "lab_staff_branch_assignments"("lab_staff_id", "branch_id");

-- CreateIndex
CREATE INDEX "lab_perm_grants_user_cap_idx" ON "lab_permission_grants"("organization_id", "user_id", "capability");

-- CreateIndex
CREATE INDEX "lab_perm_grants_branch_idx" ON "lab_permission_grants"("organization_id", "branch_id");

-- CreateIndex
CREATE INDEX "lab_categories_org_status_idx" ON "lab_categories"("organization_id", "status", "display_order");

-- CreateIndex
CREATE UNIQUE INDEX "lab_categories_org_code_key" ON "lab_categories"("organization_id", "category_code");

-- CreateIndex
CREATE INDEX "lab_tests_org_cat_status_idx" ON "lab_tests"("organization_id", "category_id", "status");

-- CreateIndex
CREATE INDEX "lab_tests_booking_web_idx" ON "lab_tests"("organization_id", "booking_enabled", "website_visible");

-- CreateIndex
CREATE UNIQUE INDEX "lab_tests_org_code_key" ON "lab_tests"("organization_id", "test_code");

-- CreateIndex
CREATE INDEX "lab_test_branch_org_idx" ON "lab_test_branch_availability"("organization_id", "branch_id", "is_available");

-- CreateIndex
CREATE UNIQUE INDEX "lab_test_branch_avail_key" ON "lab_test_branch_availability"("test_id", "branch_id");

-- CreateIndex
CREATE INDEX "lab_test_prices_lookup_idx" ON "lab_test_prices"("organization_id", "test_id", "branch_id", "effective_from");

-- CreateIndex
CREATE INDEX "lab_packages_org_status_idx" ON "lab_packages"("organization_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "lab_packages_org_code_key" ON "lab_packages"("organization_id", "package_code");

-- CreateIndex
CREATE UNIQUE INDEX "lab_package_items_key" ON "lab_package_items"("package_id", "test_id");

-- CreateIndex
CREATE UNIQUE INDEX "lab_pkg_branch_avail_key" ON "lab_package_branch_availability"("package_id", "branch_id");

-- CreateIndex
CREATE INDEX "lab_ext_partners_org_status_idx" ON "lab_external_partners"("organization_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "lab_ext_partners_org_code_key" ON "lab_external_partners"("organization_id", "partner_code");

-- CreateIndex
CREATE UNIQUE INDEX "lab_ext_partner_branch_key" ON "lab_external_partner_branches"("partner_id", "branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "lab_ext_partner_svc_key" ON "lab_external_partner_services"("partner_id", "test_id");

-- CreateIndex
CREATE INDEX "lab_orders_branch_status_idx" ON "lab_orders"("organization_id", "branch_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "lab_orders_patient_idx" ON "lab_orders"("organization_id", "patient_id", "created_at");

-- CreateIndex
CREATE INDEX "lab_orders_doctor_idx" ON "lab_orders"("organization_id", "doctor_id", "created_at");

-- CreateIndex
CREATE INDEX "lab_orders_ext_partner_idx" ON "lab_orders"("external_partner_id");

-- CreateIndex
CREATE UNIQUE INDEX "lab_orders_org_num_key" ON "lab_orders"("organization_id", "order_number");

-- CreateIndex
CREATE UNIQUE INDEX "lab_orders_org_idem_key" ON "lab_orders"("organization_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "lab_orders_org_inv_req_key" ON "lab_orders"("organization_id", "investigation_request_id");

-- CreateIndex
CREATE INDEX "lab_order_items_order_idx" ON "lab_order_items"("order_id");

-- CreateIndex
CREATE INDEX "lab_order_status_hist_idx" ON "lab_order_status_history"("order_id", "changed_at");

-- CreateIndex
CREATE INDEX "lab_reports_order_curr_idx" ON "lab_report_documents"("organization_id", "order_id", "is_current");

-- CreateIndex
CREATE INDEX "lab_reports_patient_status_idx" ON "lab_report_documents"("organization_id", "patient_id", "status");

-- CreateIndex
CREATE INDEX "lab_reports_branch_status_idx" ON "lab_report_documents"("organization_id", "branch_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "lab_reports_org_num_ver_key" ON "lab_report_documents"("organization_id", "report_number", "version_number");

-- CreateIndex
CREATE INDEX "lab_report_access_logs_idx" ON "lab_report_access_logs"("report_id", "accessed_at");

-- CreateIndex
CREATE INDEX "portal_accounts_primary_pat_idx" ON "patient_portal_accounts"("organization_id", "primary_patient_id");

-- CreateIndex
CREATE UNIQUE INDEX "portal_accounts_org_mobile_key" ON "patient_portal_accounts"("organization_id", "normalized_mobile");

-- CreateIndex
CREATE UNIQUE INDEX "portal_accounts_org_email_key" ON "patient_portal_accounts"("organization_id", "normalized_email");

-- CreateIndex
CREATE INDEX "portal_sessions_account_idx" ON "patient_portal_sessions"("account_id", "revoked_at", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "patient_portal_refresh_tokens_token_hash_key" ON "patient_portal_refresh_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "portal_refresh_tokens_session_idx" ON "patient_portal_refresh_tokens"("session_id");

-- CreateIndex
CREATE INDEX "portal_patient_links_pat_idx" ON "patient_portal_patient_links"("organization_id", "patient_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "portal_patient_links_acc_pat_key" ON "patient_portal_patient_links"("account_id", "patient_id");

-- CreateIndex
CREATE INDEX "portal_notifications_acc_idx" ON "patient_portal_notifications"("account_id", "is_read", "created_at");

-- CreateIndex
CREATE INDEX "portal_login_hist_acc_idx" ON "patient_portal_login_history"("account_id", "created_at");

-- CreateIndex
CREATE INDEX "portal_profile_changes_org_idx" ON "patient_portal_profile_change_requests"("organization_id", "status", "created_at");

-- AddForeignKey
ALTER TABLE "lab_configurations" ADD CONSTRAINT "lab_configurations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_configurations" ADD CONSTRAINT "lab_configurations_erp_module_id_fkey" FOREIGN KEY ("erp_module_id") REFERENCES "erp_modules"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_staff_profiles" ADD CONSTRAINT "lab_staff_profiles_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_staff_profiles" ADD CONSTRAINT "lab_staff_profiles_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_staff_branch_assignments" ADD CONSTRAINT "lab_staff_branch_assignments_lab_staff_id_fkey" FOREIGN KEY ("lab_staff_id") REFERENCES "lab_staff_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_staff_branch_assignments" ADD CONSTRAINT "lab_staff_branch_assignments_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_permission_grants" ADD CONSTRAINT "lab_permission_grants_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_permission_grants" ADD CONSTRAINT "lab_permission_grants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_permission_grants" ADD CONSTRAINT "lab_permission_grants_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_categories" ADD CONSTRAINT "lab_categories_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_tests" ADD CONSTRAINT "lab_tests_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_tests" ADD CONSTRAINT "lab_tests_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "lab_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_test_branch_availability" ADD CONSTRAINT "lab_test_branch_availability_test_id_fkey" FOREIGN KEY ("test_id") REFERENCES "lab_tests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_test_branch_availability" ADD CONSTRAINT "lab_test_branch_availability_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_test_prices" ADD CONSTRAINT "lab_test_prices_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_test_prices" ADD CONSTRAINT "lab_test_prices_test_id_fkey" FOREIGN KEY ("test_id") REFERENCES "lab_tests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_test_prices" ADD CONSTRAINT "lab_test_prices_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_packages" ADD CONSTRAINT "lab_packages_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_package_items" ADD CONSTRAINT "lab_package_items_package_id_fkey" FOREIGN KEY ("package_id") REFERENCES "lab_packages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_package_items" ADD CONSTRAINT "lab_package_items_test_id_fkey" FOREIGN KEY ("test_id") REFERENCES "lab_tests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_package_branch_availability" ADD CONSTRAINT "lab_package_branch_availability_package_id_fkey" FOREIGN KEY ("package_id") REFERENCES "lab_packages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_package_branch_availability" ADD CONSTRAINT "lab_package_branch_availability_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_external_partners" ADD CONSTRAINT "lab_external_partners_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_external_partner_branches" ADD CONSTRAINT "lab_external_partner_branches_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "lab_external_partners"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_external_partner_branches" ADD CONSTRAINT "lab_external_partner_branches_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_external_partner_services" ADD CONSTRAINT "lab_external_partner_services_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "lab_external_partners"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_external_partner_services" ADD CONSTRAINT "lab_external_partner_services_test_id_fkey" FOREIGN KEY ("test_id") REFERENCES "lab_tests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_orders" ADD CONSTRAINT "lab_orders_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_orders" ADD CONSTRAINT "lab_orders_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_orders" ADD CONSTRAINT "lab_orders_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_orders" ADD CONSTRAINT "lab_orders_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctor_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_orders" ADD CONSTRAINT "lab_orders_investigation_request_id_fkey" FOREIGN KEY ("investigation_request_id") REFERENCES "doctor_investigation_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_orders" ADD CONSTRAINT "lab_orders_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_orders" ADD CONSTRAINT "lab_orders_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "billing_invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_orders" ADD CONSTRAINT "lab_orders_external_partner_id_fkey" FOREIGN KEY ("external_partner_id") REFERENCES "lab_external_partners"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_order_items" ADD CONSTRAINT "lab_order_items_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "lab_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_order_items" ADD CONSTRAINT "lab_order_items_test_id_fkey" FOREIGN KEY ("test_id") REFERENCES "lab_tests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_order_items" ADD CONSTRAINT "lab_order_items_package_id_fkey" FOREIGN KEY ("package_id") REFERENCES "lab_packages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_order_items" ADD CONSTRAINT "lab_order_items_external_partner_id_fkey" FOREIGN KEY ("external_partner_id") REFERENCES "lab_external_partners"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_order_status_history" ADD CONSTRAINT "lab_order_status_history_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "lab_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_report_documents" ADD CONSTRAINT "lab_report_documents_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_report_documents" ADD CONSTRAINT "lab_report_documents_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "lab_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_report_documents" ADD CONSTRAINT "lab_report_documents_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_report_documents" ADD CONSTRAINT "lab_report_documents_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_report_access_logs" ADD CONSTRAINT "lab_report_access_logs_report_id_fkey" FOREIGN KEY ("report_id") REFERENCES "lab_report_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_portal_accounts" ADD CONSTRAINT "patient_portal_accounts_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_portal_accounts" ADD CONSTRAINT "patient_portal_accounts_primary_patient_id_fkey" FOREIGN KEY ("primary_patient_id") REFERENCES "patients"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_portal_sessions" ADD CONSTRAINT "patient_portal_sessions_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "patient_portal_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_portal_refresh_tokens" ADD CONSTRAINT "patient_portal_refresh_tokens_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "patient_portal_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_portal_patient_links" ADD CONSTRAINT "patient_portal_patient_links_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "patient_portal_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_portal_patient_links" ADD CONSTRAINT "patient_portal_patient_links_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_portal_notifications" ADD CONSTRAINT "patient_portal_notifications_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_portal_notifications" ADD CONSTRAINT "patient_portal_notifications_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "patient_portal_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_portal_notifications" ADD CONSTRAINT "patient_portal_notifications_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_portal_login_history" ADD CONSTRAINT "patient_portal_login_history_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "patient_portal_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_portal_profile_change_requests" ADD CONSTRAINT "patient_portal_profile_change_requests_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_portal_profile_change_requests" ADD CONSTRAINT "patient_portal_profile_change_requests_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "patient_portal_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_portal_profile_change_requests" ADD CONSTRAINT "patient_portal_profile_change_requests_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

