-- CreateEnum
CREATE TYPE "DoctorCapability" AS ENUM ('DOCTOR_PROFILE_CREATE', 'DOCTOR_PROFILE_READ', 'DOCTOR_PROFILE_UPDATE', 'DOCTOR_PROFILE_ARCHIVE', 'DOCTOR_PROFILE_RESTORE', 'DOCTOR_PROFILE_VERIFY', 'DOCTOR_DOCUMENT_MANAGE', 'DOCTOR_DOCUMENT_VERIFY', 'DOCTOR_SPECIALISATION_MANAGE', 'DOCTOR_BRANCH_ASSIGN', 'DOCTOR_CONSULTATION_TYPE_MANAGE', 'DOCTOR_FEE_MANAGE', 'DOCTOR_SCHEDULE_MANAGE', 'DOCTOR_AVAILABILITY_MANAGE', 'DOCTOR_SLOT_MANAGE', 'DOCTOR_APPOINTMENT_VIEW', 'DOCTOR_QUEUE_MANAGE', 'DOCTOR_PATIENT_HISTORY_READ', 'DOCTOR_CONSULTATION_CREATE', 'DOCTOR_CONSULTATION_UPDATE', 'DOCTOR_CONSULTATION_FINALIZE', 'DOCTOR_CONSULTATION_AMEND', 'DOCTOR_PRESCRIPTION_CREATE', 'DOCTOR_PRESCRIPTION_SIGN', 'DOCTOR_INVESTIGATION_REQUEST', 'DOCTOR_LAB_REPORT_REVIEW', 'DOCTOR_FOLLOWUP_MANAGE', 'DOCTOR_TEMPLATE_MANAGE', 'DOCTOR_REPORT_VIEW', 'DOCTOR_REPORT_EXPORT', 'DOCTOR_REVENUE_VIEW', 'DOCTOR_PUBLIC_PROFILE_MANAGE', 'DOCTOR_SIGNATURE_MANAGE');

-- CreateEnum
CREATE TYPE "DoctorProfileStatus" AS ENUM ('DRAFT', 'PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'INACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "DoctorVerificationStatus" AS ENUM ('UNVERIFIED', 'PENDING', 'VERIFIED', 'REJECTED');

-- CreateEnum
CREATE TYPE "DoctorDocumentCategory" AS ENUM ('MEDICAL_REGISTRATION_CERTIFICATE', 'DEGREE_CERTIFICATE', 'EXPERIENCE_CERTIFICATE', 'SPECIALISATION_CERTIFICATE', 'PROFESSIONAL_LICENSE', 'SIGNATURE', 'DOCTOR_STAMP', 'ADDITIONAL_PROFESSIONAL_DOCUMENT');

-- CreateEnum
CREATE TYPE "DoctorBranchAssignmentType" AS ENUM ('REGULAR', 'VISITING', 'TEMPORARY', 'ONLINE');

-- CreateEnum
CREATE TYPE "DoctorAssignmentStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'ENDED');

-- CreateEnum
CREATE TYPE "DoctorConsultationMode" AS ENUM ('IN_CLINIC', 'ONLINE', 'VIDEO', 'PHONE', 'HOME_VISIT');

-- CreateEnum
CREATE TYPE "DoctorAdvancePaymentType" AS ENUM ('NO_ADVANCE', 'FULL_PAYMENT', 'FIXED_ADVANCE', 'PERCENTAGE_ADVANCE');

-- CreateEnum
CREATE TYPE "DoctorScheduleStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "DoctorScheduleExceptionType" AS ENUM ('BLOCKED_DATE', 'EMERGENCY_UNAVAILABLE', 'SPECIAL_WORKING_DAY', 'CUSTOM_HOURS', 'LEAVE_SYNC', 'HOLIDAY_SYNC');

-- CreateEnum
CREATE TYPE "DoctorSlotStatus" AS ENUM ('AVAILABLE', 'HELD', 'BOOKED', 'BLOCKED', 'EXPIRED', 'UNAVAILABLE');

-- CreateEnum
CREATE TYPE "DoctorQueueStatus" AS ENUM ('WAITING', 'CALLED', 'IN_CONSULTATION', 'ON_HOLD', 'SKIPPED', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ClinicalEncounterStatus" AS ENUM ('DRAFT', 'IN_PROGRESS', 'FINALIZED', 'AMENDED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "DiagnosisType" AS ENUM ('PROVISIONAL', 'CONFIRMED', 'DIFFERENTIAL', 'PRIMARY', 'SECONDARY');

-- CreateEnum
CREATE TYPE "DiagnosisStatus" AS ENUM ('ACTIVE', 'RESOLVED', 'CHRONIC', 'RULED_OUT');

-- CreateEnum
CREATE TYPE "ClinicalAttachmentCategory" AS ENUM ('PREVIOUS_MEDICAL_REPORT', 'EXTERNAL_LAB_REPORT', 'CLINICAL_PHOTOGRAPH', 'PREVIOUS_PRESCRIPTION', 'SCANNED_MEDICAL_DOCUMENT', 'INVESTIGATION_ATTACHMENT', 'FOLLOW_UP_PHOTOGRAPH');

-- CreateEnum
CREATE TYPE "ClinicalVisibilityClassification" AS ENUM ('DOCTOR_ONLY', 'CLINICAL_TEAM', 'PATIENT_VISIBLE');

-- CreateEnum
CREATE TYPE "PrescriptionStatus" AS ENUM ('DRAFT', 'SIGNED', 'AMENDED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "InvestigationType" AS ENUM ('INTERNAL', 'EXTERNAL');

-- CreateEnum
CREATE TYPE "InvestigationPriority" AS ENUM ('ROUTINE', 'URGENT');

-- CreateEnum
CREATE TYPE "InvestigationRequestStatus" AS ENUM ('REQUESTED', 'PARTIALLY_REVIEWED', 'REVIEWED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "DoctorFollowUpStatus" AS ENUM ('RECOMMENDED', 'SCHEDULED', 'COMPLETED', 'MISSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "FollowUpEligibilityStatus" AS ENUM ('FREE_ELIGIBLE', 'DISCOUNTED_ELIGIBLE', 'PAID', 'FREE_CONSUMED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "DoctorTemplateType" AS ENUM ('CONSULTATION', 'HOMOEOPATHY_CASE_TAKING', 'CLINICAL_EXAMINATION', 'PRESCRIPTION', 'INVESTIGATION_REQUEST', 'FOLLOW_UP', 'GENERAL_ADVICE');

-- CreateEnum
CREATE TYPE "DoctorTemplateOwnership" AS ENUM ('ORGANIZATION', 'BRANCH', 'DOCTOR');

-- CreateEnum
CREATE TYPE "DoctorPublicPublishStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'UNPUBLISHED');

-- CreateEnum
CREATE TYPE "DoctorMasterStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'ARCHIVED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_MODULE_CONFIGURED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_PERMISSION_ASSIGNED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_PERMISSION_REVOKED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_PROFILE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_PROFILE_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_PROFILE_VERIFIED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_PROFILE_ACTIVATED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_PROFILE_SUSPENDED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_PROFILE_DEACTIVATED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_PROFILE_ARCHIVED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_PROFILE_RESTORED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_REGISTRATION_VERIFIED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_QUALIFICATION_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_QUALIFICATION_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_QUALIFICATION_VERIFIED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_QUALIFICATION_DELETED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_SPECIALISATION_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_SPECIALISATION_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_SPECIALISATION_ARCHIVED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_SPECIALISATION_RESTORED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_SPECIALISATION_ASSIGNED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_DOCUMENT_UPLOADED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_DOCUMENT_REPLACED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_DOCUMENT_VERIFIED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_DOCUMENT_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_DOCUMENT_DOWNLOADED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_SIGNATURE_ACCESSED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_BRANCH_ASSIGNED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_BRANCH_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_BRANCH_REMOVED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_BRANCH_PRIMARY_CHANGED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_CONSULTATION_TYPE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_CONSULTATION_TYPE_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_CONSULTATION_TYPE_ARCHIVED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_CONSULTATION_TYPE_RESTORED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_CONSULTATION_FEE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_CONSULTATION_FEE_VERSIONED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_SCHEDULE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_SCHEDULE_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_SCHEDULE_PUBLISHED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_SCHEDULE_ARCHIVED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_SCHEDULE_EXCEPTION_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_AVAILABILITY_BLOCKED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_AVAILABILITY_UNBLOCKED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_SLOTS_GENERATED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_SLOT_HELD';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_SLOT_RELEASED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_SLOT_BOOKED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_SLOT_BLOCKED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_SLOT_UNBLOCKED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_SLOT_EXPIRED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_QUEUE_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'CLINICAL_PATIENT_HISTORY_ACCESSED';
ALTER TYPE "AuditAction" ADD VALUE 'CLINICAL_ENCOUNTER_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'CLINICAL_ENCOUNTER_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'CLINICAL_ENCOUNTER_FINALIZED';
ALTER TYPE "AuditAction" ADD VALUE 'CLINICAL_ENCOUNTER_AMENDED';
ALTER TYPE "AuditAction" ADD VALUE 'CLINICAL_ENCOUNTER_CANCELLED';
ALTER TYPE "AuditAction" ADD VALUE 'CLINICAL_CASE_TAKING_SAVED';
ALTER TYPE "AuditAction" ADD VALUE 'CLINICAL_VITAL_RECORDED';
ALTER TYPE "AuditAction" ADD VALUE 'CLINICAL_VITAL_CORRECTED';
ALTER TYPE "AuditAction" ADD VALUE 'CLINICAL_DIAGNOSIS_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'CLINICAL_DIAGNOSIS_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'CLINICAL_ATTACHMENT_UPLOADED';
ALTER TYPE "AuditAction" ADD VALUE 'CLINICAL_ATTACHMENT_DOWNLOADED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_PRESCRIPTION_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_PRESCRIPTION_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_PRESCRIPTION_SIGNED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_PRESCRIPTION_AMENDED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_PRESCRIPTION_CANCELLED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_PRESCRIPTION_PDF_GENERATED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_INVESTIGATION_REQUESTED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_INVESTIGATION_CANCELLED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_INVESTIGATION_REVIEWED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_FOLLOWUP_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_FOLLOWUP_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_FOLLOWUP_COMPLETED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_TEMPLATE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_TEMPLATE_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_TEMPLATE_PUBLISHED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_TEMPLATE_ARCHIVED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_TEMPLATE_RESTORED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_PUBLIC_PROFILE_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_PUBLIC_PROFILE_PUBLISHED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_PUBLIC_PROFILE_UNPUBLISHED';
ALTER TYPE "AuditAction" ADD VALUE 'DOCTOR_REPORT_EXPORTED';

-- CreateTable
CREATE TABLE "doctor_configurations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "erp_module_id" UUID NOT NULL,
    "default_timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "default_slot_hold_minutes" INTEGER NOT NULL DEFAULT 10,
    "travel_buffer_minutes" INTEGER NOT NULL DEFAULT 30,
    "block_on_branch_holiday" BOOLEAN NOT NULL DEFAULT true,
    "check_duty_roster" BOOLEAN NOT NULL DEFAULT false,
    "configured_by" UUID NOT NULL,
    "configured_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "doctor_configurations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctor_permission_grants" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "capability" "DoctorCapability" NOT NULL,
    "can_read" BOOLEAN NOT NULL DEFAULT false,
    "can_write" BOOLEAN NOT NULL DEFAULT false,
    "is_explicit_deny" BOOLEAN NOT NULL DEFAULT false,
    "granted_by" UUID NOT NULL,
    "updated_by" UUID,
    "revoked_at" TIMESTAMPTZ(3),
    "revoked_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "doctor_permission_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctor_code_counters" (
    "organization_id" UUID NOT NULL,
    "last_value" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "doctor_code_counters_pkey" PRIMARY KEY ("organization_id")
);

-- CreateTable
CREATE TABLE "clinical_encounter_counters" (
    "organization_id" UUID NOT NULL,
    "year" INTEGER NOT NULL DEFAULT 2026,
    "last_value" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "clinical_encounter_counters_pkey" PRIMARY KEY ("organization_id")
);

-- CreateTable
CREATE TABLE "prescription_number_counters" (
    "organization_id" UUID NOT NULL,
    "year" INTEGER NOT NULL DEFAULT 2026,
    "last_value" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "prescription_number_counters_pkey" PRIMARY KEY ("organization_id")
);

-- CreateTable
CREATE TABLE "investigation_request_counters" (
    "organization_id" UUID NOT NULL,
    "year" INTEGER NOT NULL DEFAULT 2026,
    "last_value" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "investigation_request_counters_pkey" PRIMARY KEY ("organization_id")
);

-- CreateTable
CREATE TABLE "follow_up_number_counters" (
    "organization_id" UUID NOT NULL,
    "year" INTEGER NOT NULL DEFAULT 2026,
    "last_value" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "follow_up_number_counters_pkey" PRIMARY KEY ("organization_id")
);

-- CreateTable
CREATE TABLE "doctor_profiles" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "doctor_code" TEXT NOT NULL,
    "professional_display_name" TEXT NOT NULL,
    "professional_title" TEXT,
    "qualification_summary" TEXT,
    "professional_biography" TEXT,
    "short_biography" TEXT,
    "practice_start_date" DATE,
    "experience_years_override" INTEGER,
    "registration_number" TEXT,
    "registration_council" TEXT,
    "registration_state" TEXT,
    "registration_date" DATE,
    "registration_expiry_date" DATE,
    "registration_verification_status" "DoctorVerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "registration_verified_by" UUID,
    "registration_verified_at" TIMESTAMPTZ(3),
    "consultation_languages" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "employment_category" TEXT,
    "professional_photo_key" TEXT,
    "professional_photo_mime_type" TEXT,
    "signature_asset_id" UUID,
    "stamp_asset_id" UUID,
    "primary_specialisation_id" UUID,
    "primary_branch_id" UUID,
    "is_online_consultation_enabled" BOOLEAN NOT NULL DEFAULT false,
    "is_offline_consultation_enabled" BOOLEAN NOT NULL DEFAULT true,
    "is_accepting_new_patients" BOOLEAN NOT NULL DEFAULT true,
    "is_accepting_follow_ups" BOOLEAN NOT NULL DEFAULT true,
    "is_website_visible" BOOLEAN NOT NULL DEFAULT false,
    "profile_status" "DoctorProfileStatus" NOT NULL DEFAULT 'DRAFT',
    "verification_status" "DoctorVerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "verified_by" UUID,
    "verified_at" TIMESTAMPTZ(3),
    "status_reason" TEXT,
    "display_order" INTEGER NOT NULL DEFAULT 0,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "archived_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "doctor_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctor_profile_history" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "doctor_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "change_type" TEXT NOT NULL,
    "changed_fields" JSONB NOT NULL,
    "reason" TEXT,
    "changed_by" UUID NOT NULL,
    "changed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "doctor_profile_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctor_qualifications" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "doctor_id" UUID NOT NULL,
    "qualification_name" TEXT NOT NULL,
    "degree_type" TEXT NOT NULL,
    "specialization" TEXT,
    "university" TEXT,
    "institution" TEXT,
    "country" TEXT,
    "state" TEXT,
    "passing_year" INTEGER,
    "registration_reference" TEXT,
    "certificate_document_id" UUID,
    "verification_status" "DoctorVerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "verified_by" UUID,
    "verified_at" TIMESTAMPTZ(3),
    "verification_notes" TEXT,
    "display_order" INTEGER NOT NULL DEFAULT 0,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "archived_at" TIMESTAMPTZ(3),

    CONSTRAINT "doctor_qualifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctor_registrations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "doctor_id" UUID NOT NULL,
    "registration_number" TEXT NOT NULL,
    "council" TEXT NOT NULL,
    "state" TEXT,
    "registration_date" DATE,
    "expiry_date" DATE,
    "document_id" UUID,
    "verification_status" "DoctorVerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "verified_by" UUID,
    "verified_at" TIMESTAMPTZ(3),
    "verification_notes" TEXT,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "doctor_registrations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctor_specialisations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "specialization_code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "image_storage_key" TEXT,
    "parent_specialization_id" UUID,
    "website_visibility" BOOLEAN NOT NULL DEFAULT false,
    "display_order" INTEGER NOT NULL DEFAULT 0,
    "status" "DoctorMasterStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "archived_at" TIMESTAMPTZ(3),

    CONSTRAINT "doctor_specialisations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctor_specialisation_assignments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "doctor_id" UUID NOT NULL,
    "specialisation_id" UUID NOT NULL,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "assigned_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "doctor_specialisation_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctor_professional_documents" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "doctor_id" UUID NOT NULL,
    "document_group_id" UUID NOT NULL,
    "document_category" "DoctorDocumentCategory" NOT NULL,
    "document_number" TEXT,
    "title" TEXT,
    "issuing_authority" TEXT,
    "issue_date" DATE,
    "expiry_date" DATE,
    "document_version" INTEGER NOT NULL DEFAULT 1,
    "is_latest_version" BOOLEAN NOT NULL DEFAULT true,
    "verification_status" "DoctorVerificationStatus" NOT NULL DEFAULT 'PENDING',
    "rejection_reason" TEXT,
    "storage_key" TEXT NOT NULL,
    "original_file_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "file_size" INTEGER NOT NULL,
    "is_encrypted" BOOLEAN NOT NULL DEFAULT true,
    "checksum_sha256" TEXT,
    "uploaded_by" UUID NOT NULL,
    "verified_by" UUID,
    "verified_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "archived_at" TIMESTAMPTZ(3),

    CONSTRAINT "doctor_professional_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctor_document_access_logs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "accessed_by" UUID NOT NULL,
    "access_type" TEXT NOT NULL,
    "ip_address" TEXT,
    "request_id" TEXT,
    "accessed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "doctor_document_access_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctor_branch_assignments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "doctor_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "assignment_type" "DoctorBranchAssignmentType" NOT NULL DEFAULT 'REGULAR',
    "is_primary_branch" BOOLEAN NOT NULL DEFAULT false,
    "cabin_number" TEXT,
    "room_number" TEXT,
    "consultation_location" TEXT,
    "assignment_start_date" DATE NOT NULL,
    "assignment_end_date" DATE,
    "online_booking_enabled" BOOLEAN NOT NULL DEFAULT true,
    "walk_in_booking_enabled" BOOLEAN NOT NULL DEFAULT true,
    "consultation_enabled" BOOLEAN NOT NULL DEFAULT true,
    "status" "DoctorAssignmentStatus" NOT NULL DEFAULT 'ACTIVE',
    "assigned_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "doctor_branch_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctor_branch_assignment_history" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "assignment_id" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "reason" TEXT,
    "changed_by" UUID NOT NULL,
    "changed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "doctor_branch_assignment_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consultation_types" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "consultation_type_code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "consultation_category" TEXT NOT NULL,
    "default_duration_minutes" INTEGER NOT NULL DEFAULT 15,
    "allowed_consultation_modes" "DoctorConsultationMode"[] DEFAULT ARRAY['IN_CLINIC']::"DoctorConsultationMode"[],
    "requires_appointment" BOOLEAN NOT NULL DEFAULT true,
    "requires_advance_payment" BOOLEAN NOT NULL DEFAULT false,
    "requires_existing_consultation" BOOLEAN NOT NULL DEFAULT false,
    "requires_doctor_approval" BOOLEAN NOT NULL DEFAULT false,
    "is_website_visible" BOOLEAN NOT NULL DEFAULT true,
    "status" "DoctorMasterStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "archived_at" TIMESTAMPTZ(3),

    CONSTRAINT "consultation_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctor_consultation_types" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "doctor_id" UUID NOT NULL,
    "branch_id" UUID,
    "consultation_type_id" UUID NOT NULL,
    "allowed_modes" "DoctorConsultationMode"[] DEFAULT ARRAY[]::"DoctorConsultationMode"[],
    "is_enabled" BOOLEAN NOT NULL DEFAULT true,
    "assigned_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "doctor_consultation_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctor_consultation_fees" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "fee_group_id" UUID NOT NULL,
    "doctor_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "consultation_type_id" UUID NOT NULL,
    "consultation_mode" "DoctorConsultationMode" NOT NULL,
    "consultation_fee" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "duration_minutes" INTEGER NOT NULL DEFAULT 15,
    "buffer_before_minutes" INTEGER NOT NULL DEFAULT 0,
    "buffer_after_minutes" INTEGER NOT NULL DEFAULT 0,
    "advance_payment_type" "DoctorAdvancePaymentType" NOT NULL DEFAULT 'NO_ADVANCE',
    "advance_payment_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "follow_up_validity_days" INTEGER NOT NULL DEFAULT 0,
    "free_follow_up_count" INTEGER NOT NULL DEFAULT 0,
    "discounted_follow_up_fee" DECIMAL(12,2),
    "cancellation_policy_id" UUID,
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "status" "DoctorMasterStatus" NOT NULL DEFAULT 'ACTIVE',
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "doctor_consultation_fees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctor_follow_up_entitlements" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "doctor_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "original_encounter_id" UUID NOT NULL,
    "total_free_allowed" INTEGER NOT NULL,
    "free_consumed_count" INTEGER NOT NULL DEFAULT 0,
    "valid_until" DATE NOT NULL,
    "discounted_fee" DECIMAL(12,2),
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "doctor_follow_up_entitlements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctor_schedules" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "doctor_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "consultation_type_id" UUID,
    "consultation_modes" "DoctorConsultationMode"[] DEFAULT ARRAY['IN_CLINIC']::"DoctorConsultationMode"[],
    "title" TEXT,
    "is_recurring" BOOLEAN NOT NULL DEFAULT true,
    "day_of_week" "HrWeekday",
    "schedule_date" DATE,
    "start_time" TEXT NOT NULL,
    "end_time" TEXT NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "slot_duration_minutes" INTEGER NOT NULL DEFAULT 15,
    "buffer_minutes" INTEGER NOT NULL DEFAULT 0,
    "max_patients" INTEGER NOT NULL DEFAULT 1,
    "walk_in_limit" INTEGER NOT NULL DEFAULT 0,
    "online_booking_limit" INTEGER NOT NULL DEFAULT 1,
    "advance_booking_days" INTEGER NOT NULL DEFAULT 30,
    "minimum_booking_notice_minutes" INTEGER NOT NULL DEFAULT 30,
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "status" "DoctorScheduleStatus" NOT NULL DEFAULT 'DRAFT',
    "published_at" TIMESTAMPTZ(3),
    "published_by" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "archived_at" TIMESTAMPTZ(3),

    CONSTRAINT "doctor_schedules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctor_schedule_versions" (
    "id" UUID NOT NULL,
    "schedule_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "changed_by" UUID NOT NULL,
    "changed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "doctor_schedule_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctor_schedule_breaks" (
    "id" UUID NOT NULL,
    "schedule_id" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "start_time" TEXT NOT NULL,
    "end_time" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "doctor_schedule_breaks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctor_schedule_exceptions" (
    "id" UUID NOT NULL,
    "schedule_id" UUID NOT NULL,
    "exception_type" "DoctorScheduleExceptionType" NOT NULL,
    "exception_date" DATE NOT NULL,
    "start_time" TEXT,
    "end_time" TEXT,
    "reason" TEXT,
    "source_type" TEXT,
    "source_ref_id" TEXT,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "doctor_schedule_exceptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctor_availability_blocks" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "doctor_id" UUID NOT NULL,
    "branch_id" UUID,
    "block_type" TEXT NOT NULL,
    "start_at" TIMESTAMPTZ(3) NOT NULL,
    "end_at" TIMESTAMPTZ(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "source_ref_id" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "unblocked_by" UUID,
    "unblocked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "doctor_availability_blocks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctor_slots" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "doctor_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "schedule_id" UUID,
    "consultation_type_id" UUID,
    "consultation_mode" "DoctorConsultationMode" NOT NULL DEFAULT 'IN_CLINIC',
    "business_date" DATE NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "start_at" TIMESTAMPTZ(3) NOT NULL,
    "end_at" TIMESTAMPTZ(3) NOT NULL,
    "capacity" INTEGER NOT NULL DEFAULT 1,
    "booked_count" INTEGER NOT NULL DEFAULT 0,
    "held_count" INTEGER NOT NULL DEFAULT 0,
    "status" "DoctorSlotStatus" NOT NULL DEFAULT 'AVAILABLE',
    "block_reason" TEXT,
    "fee_snapshot" JSONB,
    "appointment_ref_id" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "doctor_slots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctor_slot_holds" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "slot_id" UUID NOT NULL,
    "doctor_id" UUID NOT NULL,
    "hold_token" TEXT NOT NULL,
    "held_by_user_id" UUID,
    "holder_ref" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "released_at" TIMESTAMPTZ(3),
    "confirmed_at" TIMESTAMPTZ(3),
    "appointment_id" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "doctor_slot_holds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctor_slot_history" (
    "id" UUID NOT NULL,
    "slot_id" UUID NOT NULL,
    "previous_status" "DoctorSlotStatus",
    "new_status" "DoctorSlotStatus" NOT NULL,
    "action" TEXT NOT NULL,
    "actor_id" UUID,
    "reason" TEXT,
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "doctor_slot_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctor_queue_entries" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "doctor_id" UUID NOT NULL,
    "appointment_ref_id" TEXT NOT NULL,
    "token_number_snapshot" TEXT,
    "patient_ref_id" TEXT NOT NULL,
    "patient_uhid_snapshot" TEXT,
    "queue_date" DATE NOT NULL,
    "checked_in_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "called_at" TIMESTAMPTZ(3),
    "consultation_start_at" TIMESTAMPTZ(3),
    "consultation_end_at" TIMESTAMPTZ(3),
    "referred_to_doctor_id" UUID,
    "referral_reason" TEXT,
    "status" "DoctorQueueStatus" NOT NULL DEFAULT 'WAITING',
    "priority" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "doctor_queue_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clinical_encounters" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "encounter_number" TEXT NOT NULL,
    "patient_id" UUID NOT NULL,
    "patient_uhid_snapshot" TEXT,
    "appointment_id" UUID,
    "doctor_id" UUID NOT NULL,
    "consultation_type_id" UUID,
    "consultation_mode" "DoctorConsultationMode" NOT NULL DEFAULT 'IN_CLINIC',
    "consultation_date" DATE NOT NULL,
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(3),
    "chief_complaints_text" TEXT,
    "presenting_history" TEXT,
    "examination_findings" TEXT,
    "provisional_diagnosis" TEXT,
    "final_diagnosis" TEXT,
    "differential_diagnosis" TEXT,
    "clinical_assessment" TEXT,
    "treatment_plan" TEXT,
    "clinical_notes" TEXT,
    "confidential_notes" TEXT,
    "patient_advice" TEXT,
    "follow_up_required" BOOLEAN NOT NULL DEFAULT false,
    "follow_up_date" DATE,
    "template_version_id" UUID,
    "status" "ClinicalEncounterStatus" NOT NULL DEFAULT 'DRAFT',
    "signed_at" TIMESTAMPTZ(3),
    "signed_by" UUID,
    "amendment_reason" TEXT,
    "cancellation_reason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "clinical_encounters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clinical_encounter_versions" (
    "id" UUID NOT NULL,
    "encounter_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "ClinicalEncounterStatus" NOT NULL,
    "snapshot" JSONB NOT NULL,
    "amendment_reason" TEXT,
    "actor_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "clinical_encounter_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clinical_complaints" (
    "id" UUID NOT NULL,
    "encounter_id" UUID NOT NULL,
    "complaint_name" TEXT NOT NULL,
    "location" TEXT,
    "duration" TEXT,
    "onset" TEXT,
    "severity" TEXT,
    "sensation" TEXT,
    "frequency" TEXT,
    "progression" TEXT,
    "aggravating_factor" TEXT,
    "relieving_factor" TEXT,
    "associated_symptom" TEXT,
    "previous_treatment" TEXT,
    "display_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "clinical_complaints_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clinical_case_taking" (
    "id" UUID NOT NULL,
    "encounter_id" UUID NOT NULL,
    "template_version_id" UUID,
    "present_illness" JSONB,
    "past_medical_history" JSONB,
    "family_history" JSONB,
    "personal_history" JSONB,
    "physical_generals" JSONB,
    "mental_emotional" JSONB,
    "modalities" JSONB,
    "reproductive_history" JSONB,
    "homoeopathy_notes" JSONB,
    "custom_responses" JSONB,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updated_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "clinical_case_taking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clinical_vitals" (
    "id" UUID NOT NULL,
    "encounter_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "height_cm" DECIMAL(6,2),
    "weight_kg" DECIMAL(6,2),
    "bmi" DECIMAL(5,2),
    "systolic_bp" INTEGER,
    "diastolic_bp" INTEGER,
    "pulse_rate" INTEGER,
    "respiratory_rate" INTEGER,
    "temperature" DECIMAL(5,2),
    "temperature_unit" TEXT NOT NULL DEFAULT 'F',
    "spo2" DECIMAL(5,2),
    "blood_glucose" DECIMAL(6,2),
    "blood_glucose_unit" TEXT,
    "measurement_source" TEXT,
    "remarks" TEXT,
    "measured_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recorded_by" UUID NOT NULL,
    "corrected_from_id" UUID,
    "is_superseded" BOOLEAN NOT NULL DEFAULT false,
    "correction_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "clinical_vitals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clinical_examinations" (
    "id" UUID NOT NULL,
    "encounter_id" UUID NOT NULL,
    "examination_category" TEXT NOT NULL,
    "system_name" TEXT,
    "findings" TEXT NOT NULL,
    "remarks" TEXT,
    "recorded_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "clinical_examinations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "disease_masters" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "disease_code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT,
    "coding_system" TEXT,
    "external_code" TEXT,
    "description" TEXT,
    "status" "DoctorMasterStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "disease_masters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clinical_diagnoses" (
    "id" UUID NOT NULL,
    "encounter_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "disease_master_id" UUID,
    "diagnosis_name" TEXT NOT NULL,
    "diagnosis_type" "DiagnosisType" NOT NULL DEFAULT 'PROVISIONAL',
    "disease_category" TEXT,
    "diagnosis_date" DATE NOT NULL,
    "diagnosis_status" "DiagnosisStatus" NOT NULL DEFAULT 'ACTIVE',
    "coding_system" TEXT,
    "icd_code" TEXT,
    "clinical_remarks" TEXT,
    "recorded_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "clinical_diagnoses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clinical_attachments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "encounter_id" UUID,
    "patient_id" UUID NOT NULL,
    "attachment_category" "ClinicalAttachmentCategory" NOT NULL,
    "visibility_classification" "ClinicalVisibilityClassification" NOT NULL DEFAULT 'CLINICAL_TEAM',
    "description" TEXT,
    "consent_reference" TEXT,
    "storage_key" TEXT NOT NULL,
    "original_file_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "file_size" INTEGER NOT NULL,
    "is_encrypted" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "uploaded_by" UUID NOT NULL,
    "uploaded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "clinical_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctor_prescriptions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "encounter_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "patient_name_snap" TEXT,
    "patient_uhid_snap" TEXT,
    "patient_age_snap" TEXT,
    "patient_gender_snap" TEXT,
    "doctor_id" UUID NOT NULL,
    "prescription_number" TEXT NOT NULL,
    "prescription_date" DATE NOT NULL,
    "diagnosis_reference" TEXT,
    "general_advice" TEXT,
    "diet_advice" TEXT,
    "lifestyle_advice" TEXT,
    "precautions" TEXT,
    "follow_up_date" DATE,
    "verification_code" TEXT NOT NULL,
    "status" "PrescriptionStatus" NOT NULL DEFAULT 'DRAFT',
    "reviewed_by_doctor" BOOLEAN NOT NULL DEFAULT false,
    "signed_at" TIMESTAMPTZ(3),
    "signed_by" UUID,
    "amendment_reason" TEXT,
    "cancellation_reason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "doctor_prescriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctor_prescription_items" (
    "id" UUID NOT NULL,
    "prescription_id" UUID NOT NULL,
    "medicine_id" UUID,
    "medicine_name_snapshot" TEXT NOT NULL,
    "medicine_category" TEXT,
    "formulation" TEXT,
    "potency" TEXT,
    "strength" TEXT,
    "dosage" TEXT,
    "dosage_unit" TEXT,
    "frequency" TEXT,
    "route" TEXT,
    "duration" TEXT,
    "quantity" DECIMAL(10,2),
    "timing" TEXT,
    "food_instructions" TEXT,
    "administration_instructions" TEXT,
    "special_instructions" TEXT,
    "display_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "doctor_prescription_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctor_prescription_versions" (
    "id" UUID NOT NULL,
    "prescription_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "PrescriptionStatus" NOT NULL,
    "snapshot" JSONB NOT NULL,
    "reason" TEXT,
    "actor_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "doctor_prescription_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctor_investigation_requests" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "encounter_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "doctor_id" UUID NOT NULL,
    "investigation_request_number" TEXT NOT NULL,
    "investigation_type" "InvestigationType" NOT NULL DEFAULT 'INTERNAL',
    "priority" "InvestigationPriority" NOT NULL DEFAULT 'ROUTINE',
    "clinical_indication" TEXT,
    "instructions" TEXT,
    "status" "InvestigationRequestStatus" NOT NULL DEFAULT 'REQUESTED',
    "cancellation_reason" TEXT,
    "requested_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "doctor_investigation_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctor_investigation_items" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "test_reference" TEXT,
    "test_name_snapshot" TEXT NOT NULL,
    "lab_report_ref_id" TEXT,
    "lab_status" TEXT NOT NULL DEFAULT 'PENDING_LAB',
    "doctor_review_note" TEXT,
    "reviewed_by" UUID,
    "reviewed_at" TIMESTAMPTZ(3),
    "acknowledged_at" TIMESTAMPTZ(3),

    CONSTRAINT "doctor_investigation_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctor_follow_ups" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "doctor_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "original_encounter_id" UUID NOT NULL,
    "follow_up_encounter_id" UUID,
    "consultation_type_id" UUID,
    "follow_up_number" TEXT NOT NULL,
    "recommended_date" DATE NOT NULL,
    "recommended_end_date" DATE,
    "follow_up_reason" TEXT NOT NULL,
    "eligibility_status" "FollowUpEligibilityStatus" NOT NULL DEFAULT 'PAID',
    "reminder_status" TEXT NOT NULL DEFAULT 'PENDING',
    "appointment_reference" TEXT,
    "progress_notes" TEXT,
    "improvement_assessment" TEXT,
    "new_complaints" TEXT,
    "medicine_response" TEXT,
    "attachment_refs" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" "DoctorFollowUpStatus" NOT NULL DEFAULT 'RECOMMENDED',
    "completed_at" TIMESTAMPTZ(3),
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "doctor_follow_ups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctor_clinical_templates" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID,
    "doctor_id" UUID,
    "template_type" "DoctorTemplateType" NOT NULL,
    "ownership_scope" "DoctorTemplateOwnership" NOT NULL DEFAULT 'ORGANIZATION',
    "template_code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "status" "DoctorMasterStatus" NOT NULL DEFAULT 'ACTIVE',
    "current_version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "archived_at" TIMESTAMPTZ(3),

    CONSTRAINT "doctor_clinical_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctor_clinical_template_versions" (
    "id" UUID NOT NULL,
    "template_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "sections" JSONB NOT NULL,
    "is_published" BOOLEAN NOT NULL DEFAULT false,
    "published_at" TIMESTAMPTZ(3),
    "published_by" UUID,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "doctor_clinical_template_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctor_public_profiles" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "doctor_id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "public_display_name" TEXT NOT NULL,
    "qualification_summary" TEXT,
    "experience_years" INTEGER,
    "public_biography" TEXT,
    "languages" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "seo_title" TEXT,
    "seo_description" TEXT,
    "is_featured" BOOLEAN NOT NULL DEFAULT false,
    "display_priority" INTEGER NOT NULL DEFAULT 0,
    "publish_status" "DoctorPublicPublishStatus" NOT NULL DEFAULT 'DRAFT',
    "published_at" TIMESTAMPTZ(3),
    "published_by" UUID,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "doctor_public_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctor_domain_events" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "event_key" TEXT NOT NULL,
    "event_type" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error" TEXT,
    "processed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "doctor_domain_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctor_report_export_logs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "report_code" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "filters" JSONB NOT NULL DEFAULT '{}',
    "row_count" INTEGER NOT NULL DEFAULT 0,
    "exported_by" UUID NOT NULL,
    "exported_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "doctor_report_export_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "doctor_configurations_organization_id_key" ON "doctor_configurations"("organization_id");

-- CreateIndex
CREATE INDEX "doctor_configurations_module_idx" ON "doctor_configurations"("erp_module_id");

-- CreateIndex
CREATE INDEX "doctor_perm_grants_org_user_branch_idx" ON "doctor_permission_grants"("organization_id", "user_id", "branch_id", "revoked_at");

-- CreateIndex
CREATE INDEX "doctor_perm_grants_user_cap_idx" ON "doctor_permission_grants"("user_id", "capability", "revoked_at");

-- CreateIndex
CREATE UNIQUE INDEX "doctor_profiles_employee_id_key" ON "doctor_profiles"("employee_id");

-- CreateIndex
CREATE INDEX "doctor_profiles_org_status_idx" ON "doctor_profiles"("organization_id", "profile_status");

-- CreateIndex
CREATE INDEX "doctor_profiles_org_primary_branch_idx" ON "doctor_profiles"("organization_id", "primary_branch_id");

-- CreateIndex
CREATE INDEX "doctor_profiles_org_reg_expiry_idx" ON "doctor_profiles"("organization_id", "registration_expiry_date");

-- CreateIndex
CREATE UNIQUE INDEX "doctor_profiles_org_code_key" ON "doctor_profiles"("organization_id", "doctor_code");

-- CreateIndex
CREATE INDEX "doctor_profile_history_doc_time_idx" ON "doctor_profile_history"("doctor_id", "changed_at");

-- CreateIndex
CREATE INDEX "doctor_qualifications_doc_active_idx" ON "doctor_qualifications"("doctor_id", "archived_at");

-- CreateIndex
CREATE INDEX "doctor_registrations_lookup_idx" ON "doctor_registrations"("organization_id", "council", "registration_number");

-- CreateIndex
CREATE INDEX "doctor_registrations_doc_idx" ON "doctor_registrations"("doctor_id");

-- CreateIndex
CREATE INDEX "doctor_specs_org_status_idx" ON "doctor_specialisations"("organization_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "doctor_specs_org_code_key" ON "doctor_specialisations"("organization_id", "specialization_code");

-- CreateIndex
CREATE UNIQUE INDEX "doctor_specs_org_slug_key" ON "doctor_specialisations"("organization_id", "slug");

-- CreateIndex
CREATE INDEX "doctor_spec_assign_spec_idx" ON "doctor_specialisation_assignments"("specialisation_id");

-- CreateIndex
CREATE UNIQUE INDEX "doctor_spec_assign_doc_spec_key" ON "doctor_specialisation_assignments"("doctor_id", "specialisation_id");

-- CreateIndex
CREATE UNIQUE INDEX "doctor_professional_documents_storage_key_key" ON "doctor_professional_documents"("storage_key");

-- CreateIndex
CREATE INDEX "doctor_docs_org_doc_cat_latest_idx" ON "doctor_professional_documents"("organization_id", "doctor_id", "document_category", "is_latest_version");

-- CreateIndex
CREATE INDEX "doctor_docs_org_expiry_idx" ON "doctor_professional_documents"("organization_id", "expiry_date", "is_latest_version");

-- CreateIndex
CREATE INDEX "doctor_docs_group_version_idx" ON "doctor_professional_documents"("document_group_id", "document_version");

-- CreateIndex
CREATE INDEX "doctor_doc_access_logs_doc_idx" ON "doctor_document_access_logs"("document_id", "accessed_at");

-- CreateIndex
CREATE INDEX "doctor_branch_assign_lookup_idx" ON "doctor_branch_assignments"("organization_id", "doctor_id", "branch_id", "status");

-- CreateIndex
CREATE INDEX "doctor_branch_assign_branch_idx" ON "doctor_branch_assignments"("organization_id", "branch_id", "status");

-- CreateIndex
CREATE INDEX "doctor_branch_assign_hist_idx" ON "doctor_branch_assignment_history"("assignment_id", "changed_at");

-- CreateIndex
CREATE INDEX "consultation_types_org_status_idx" ON "consultation_types"("organization_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "consultation_types_org_code_key" ON "consultation_types"("organization_id", "consultation_type_code");

-- CreateIndex
CREATE INDEX "doctor_consult_types_doc_type_idx" ON "doctor_consultation_types"("doctor_id", "consultation_type_id");

-- CreateIndex
CREATE INDEX "doctor_fees_lookup_idx" ON "doctor_consultation_fees"("organization_id", "doctor_id", "branch_id", "consultation_type_id", "consultation_mode", "status");

-- CreateIndex
CREATE INDEX "doctor_fees_group_version_idx" ON "doctor_consultation_fees"("fee_group_id", "version");

-- CreateIndex
CREATE INDEX "doctor_followup_entitle_lookup_idx" ON "doctor_follow_up_entitlements"("organization_id", "patient_id", "doctor_id", "valid_until");

-- CreateIndex
CREATE UNIQUE INDEX "doctor_followup_entitle_enc_key" ON "doctor_follow_up_entitlements"("organization_id", "original_encounter_id");

-- CreateIndex
CREATE INDEX "doctor_schedules_doc_status_idx" ON "doctor_schedules"("organization_id", "doctor_id", "status", "effective_from");

-- CreateIndex
CREATE INDEX "doctor_schedules_branch_day_idx" ON "doctor_schedules"("organization_id", "branch_id", "status", "day_of_week");

-- CreateIndex
CREATE UNIQUE INDEX "doctor_schedule_versions_key" ON "doctor_schedule_versions"("schedule_id", "version");

-- CreateIndex
CREATE INDEX "doctor_schedule_breaks_sched_idx" ON "doctor_schedule_breaks"("schedule_id");

-- CreateIndex
CREATE INDEX "doctor_schedule_exceptions_sched_date_idx" ON "doctor_schedule_exceptions"("schedule_id", "exception_date");

-- CreateIndex
CREATE INDEX "doctor_avail_blocks_lookup_idx" ON "doctor_availability_blocks"("organization_id", "doctor_id", "is_active", "start_at", "end_at");

-- CreateIndex
CREATE INDEX "doctor_slots_doc_date_status_idx" ON "doctor_slots"("organization_id", "doctor_id", "business_date", "status");

-- CreateIndex
CREATE INDEX "doctor_slots_branch_date_status_idx" ON "doctor_slots"("organization_id", "branch_id", "business_date", "status");

-- CreateIndex
CREATE INDEX "doctor_slots_time_range_idx" ON "doctor_slots"("start_at", "end_at");

-- CreateIndex
CREATE UNIQUE INDEX "doctor_slot_holds_hold_token_key" ON "doctor_slot_holds"("hold_token");

-- CreateIndex
CREATE INDEX "doctor_slot_holds_slot_status_idx" ON "doctor_slot_holds"("slot_id", "status", "expires_at");

-- CreateIndex
CREATE INDEX "doctor_slot_holds_expiry_idx" ON "doctor_slot_holds"("status", "expires_at");

-- CreateIndex
CREATE INDEX "doctor_slot_history_slot_idx" ON "doctor_slot_history"("slot_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "doctor_queue_entries_appointment_ref_id_key" ON "doctor_queue_entries"("appointment_ref_id");

-- CreateIndex
CREATE INDEX "doctor_queue_doc_date_status_idx" ON "doctor_queue_entries"("organization_id", "doctor_id", "queue_date", "status");

-- CreateIndex
CREATE INDEX "doctor_queue_branch_date_status_idx" ON "doctor_queue_entries"("organization_id", "branch_id", "queue_date", "status");

-- CreateIndex
CREATE UNIQUE INDEX "clinical_encounters_appointment_id_key" ON "clinical_encounters"("appointment_id");

-- CreateIndex
CREATE INDEX "clinical_encounters_doc_date_idx" ON "clinical_encounters"("organization_id", "doctor_id", "consultation_date");

-- CreateIndex
CREATE INDEX "clinical_encounters_patient_date_idx" ON "clinical_encounters"("organization_id", "patient_id", "consultation_date");

-- CreateIndex
CREATE INDEX "clinical_encounters_branch_status_idx" ON "clinical_encounters"("organization_id", "branch_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "clinical_encounters_org_num_key" ON "clinical_encounters"("organization_id", "encounter_number");

-- CreateIndex
CREATE UNIQUE INDEX "clinical_encounter_versions_key" ON "clinical_encounter_versions"("encounter_id", "version");

-- CreateIndex
CREATE INDEX "clinical_complaints_enc_idx" ON "clinical_complaints"("encounter_id");

-- CreateIndex
CREATE UNIQUE INDEX "clinical_case_taking_encounter_id_key" ON "clinical_case_taking"("encounter_id");

-- CreateIndex
CREATE INDEX "clinical_vitals_enc_idx" ON "clinical_vitals"("encounter_id", "is_superseded");

-- CreateIndex
CREATE INDEX "clinical_vitals_patient_time_idx" ON "clinical_vitals"("patient_id", "measured_at");

-- CreateIndex
CREATE INDEX "clinical_examinations_enc_idx" ON "clinical_examinations"("encounter_id");

-- CreateIndex
CREATE INDEX "disease_masters_org_status_idx" ON "disease_masters"("organization_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "disease_masters_org_code_key" ON "disease_masters"("organization_id", "disease_code");

-- CreateIndex
CREATE INDEX "clinical_diagnoses_enc_idx" ON "clinical_diagnoses"("encounter_id");

-- CreateIndex
CREATE INDEX "clinical_diagnoses_patient_idx" ON "clinical_diagnoses"("patient_id", "diagnosis_date");

-- CreateIndex
CREATE UNIQUE INDEX "clinical_attachments_storage_key_key" ON "clinical_attachments"("storage_key");

-- CreateIndex
CREATE INDEX "clinical_attachments_patient_idx" ON "clinical_attachments"("organization_id", "patient_id");

-- CreateIndex
CREATE INDEX "clinical_attachments_enc_idx" ON "clinical_attachments"("encounter_id");

-- CreateIndex
CREATE UNIQUE INDEX "doctor_prescriptions_verification_code_key" ON "doctor_prescriptions"("verification_code");

-- CreateIndex
CREATE INDEX "doctor_prescriptions_doc_date_idx" ON "doctor_prescriptions"("organization_id", "doctor_id", "prescription_date");

-- CreateIndex
CREATE INDEX "doctor_prescriptions_patient_date_idx" ON "doctor_prescriptions"("organization_id", "patient_id", "prescription_date");

-- CreateIndex
CREATE INDEX "doctor_prescriptions_enc_idx" ON "doctor_prescriptions"("encounter_id");

-- CreateIndex
CREATE UNIQUE INDEX "doctor_prescriptions_org_num_key" ON "doctor_prescriptions"("organization_id", "prescription_number");

-- CreateIndex
CREATE INDEX "doctor_rx_items_rx_order_idx" ON "doctor_prescription_items"("prescription_id", "display_order");

-- CreateIndex
CREATE UNIQUE INDEX "doctor_rx_versions_key" ON "doctor_prescription_versions"("prescription_id", "version");

-- CreateIndex
CREATE INDEX "doctor_inv_reqs_doc_status_idx" ON "doctor_investigation_requests"("organization_id", "doctor_id", "status");

-- CreateIndex
CREATE INDEX "doctor_inv_reqs_patient_idx" ON "doctor_investigation_requests"("organization_id", "patient_id");

-- CreateIndex
CREATE UNIQUE INDEX "doctor_inv_reqs_org_num_key" ON "doctor_investigation_requests"("organization_id", "investigation_request_number");

-- CreateIndex
CREATE INDEX "doctor_inv_items_req_idx" ON "doctor_investigation_items"("request_id");

-- CreateIndex
CREATE INDEX "doctor_follow_ups_doc_date_idx" ON "doctor_follow_ups"("organization_id", "doctor_id", "recommended_date", "status");

-- CreateIndex
CREATE INDEX "doctor_follow_ups_patient_idx" ON "doctor_follow_ups"("organization_id", "patient_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "doctor_follow_ups_org_num_key" ON "doctor_follow_ups"("organization_id", "follow_up_number");

-- CreateIndex
CREATE INDEX "doctor_templates_org_type_idx" ON "doctor_clinical_templates"("organization_id", "template_type", "status");

-- CreateIndex
CREATE UNIQUE INDEX "doctor_templates_org_code_key" ON "doctor_clinical_templates"("organization_id", "template_code");

-- CreateIndex
CREATE UNIQUE INDEX "doctor_template_versions_key" ON "doctor_clinical_template_versions"("template_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "doctor_public_profiles_doctor_id_key" ON "doctor_public_profiles"("doctor_id");

-- CreateIndex
CREATE INDEX "doctor_public_profiles_pub_idx" ON "doctor_public_profiles"("organization_id", "publish_status", "display_priority");

-- CreateIndex
CREATE UNIQUE INDEX "doctor_public_profiles_org_slug_key" ON "doctor_public_profiles"("organization_id", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "doctor_domain_events_event_key_key" ON "doctor_domain_events"("event_key");

-- CreateIndex
CREATE INDEX "doctor_domain_events_status_idx" ON "doctor_domain_events"("organization_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "doctor_report_exports_org_date_idx" ON "doctor_report_export_logs"("organization_id", "exported_at");

-- AddForeignKey
ALTER TABLE "doctor_configurations" ADD CONSTRAINT "doctor_configurations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_configurations" ADD CONSTRAINT "doctor_configurations_erp_module_id_fkey" FOREIGN KEY ("erp_module_id") REFERENCES "erp_modules"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_permission_grants" ADD CONSTRAINT "doctor_permission_grants_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_permission_grants" ADD CONSTRAINT "doctor_permission_grants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_permission_grants" ADD CONSTRAINT "doctor_permission_grants_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_code_counters" ADD CONSTRAINT "doctor_code_counters_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clinical_encounter_counters" ADD CONSTRAINT "clinical_encounter_counters_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prescription_number_counters" ADD CONSTRAINT "prescription_number_counters_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "investigation_request_counters" ADD CONSTRAINT "investigation_request_counters_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follow_up_number_counters" ADD CONSTRAINT "follow_up_number_counters_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_profiles" ADD CONSTRAINT "doctor_profiles_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_profiles" ADD CONSTRAINT "doctor_profiles_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_profiles" ADD CONSTRAINT "doctor_profiles_primary_specialisation_id_fkey" FOREIGN KEY ("primary_specialisation_id") REFERENCES "doctor_specialisations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_profiles" ADD CONSTRAINT "doctor_profiles_primary_branch_id_fkey" FOREIGN KEY ("primary_branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_profile_history" ADD CONSTRAINT "doctor_profile_history_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctor_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_qualifications" ADD CONSTRAINT "doctor_qualifications_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctor_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_registrations" ADD CONSTRAINT "doctor_registrations_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctor_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_specialisations" ADD CONSTRAINT "doctor_specialisations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_specialisations" ADD CONSTRAINT "doctor_specialisations_parent_specialization_id_fkey" FOREIGN KEY ("parent_specialization_id") REFERENCES "doctor_specialisations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_specialisation_assignments" ADD CONSTRAINT "doctor_specialisation_assignments_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctor_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_specialisation_assignments" ADD CONSTRAINT "doctor_specialisation_assignments_specialisation_id_fkey" FOREIGN KEY ("specialisation_id") REFERENCES "doctor_specialisations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_professional_documents" ADD CONSTRAINT "doctor_professional_documents_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_professional_documents" ADD CONSTRAINT "doctor_professional_documents_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctor_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_document_access_logs" ADD CONSTRAINT "doctor_document_access_logs_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "doctor_professional_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_branch_assignments" ADD CONSTRAINT "doctor_branch_assignments_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_branch_assignments" ADD CONSTRAINT "doctor_branch_assignments_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctor_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_branch_assignments" ADD CONSTRAINT "doctor_branch_assignments_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_branch_assignment_history" ADD CONSTRAINT "doctor_branch_assignment_history_assignment_id_fkey" FOREIGN KEY ("assignment_id") REFERENCES "doctor_branch_assignments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consultation_types" ADD CONSTRAINT "consultation_types_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_consultation_types" ADD CONSTRAINT "doctor_consultation_types_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctor_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_consultation_types" ADD CONSTRAINT "doctor_consultation_types_consultation_type_id_fkey" FOREIGN KEY ("consultation_type_id") REFERENCES "consultation_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_consultation_fees" ADD CONSTRAINT "doctor_consultation_fees_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_consultation_fees" ADD CONSTRAINT "doctor_consultation_fees_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctor_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_consultation_fees" ADD CONSTRAINT "doctor_consultation_fees_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_consultation_fees" ADD CONSTRAINT "doctor_consultation_fees_consultation_type_id_fkey" FOREIGN KEY ("consultation_type_id") REFERENCES "consultation_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_follow_up_entitlements" ADD CONSTRAINT "doctor_follow_up_entitlements_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctor_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_schedules" ADD CONSTRAINT "doctor_schedules_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_schedules" ADD CONSTRAINT "doctor_schedules_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctor_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_schedules" ADD CONSTRAINT "doctor_schedules_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_schedules" ADD CONSTRAINT "doctor_schedules_consultation_type_id_fkey" FOREIGN KEY ("consultation_type_id") REFERENCES "consultation_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_schedule_versions" ADD CONSTRAINT "doctor_schedule_versions_schedule_id_fkey" FOREIGN KEY ("schedule_id") REFERENCES "doctor_schedules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_schedule_breaks" ADD CONSTRAINT "doctor_schedule_breaks_schedule_id_fkey" FOREIGN KEY ("schedule_id") REFERENCES "doctor_schedules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_schedule_exceptions" ADD CONSTRAINT "doctor_schedule_exceptions_schedule_id_fkey" FOREIGN KEY ("schedule_id") REFERENCES "doctor_schedules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_availability_blocks" ADD CONSTRAINT "doctor_availability_blocks_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_availability_blocks" ADD CONSTRAINT "doctor_availability_blocks_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctor_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_availability_blocks" ADD CONSTRAINT "doctor_availability_blocks_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_slots" ADD CONSTRAINT "doctor_slots_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_slots" ADD CONSTRAINT "doctor_slots_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctor_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_slots" ADD CONSTRAINT "doctor_slots_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_slots" ADD CONSTRAINT "doctor_slots_schedule_id_fkey" FOREIGN KEY ("schedule_id") REFERENCES "doctor_schedules"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_slots" ADD CONSTRAINT "doctor_slots_consultation_type_id_fkey" FOREIGN KEY ("consultation_type_id") REFERENCES "consultation_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_slot_holds" ADD CONSTRAINT "doctor_slot_holds_slot_id_fkey" FOREIGN KEY ("slot_id") REFERENCES "doctor_slots"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_slot_holds" ADD CONSTRAINT "doctor_slot_holds_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctor_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_slot_history" ADD CONSTRAINT "doctor_slot_history_slot_id_fkey" FOREIGN KEY ("slot_id") REFERENCES "doctor_slots"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_queue_entries" ADD CONSTRAINT "doctor_queue_entries_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_queue_entries" ADD CONSTRAINT "doctor_queue_entries_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctor_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clinical_encounters" ADD CONSTRAINT "clinical_encounters_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clinical_encounters" ADD CONSTRAINT "clinical_encounters_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clinical_encounters" ADD CONSTRAINT "clinical_encounters_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctor_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clinical_encounters" ADD CONSTRAINT "clinical_encounters_consultation_type_id_fkey" FOREIGN KEY ("consultation_type_id") REFERENCES "consultation_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clinical_encounter_versions" ADD CONSTRAINT "clinical_encounter_versions_encounter_id_fkey" FOREIGN KEY ("encounter_id") REFERENCES "clinical_encounters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clinical_complaints" ADD CONSTRAINT "clinical_complaints_encounter_id_fkey" FOREIGN KEY ("encounter_id") REFERENCES "clinical_encounters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clinical_case_taking" ADD CONSTRAINT "clinical_case_taking_encounter_id_fkey" FOREIGN KEY ("encounter_id") REFERENCES "clinical_encounters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clinical_vitals" ADD CONSTRAINT "clinical_vitals_encounter_id_fkey" FOREIGN KEY ("encounter_id") REFERENCES "clinical_encounters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clinical_examinations" ADD CONSTRAINT "clinical_examinations_encounter_id_fkey" FOREIGN KEY ("encounter_id") REFERENCES "clinical_encounters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disease_masters" ADD CONSTRAINT "disease_masters_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clinical_diagnoses" ADD CONSTRAINT "clinical_diagnoses_encounter_id_fkey" FOREIGN KEY ("encounter_id") REFERENCES "clinical_encounters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clinical_diagnoses" ADD CONSTRAINT "clinical_diagnoses_disease_master_id_fkey" FOREIGN KEY ("disease_master_id") REFERENCES "disease_masters"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clinical_attachments" ADD CONSTRAINT "clinical_attachments_encounter_id_fkey" FOREIGN KEY ("encounter_id") REFERENCES "clinical_encounters"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_prescriptions" ADD CONSTRAINT "doctor_prescriptions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_prescriptions" ADD CONSTRAINT "doctor_prescriptions_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_prescriptions" ADD CONSTRAINT "doctor_prescriptions_encounter_id_fkey" FOREIGN KEY ("encounter_id") REFERENCES "clinical_encounters"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_prescriptions" ADD CONSTRAINT "doctor_prescriptions_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctor_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_prescription_items" ADD CONSTRAINT "doctor_prescription_items_prescription_id_fkey" FOREIGN KEY ("prescription_id") REFERENCES "doctor_prescriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_prescription_versions" ADD CONSTRAINT "doctor_prescription_versions_prescription_id_fkey" FOREIGN KEY ("prescription_id") REFERENCES "doctor_prescriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_investigation_requests" ADD CONSTRAINT "doctor_investigation_requests_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_investigation_requests" ADD CONSTRAINT "doctor_investigation_requests_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_investigation_requests" ADD CONSTRAINT "doctor_investigation_requests_encounter_id_fkey" FOREIGN KEY ("encounter_id") REFERENCES "clinical_encounters"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_investigation_requests" ADD CONSTRAINT "doctor_investigation_requests_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctor_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_investigation_items" ADD CONSTRAINT "doctor_investigation_items_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "doctor_investigation_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_follow_ups" ADD CONSTRAINT "doctor_follow_ups_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_follow_ups" ADD CONSTRAINT "doctor_follow_ups_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_follow_ups" ADD CONSTRAINT "doctor_follow_ups_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctor_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_follow_ups" ADD CONSTRAINT "doctor_follow_ups_original_encounter_id_fkey" FOREIGN KEY ("original_encounter_id") REFERENCES "clinical_encounters"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_follow_ups" ADD CONSTRAINT "doctor_follow_ups_consultation_type_id_fkey" FOREIGN KEY ("consultation_type_id") REFERENCES "consultation_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_clinical_templates" ADD CONSTRAINT "doctor_clinical_templates_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_clinical_templates" ADD CONSTRAINT "doctor_clinical_templates_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_clinical_templates" ADD CONSTRAINT "doctor_clinical_templates_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctor_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_clinical_template_versions" ADD CONSTRAINT "doctor_clinical_template_versions_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "doctor_clinical_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_public_profiles" ADD CONSTRAINT "doctor_public_profiles_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_public_profiles" ADD CONSTRAINT "doctor_public_profiles_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctor_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_domain_events" ADD CONSTRAINT "doctor_domain_events_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_report_export_logs" ADD CONSTRAINT "doctor_report_export_logs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- ==============================================================================
-- DOCTOR MANAGEMENT MODULE — PostgreSQL Concurrency & Integrity Hardening
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Non-negative transaction-safe counters
ALTER TABLE "doctor_code_counters"
  ADD CONSTRAINT "doctor_code_counters_nonneg_chk" CHECK ("last_value" >= 0);

ALTER TABLE "clinical_encounter_counters"
  ADD CONSTRAINT "clinical_encounter_counters_nonneg_chk" CHECK ("last_value" >= 0);

ALTER TABLE "prescription_number_counters"
  ADD CONSTRAINT "prescription_number_counters_nonneg_chk" CHECK ("last_value" >= 0);

ALTER TABLE "investigation_request_counters"
  ADD CONSTRAINT "investigation_request_counters_nonneg_chk" CHECK ("last_value" >= 0);

ALTER TABLE "follow_up_number_counters"
  ADD CONSTRAINT "follow_up_number_counters_nonneg_chk" CHECK ("last_value" >= 0);

-- Permission grant invariants and active partial unique index
ALTER TABLE "doctor_permission_grants"
  ADD CONSTRAINT "doctor_perm_grants_write_implies_read_chk"
  CHECK (NOT "can_write" OR "can_read" OR "is_explicit_deny");

CREATE UNIQUE INDEX "doctor_perm_grants_active_unique_idx"
  ON "doctor_permission_grants" ("organization_id", "user_id", "branch_id", "capability")
  WHERE "revoked_at" IS NULL;

-- Case-insensitive normalized specialisation name uniqueness per org (active)
CREATE UNIQUE INDEX "doctor_specialisations_org_name_active_key"
  ON "doctor_specialisations" ("organization_id", LOWER(BTRIM("name")))
  WHERE "archived_at" IS NULL;

-- Case-insensitive normalized registration uniqueness per org+council+number
CREATE UNIQUE INDEX "doctor_registrations_org_council_num_key"
  ON "doctor_registrations" ("organization_id", LOWER(BTRIM("council")), LOWER(BTRIM("registration_number")));

-- Single active primary branch assignment per doctor
CREATE UNIQUE INDEX "doctor_branch_assignments_one_primary_active_idx"
  ON "doctor_branch_assignments" ("doctor_id")
  WHERE "is_primary_branch" = true AND "status" = 'ACTIVE';

-- Valid date ranges on doctor branch assignments
ALTER TABLE "doctor_branch_assignments"
  ADD CONSTRAINT "doctor_branch_assign_dates_chk"
  CHECK ("assignment_end_date" IS NULL OR "assignment_end_date" >= "assignment_start_date");

-- Fee integrity constraints
ALTER TABLE "doctor_consultation_fees"
  ADD CONSTRAINT "doctor_fees_nonneg_fee_chk" CHECK ("consultation_fee" >= 0),
  ADD CONSTRAINT "doctor_fees_nonneg_advance_chk" CHECK ("advance_payment_amount" >= 0),
  ADD CONSTRAINT "doctor_fees_positive_duration_chk" CHECK ("duration_minutes" > 0),
  ADD CONSTRAINT "doctor_fees_nonneg_buffers_chk" CHECK ("buffer_before_minutes" >= 0 AND "buffer_after_minutes" >= 0),
  ADD CONSTRAINT "doctor_fees_dates_chk" CHECK ("effective_to" IS NULL OR "effective_to" >= "effective_from");

-- Free follow-up entitlement non-overflow constraint
ALTER TABLE "doctor_follow_up_entitlements"
  ADD CONSTRAINT "doctor_followup_entitle_bounds_chk"
  CHECK ("total_free_allowed" >= 0 AND "free_consumed_count" >= 0 AND "free_consumed_count" <= "total_free_allowed");

-- Schedule invariants
ALTER TABLE "doctor_schedules"
  ADD CONSTRAINT "doctor_schedules_duration_chk" CHECK ("slot_duration_minutes" > 0),
  ADD CONSTRAINT "doctor_schedules_capacity_chk" CHECK ("max_patients" > 0 AND "walk_in_limit" >= 0 AND "online_booking_limit" >= 0),
  ADD CONSTRAINT "doctor_schedules_dates_chk" CHECK ("effective_to" IS NULL OR "effective_to" >= "effective_from");

-- Availability block range invariant
ALTER TABLE "doctor_availability_blocks"
  ADD CONSTRAINT "doctor_avail_blocks_range_chk" CHECK ("end_at" > "start_at");

-- Slot concurrency & double-booking database guarantees
ALTER TABLE "doctor_slots"
  ADD CONSTRAINT "doctor_slots_range_chk" CHECK ("end_at" > "start_at"),
  ADD CONSTRAINT "doctor_slots_capacity_chk" CHECK (
    "capacity" > 0
    AND "booked_count" >= 0
    AND "held_count" >= 0
    AND ("booked_count" + "held_count") <= "capacity"
  );

-- PostgreSQL GiST exclusion constraint: a doctor can NEVER have two overlapping non-expired/non-unavailable slots
ALTER TABLE "doctor_slots"
  ADD CONSTRAINT "doctor_slots_no_doctor_overlap_excl"
  EXCLUDE USING gist (
    "doctor_id" WITH =,
    tstzrange("start_at", "end_at", '[)') WITH &&
  )
  WHERE ("status" IN ('AVAILABLE', 'HELD', 'BOOKED', 'BLOCKED'));
