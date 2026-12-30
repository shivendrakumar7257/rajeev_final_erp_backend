-- CreateEnum
CREATE TYPE "PatientCapability" AS ENUM ('PATIENT_REGISTER', 'PATIENT_READ', 'PATIENT_UPDATE', 'PATIENT_ARCHIVE', 'PATIENT_RESTORE', 'PATIENT_SEARCH', 'PATIENT_CONTACT_UPDATE', 'PATIENT_CONTACT_VERIFY', 'PATIENT_IDENTITY_VERIFY', 'PATIENT_BRANCH_ACCESS', 'PATIENT_FAMILY_MANAGE', 'PATIENT_GUARDIAN_MANAGE', 'PATIENT_DOCUMENT_UPLOAD', 'PATIENT_DOCUMENT_READ', 'PATIENT_DOCUMENT_VERIFY', 'PATIENT_DOCUMENT_ARCHIVE', 'PATIENT_MEDICAL_HISTORY_READ', 'PATIENT_MEDICAL_HISTORY_WRITE', 'PATIENT_ALLERGY_READ', 'PATIENT_ALLERGY_WRITE', 'PATIENT_CONSENT_CREATE', 'PATIENT_CONSENT_REVOKE', 'PATIENT_CONSENT_READ', 'PATIENT_TIMELINE_READ', 'PATIENT_ID_CARD_GENERATE', 'PATIENT_ID_CARD_REISSUE', 'PATIENT_DUPLICATE_REVIEW', 'PATIENT_MERGE_REQUEST', 'PATIENT_MERGE_APPROVE', 'PATIENT_IMPORT', 'PATIENT_EXPORT', 'PATIENT_REPORT_VIEW', 'PATIENT_REPORT_EXPORT', 'PATIENT_SENSITIVE_DATA_READ', 'PATIENT_AUDIT_READ');

-- CreateEnum
CREATE TYPE "PatientRegistrationSource" AS ENUM ('RECEPTION', 'WALK_IN', 'WEBSITE', 'PATIENT_PORTAL', 'PHONE_CALL', 'WHATSAPP', 'REFERRAL', 'ADMIN', 'IMPORT', 'OTHER');

-- CreateEnum
CREATE TYPE "PatientRegistrationType" AS ENUM ('QUICK', 'FULL', 'WALK_IN', 'PROVISIONAL', 'EMERGENCY', 'ONLINE', 'DEPENDENT', 'IMPORT');

-- CreateEnum
CREATE TYPE "PatientStatus" AS ENUM ('PROVISIONAL', 'ACTIVE', 'INACTIVE', 'ARCHIVED', 'MERGED', 'DECEASED');

-- CreateEnum
CREATE TYPE "PatientVerificationStatus" AS ENUM ('UNVERIFIED', 'PARTIALLY_VERIFIED', 'VERIFIED', 'REJECTED');

-- CreateEnum
CREATE TYPE "PatientGender" AS ENUM ('MALE', 'FEMALE', 'OTHER', 'PREFER_NOT_TO_SAY', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "PatientBloodGroup" AS ENUM ('A_POS', 'A_NEG', 'B_POS', 'B_NEG', 'AB_POS', 'AB_NEG', 'O_POS', 'O_NEG', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "PatientMaritalStatus" AS ENUM ('SINGLE', 'MARRIED', 'DIVORCED', 'WIDOWED', 'SEPARATED', 'OTHER', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "PatientCommunicationChannel" AS ENUM ('WHATSAPP', 'SMS', 'PHONE_CALL', 'EMAIL', 'NONE');

-- CreateEnum
CREATE TYPE "PatientContactType" AS ENUM ('MOBILE', 'ALTERNATE_MOBILE', 'WHATSAPP', 'EMAIL');

-- CreateEnum
CREATE TYPE "PatientContactStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "PatientAddressType" AS ENUM ('CURRENT', 'PERMANENT', 'HOME', 'OFFICE', 'OTHER');

-- CreateEnum
CREATE TYPE "PatientIdentifierType" AS ENUM ('AADHAAR', 'PAN', 'PASSPORT', 'DRIVING_LICENSE', 'VOTER_ID', 'ABHA_ID', 'INSURANCE_ID', 'LEGACY_UHID', 'EXTERNAL_PATIENT_ID', 'OTHER');

-- CreateEnum
CREATE TYPE "PatientVerificationPurpose" AS ENUM ('MOBILE_VERIFY', 'EMAIL_VERIFY', 'CONTACT_CHANGE', 'ONLINE_BOOKING', 'PORTAL_LINK');

-- CreateEnum
CREATE TYPE "PatientRelationshipType" AS ENUM ('FATHER', 'MOTHER', 'SON', 'DAUGHTER', 'SPOUSE', 'BROTHER', 'SISTER', 'GUARDIAN', 'DEPENDENT', 'OTHER');

-- CreateEnum
CREATE TYPE "PatientAuthorityType" AS ENUM ('MINOR_GUARDIAN', 'FAMILY_REPRESENTATIVE', 'CAREGIVER', 'APPOINTMENT_REPRESENTATIVE', 'BILLING_REPRESENTATIVE');

-- CreateEnum
CREATE TYPE "PatientRepresentativeScope" AS ENUM ('BOOK_APPOINTMENT', 'VIEW_APPOINTMENTS', 'CANCEL_APPOINTMENT', 'VIEW_INVOICES', 'MAKE_PAYMENT', 'VIEW_PRESCRIPTIONS', 'VIEW_LAB_REPORTS', 'VIEW_AUTHORIZED_MEDICAL_RECORDS');

-- CreateEnum
CREATE TYPE "PatientRepresentativeStatus" AS ENUM ('PENDING', 'ACTIVE', 'EXPIRED', 'REVOKED', 'REVIEW_REQUIRED');

-- CreateEnum
CREATE TYPE "PatientDocumentVisibility" AS ENUM ('ADMIN_ONLY', 'RECEPTION_ALLOWED', 'CLINICAL_TEAM', 'DOCTOR_ONLY', 'PATIENT_VISIBLE');

-- CreateEnum
CREATE TYPE "PatientHistoryCategory" AS ENUM ('PREVIOUS_CONDITION', 'CHRONIC_CONDITION', 'SURGICAL_HISTORY', 'HOSPITALIZATION', 'FAMILY_MEDICAL_HISTORY', 'CURRENT_MEDICATION', 'PREVIOUS_TREATMENT', 'LIFESTYLE', 'OTHER');

-- CreateEnum
CREATE TYPE "PatientHistorySource" AS ENUM ('PATIENT_REPORTED', 'STAFF_RECORDED', 'CLINICIAN_REVIEWED', 'ENCOUNTER_DERIVED', 'IMPORTED');

-- CreateEnum
CREATE TYPE "PatientHistoryStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'RESOLVED', 'ENTERED_IN_ERROR');

-- CreateEnum
CREATE TYPE "PatientAllergenType" AS ENUM ('MEDICATION', 'FOOD', 'ENVIRONMENTAL', 'OTHER');

-- CreateEnum
CREATE TYPE "PatientAllergySeverity" AS ENUM ('MILD', 'MODERATE', 'SEVERE', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "PatientAllergyState" AS ENUM ('KNOWN_ALLERGY', 'NO_KNOWN_ALLERGIES', 'INFORMATION_UNAVAILABLE', 'PENDING_VERIFICATION', 'ENTERED_IN_ERROR');

-- CreateEnum
CREATE TYPE "PatientConsentCategory" AS ENUM ('REGISTRATION_ACKNOWLEDGMENT', 'CLINICAL_TREATMENT', 'DATA_SHARING', 'ONLINE_CONSULTATION', 'FAMILY_REPRESENTATIVE', 'WHATSAPP_COMMUNICATION', 'EMAIL_COMMUNICATION', 'SMS_COMMUNICATION', 'CLINICAL_PHOTOGRAPHY', 'MARKETING_COMMUNICATION', 'PHOTO_PUBLICATION');

-- CreateEnum
CREATE TYPE "PatientConsentMethod" AS ENUM ('DIGITAL_SIGNATURE', 'PAPER_SIGNED', 'VERBAL_RECORDED', 'OTP_CONFIRMED', 'PORTAL_ACCEPTED', 'REPRESENTATIVE_SIGNED');

-- CreateEnum
CREATE TYPE "PatientConsentStatus" AS ENUM ('ACTIVE', 'WITHDRAWN', 'EXPIRED', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "PatientIdCardStatus" AS ENUM ('ACTIVE', 'REISSUED', 'REVOKED');

-- CreateEnum
CREATE TYPE "PatientDuplicateMatchType" AS ENUM ('EXACT_IDENTIFIER_MATCH', 'HIGH_CONFIDENCE_MATCH', 'POSSIBLE_MATCH', 'SHARED_CONTACT', 'NO_MATCH');

-- CreateEnum
CREATE TYPE "PatientDuplicateReviewStatus" AS ENUM ('PENDING', 'CONFIRMED_DUPLICATE', 'NOT_DUPLICATE', 'IGNORED', 'MERGED');

-- CreateEnum
CREATE TYPE "PatientMergeRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'EXECUTED', 'BLOCKED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PatientImportBatchStatus" AS ENUM ('PREVIEWED', 'CONFIRMING', 'COMPLETED', 'COMPLETED_WITH_ERRORS', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PatientImportRowStatus" AS ENUM ('VALID', 'INVALID', 'DUPLICATE_WARNING', 'IMPORTED', 'SKIPPED', 'FAILED');

-- CreateEnum
CREATE TYPE "PatientCareRelationshipStatus" AS ENUM ('ACTIVE', 'ENDED', 'REVOKED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_MODULE_CONFIGURED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_PERMISSION_ASSIGNED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_PERMISSION_REVOKED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_REGISTERED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_REGISTRATION_COMPLETED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_STATUS_CHANGED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_ARCHIVED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_RESTORED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_SENSITIVE_DATA_ACCESSED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_CONTACT_ADDED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_CONTACT_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_CONTACT_VERIFICATION_REQUESTED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_CONTACT_VERIFIED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_ADDRESS_ADDED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_ADDRESS_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_ADDRESS_ARCHIVED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_EMERGENCY_CONTACT_ADDED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_EMERGENCY_CONTACT_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_EMERGENCY_CONTACT_REMOVED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_BRANCH_LINKED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_FAMILY_RELATIONSHIP_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_FAMILY_RELATIONSHIP_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_FAMILY_RELATIONSHIP_REMOVED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_REPRESENTATIVE_GRANTED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_REPRESENTATIVE_REVOKED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_REPRESENTATIVE_ACCESSED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_DOCUMENT_UPLOADED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_DOCUMENT_DOWNLOADED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_DOCUMENT_VERIFIED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_DOCUMENT_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_DOCUMENT_ARCHIVED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_MEDICAL_HISTORY_ADDED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_MEDICAL_HISTORY_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_MEDICAL_HISTORY_REVIEWED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_ALLERGY_ADDED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_ALLERGY_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_ALLERGY_VERIFIED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_ALLERGY_ARCHIVED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_CONSENT_TEMPLATE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_CONSENT_TEMPLATE_PUBLISHED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_CONSENT_RECORDED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_CONSENT_WITHDRAWN';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_CONSENT_PDF_GENERATED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_ID_CARD_GENERATED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_ID_CARD_REISSUED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_ID_CARD_REVOKED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_DUPLICATE_REVIEWED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_MERGE_REQUESTED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_MERGE_APPROVED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_MERGE_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_MERGE_EXECUTED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_IMPORT_PREVIEWED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_IMPORT_CONFIRMED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_EXPORTED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_REPORT_EXPORTED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_CARE_RELATIONSHIP_GRANTED';
ALTER TYPE "AuditAction" ADD VALUE 'PATIENT_CARE_RELATIONSHIP_REVOKED';

-- CreateTable
CREATE TABLE "patient_configurations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "erp_module_id" UUID NOT NULL,
    "uhid_prefix" TEXT NOT NULL DEFAULT 'DRW',
    "uhid_padding" INTEGER NOT NULL DEFAULT 6,
    "uhid_use_year" BOOLEAN NOT NULL DEFAULT true,
    "default_timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "minor_age_threshold" INTEGER NOT NULL DEFAULT 18,
    "allow_provisional_emergency" BOOLEAN NOT NULL DEFAULT true,
    "allow_online_registration" BOOLEAN NOT NULL DEFAULT true,
    "require_duplicate_override" BOOLEAN NOT NULL DEFAULT true,
    "require_identity_doc_for_full" BOOLEAN NOT NULL DEFAULT false,
    "otp_expiry_seconds" INTEGER NOT NULL DEFAULT 300,
    "otp_max_attempts" INTEGER NOT NULL DEFAULT 5,
    "otp_cooldown_seconds" INTEGER NOT NULL DEFAULT 60,
    "card_primary_color" TEXT NOT NULL DEFAULT '#0F4C81',
    "card_secondary_color" TEXT NOT NULL DEFAULT '#1E88E5',
    "card_instructions" TEXT,
    "card_show_emergency_contact" BOOLEAN NOT NULL DEFAULT true,
    "public_card_verify_enabled" BOOLEAN NOT NULL DEFAULT false,
    "registration_sources_allowed" TEXT[] DEFAULT ARRAY['RECEPTION', 'WALK_IN', 'WEBSITE', 'PATIENT_PORTAL', 'PHONE_CALL', 'WHATSAPP', 'REFERRAL', 'ADMIN', 'IMPORT', 'OTHER']::TEXT[],
    "configured_by" UUID NOT NULL,
    "configured_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "patient_configurations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_permission_grants" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "capability" "PatientCapability" NOT NULL,
    "can_read" BOOLEAN NOT NULL DEFAULT false,
    "can_write" BOOLEAN NOT NULL DEFAULT false,
    "is_explicit_deny" BOOLEAN NOT NULL DEFAULT false,
    "granted_by" UUID NOT NULL,
    "updated_by" UUID,
    "revoked_at" TIMESTAMPTZ(3),
    "revoked_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "patient_permission_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_uhid_counters" (
    "organization_id" UUID NOT NULL,
    "year" INTEGER NOT NULL DEFAULT 0,
    "last_value" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "patient_uhid_counters_pkey" PRIMARY KEY ("organization_id","year")
);

-- CreateTable
CREATE TABLE "patients" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "uhid" TEXT NOT NULL,
    "patient_number" INTEGER NOT NULL,
    "registration_branch_id" UUID NOT NULL,
    "registration_source" "PatientRegistrationSource" NOT NULL DEFAULT 'RECEPTION',
    "registration_type" "PatientRegistrationType" NOT NULL DEFAULT 'FULL',
    "registration_date" DATE NOT NULL,
    "registered_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "title" TEXT,
    "first_name" TEXT NOT NULL,
    "middle_name" TEXT,
    "last_name" TEXT,
    "display_name" TEXT NOT NULL,
    "normalized_name" TEXT NOT NULL,
    "date_of_birth" DATE,
    "approximate_age" INTEGER,
    "age_recorded_at" DATE,
    "gender" "PatientGender" NOT NULL DEFAULT 'UNKNOWN',
    "blood_group" "PatientBloodGroup" NOT NULL DEFAULT 'UNKNOWN',
    "marital_status" "PatientMaritalStatus" NOT NULL DEFAULT 'UNKNOWN',
    "occupation" TEXT,
    "preferred_language" TEXT,
    "nationality" TEXT DEFAULT 'Indian',
    "photograph_storage_key" TEXT,
    "photograph_mime_type" TEXT,
    "mobile_number" TEXT,
    "normalized_mobile_number" TEXT,
    "alternate_mobile_number" TEXT,
    "whatsapp_number" TEXT,
    "email" TEXT,
    "normalized_email" TEXT,
    "preferred_communication_channel" "PatientCommunicationChannel" NOT NULL DEFAULT 'WHATSAPP',
    "communication_preferences" JSONB,
    "referral_source" TEXT,
    "referred_by" TEXT,
    "source_reference" TEXT,
    "website_identifier" TEXT,
    "import_reference" TEXT,
    "external_patient_id" TEXT,
    "duplicate_override_reason" TEXT,
    "portal_account_ref" TEXT,
    "patient_status" "PatientStatus" NOT NULL DEFAULT 'ACTIVE',
    "verification_status" "PatientVerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "deceased_at" TIMESTAMPTZ(3),
    "canonical_patient_id" UUID,
    "idempotency_key" TEXT,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "archived_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "patients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_status_history" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "previous_status" "PatientStatus",
    "new_status" "PatientStatus" NOT NULL,
    "reason" TEXT,
    "changed_by" UUID NOT NULL,
    "changed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "patient_status_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_identifiers" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "identifier_type" "PatientIdentifierType" NOT NULL,
    "encrypted_value" TEXT NOT NULL,
    "blind_index_hmac" TEXT NOT NULL,
    "masked_value" TEXT NOT NULL,
    "issuing_authority" TEXT,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "verification_status" "PatientVerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "verified_by" UUID,
    "verified_at" TIMESTAMPTZ(3),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archived_at" TIMESTAMPTZ(3),

    CONSTRAINT "patient_identifiers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_contacts" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "contact_type" "PatientContactType" NOT NULL,
    "contact_value" TEXT NOT NULL,
    "normalized_value" TEXT NOT NULL,
    "country_code" TEXT DEFAULT '+91',
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "is_verified" BOOLEAN NOT NULL DEFAULT false,
    "verified_at" TIMESTAMPTZ(3),
    "verification_method" TEXT,
    "is_whatsapp_enabled" BOOLEAN NOT NULL DEFAULT false,
    "belongs_to" TEXT DEFAULT 'SELF',
    "communication_consent" BOOLEAN NOT NULL DEFAULT false,
    "status" "PatientContactStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "patient_contacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_contact_history" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "contact_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "previous_value" TEXT,
    "new_value" TEXT,
    "reason" TEXT,
    "changed_by" UUID NOT NULL,
    "changed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "patient_contact_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_addresses" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "address_type" "PatientAddressType" NOT NULL DEFAULT 'CURRENT',
    "address_line_1" TEXT NOT NULL,
    "address_line_2" TEXT,
    "landmark" TEXT,
    "village" TEXT,
    "city" TEXT NOT NULL,
    "district" TEXT,
    "state" TEXT NOT NULL,
    "country" TEXT NOT NULL DEFAULT 'India',
    "postal_code" TEXT NOT NULL,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "is_permanent" BOOLEAN NOT NULL DEFAULT false,
    "is_communication_address" BOOLEAN NOT NULL DEFAULT false,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "archived_at" TIMESTAMPTZ(3),

    CONSTRAINT "patient_addresses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_address_history" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "address_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "changed_by" UUID NOT NULL,
    "changed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "patient_address_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_contact_verifications" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "patient_id" UUID,
    "contact_id" UUID,
    "channel" "PatientContactType" NOT NULL,
    "normalized_value" TEXT NOT NULL,
    "purpose" "PatientVerificationPurpose" NOT NULL,
    "challenge_id" TEXT NOT NULL,
    "otp_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 5,
    "cooldown_until" TIMESTAMPTZ(3) NOT NULL,
    "delivery_status" TEXT NOT NULL DEFAULT 'PENDING',
    "provider_ref" TEXT,
    "consumed_at" TIMESTAMPTZ(3),
    "invalidated_at" TIMESTAMPTZ(3),
    "requested_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "patient_contact_verifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_emergency_contacts" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "relationship" TEXT NOT NULL,
    "mobile" TEXT NOT NULL,
    "alternate_mobile" TEXT,
    "email" TEXT,
    "address" TEXT,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "remarks" TEXT,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "archived_at" TIMESTAMPTZ(3),

    CONSTRAINT "patient_emergency_contacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_branch_relationships" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "is_registration_branch" BOOLEAN NOT NULL DEFAULT false,
    "relationship_type" TEXT NOT NULL DEFAULT 'TREATMENT',
    "first_visited_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_visited_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "linked_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "patient_branch_relationships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_family_relationships" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "from_patient_id" UUID NOT NULL,
    "to_patient_id" UUID NOT NULL,
    "relationship_type" "PatientRelationshipType" NOT NULL,
    "shared_contact_ref" TEXT,
    "verification_status" "PatientVerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "remarks" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "removed_at" TIMESTAMPTZ(3),
    "removed_by" UUID,
    "removal_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "patient_family_relationships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_representatives" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "representative_patient_id" UUID,
    "representative_identity_reference" TEXT,
    "representative_name" TEXT NOT NULL,
    "relationship" TEXT NOT NULL,
    "contact_reference" TEXT,
    "authority_type" "PatientAuthorityType" NOT NULL,
    "valid_from" TIMESTAMPTZ(3) NOT NULL,
    "valid_until" TIMESTAMPTZ(3),
    "verification_status" "PatientVerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "proof_document_id" UUID,
    "consent_reference" TEXT,
    "approved_by" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "revoked_by" UUID,
    "revocation_reason" TEXT,
    "status" "PatientRepresentativeStatus" NOT NULL DEFAULT 'PENDING',
    "minor_transition_reviewed_at" TIMESTAMPTZ(3),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "patient_representatives_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_representative_grants" (
    "id" UUID NOT NULL,
    "representative_id" UUID NOT NULL,
    "scope" "PatientRepresentativeScope" NOT NULL,
    "is_granted" BOOLEAN NOT NULL DEFAULT true,
    "granted_by" UUID NOT NULL,
    "granted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ(3),
    "revoked_by" UUID,
    "revocation_reason" TEXT,

    CONSTRAINT "patient_representative_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_care_relationships" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "doctor_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "source_type" TEXT NOT NULL DEFAULT 'ASSIGNED',
    "source_ref_id" TEXT,
    "status" "PatientCareRelationshipStatus" NOT NULL DEFAULT 'ACTIVE',
    "valid_from" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "valid_until" TIMESTAMPTZ(3),
    "reason" TEXT,
    "granted_by" UUID NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "revoked_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "patient_care_relationships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_document_categories" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "default_visibility" "PatientDocumentVisibility" NOT NULL DEFAULT 'CLINICAL_TEAM',
    "requires_verification" BOOLEAN NOT NULL DEFAULT true,
    "tracks_expiry" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "patient_document_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_documents" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "document_name" TEXT NOT NULL,
    "document_number_masked" TEXT,
    "document_number_encrypted" TEXT,
    "issuing_authority" TEXT,
    "issue_date" DATE,
    "expiry_date" DATE,
    "current_version" INTEGER NOT NULL DEFAULT 1,
    "verification_status" "PatientVerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "rejection_reason" TEXT,
    "visibility_classification" "PatientDocumentVisibility" NOT NULL DEFAULT 'CLINICAL_TEAM',
    "uploaded_by" UUID NOT NULL,
    "verified_by" UUID,
    "verified_at" TIMESTAMPTZ(3),
    "archived_at" TIMESTAMPTZ(3),
    "archived_by" UUID,
    "archive_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "patient_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_document_versions" (
    "id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "version_number" INTEGER NOT NULL,
    "storage_key" TEXT NOT NULL,
    "original_file_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "file_size" INTEGER NOT NULL,
    "is_encrypted" BOOLEAN NOT NULL DEFAULT true,
    "checksum_sha256" TEXT NOT NULL,
    "verification_status" "PatientVerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "rejection_reason" TEXT,
    "uploaded_by" UUID NOT NULL,
    "verified_by" UUID,
    "verified_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "patient_document_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_document_access_logs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "version_number" INTEGER NOT NULL,
    "accessed_by" UUID NOT NULL,
    "access_type" TEXT NOT NULL,
    "ip_address" TEXT,
    "request_id" TEXT,
    "accessed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "patient_document_access_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_medical_histories" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "history_category" "PatientHistoryCategory" NOT NULL,
    "condition_name" TEXT NOT NULL,
    "description" TEXT,
    "onset_date" DATE,
    "end_date" DATE,
    "approximate_date_indicator" BOOLEAN NOT NULL DEFAULT false,
    "current_status" "PatientHistoryStatus" NOT NULL DEFAULT 'ACTIVE',
    "source" "PatientHistorySource" NOT NULL DEFAULT 'PATIENT_REPORTED',
    "reported_by" TEXT,
    "recorded_by" UUID NOT NULL,
    "reviewed_by" UUID,
    "reviewed_at" TIMESTAMPTZ(3),
    "verification_status" "PatientVerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "clinical_reference" TEXT,
    "is_sensitive" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "patient_medical_histories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_medical_history_versions" (
    "id" UUID NOT NULL,
    "history_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "reason" TEXT,
    "changed_by" UUID NOT NULL,
    "changed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "patient_medical_history_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_allergies" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "allergen_name" TEXT NOT NULL,
    "allergen_type" "PatientAllergenType" NOT NULL DEFAULT 'OTHER',
    "reaction_description" TEXT,
    "severity" "PatientAllergySeverity" NOT NULL DEFAULT 'UNKNOWN',
    "date_identified" DATE,
    "source" "PatientHistorySource" NOT NULL DEFAULT 'PATIENT_REPORTED',
    "allergy_state" "PatientAllergyState" NOT NULL DEFAULT 'PENDING_VERIFICATION',
    "verification_status" "PatientVerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "recorded_by" UUID NOT NULL,
    "reviewed_by" UUID,
    "reviewed_at" TIMESTAMPTZ(3),
    "clinical_notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "archive_reason" TEXT,
    "archived_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "patient_allergies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_allergy_versions" (
    "id" UUID NOT NULL,
    "allergy_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "reason" TEXT,
    "changed_by" UUID NOT NULL,
    "changed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "patient_allergy_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_consent_templates" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "template_code" TEXT NOT NULL,
    "category" "PatientConsentCategory" NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "current_version" INTEGER NOT NULL DEFAULT 1,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "patient_consent_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_consent_template_versions" (
    "id" UUID NOT NULL,
    "template_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "language" TEXT NOT NULL DEFAULT 'en',
    "purpose_text" TEXT NOT NULL,
    "body_text" TEXT NOT NULL,
    "is_published" BOOLEAN NOT NULL DEFAULT false,
    "published_at" TIMESTAMPTZ(3),
    "published_by" UUID,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "patient_consent_template_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_consents" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "branch_id" UUID,
    "consent_type" "PatientConsentCategory" NOT NULL,
    "consent_template_id" UUID,
    "template_version" INTEGER,
    "consent_purpose" TEXT NOT NULL,
    "consent_text_snapshot" TEXT NOT NULL,
    "language" TEXT NOT NULL DEFAULT 'en',
    "consent_method" "PatientConsentMethod" NOT NULL,
    "granted_by" TEXT NOT NULL,
    "representative_reference" TEXT,
    "granted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "valid_from" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "valid_until" TIMESTAMPTZ(3),
    "withdrawn_at" TIMESTAMPTZ(3),
    "withdrawn_by" UUID,
    "withdrawal_reason" TEXT,
    "supporting_document_id" UUID,
    "recorded_by" UUID NOT NULL,
    "status" "PatientConsentStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "patient_consents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_id_cards" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "card_number" TEXT NOT NULL,
    "card_version" INTEGER NOT NULL DEFAULT 1,
    "verification_hash" TEXT NOT NULL,
    "verification_hint" TEXT NOT NULL,
    "status" "PatientIdCardStatus" NOT NULL DEFAULT 'ACTIVE',
    "pdf_storage_key" TEXT,
    "issued_by" UUID NOT NULL,
    "issued_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3),
    "reissue_reason" TEXT,
    "revoked_at" TIMESTAMPTZ(3),
    "revoked_by" UUID,
    "revocation_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "patient_id_cards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_id_card_verifications" (
    "id" UUID NOT NULL,
    "card_id" UUID NOT NULL,
    "outcome" TEXT NOT NULL,
    "ip_address" TEXT,
    "verified_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "patient_id_card_verifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_duplicate_candidates" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "patient_a_id" UUID NOT NULL,
    "patient_b_id" UUID NOT NULL,
    "match_type" "PatientDuplicateMatchType" NOT NULL,
    "match_score" INTEGER NOT NULL,
    "match_reasons" JSONB NOT NULL,
    "review_status" "PatientDuplicateReviewStatus" NOT NULL DEFAULT 'PENDING',
    "reviewed_by" UUID,
    "reviewed_at" TIMESTAMPTZ(3),
    "resolution_notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "patient_duplicate_candidates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_merge_requests" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "source_patient_id" UUID NOT NULL,
    "target_patient_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "impact_preview" JSONB NOT NULL,
    "conflict_flags" JSONB NOT NULL,
    "status" "PatientMergeRequestStatus" NOT NULL DEFAULT 'PENDING',
    "requested_by" UUID NOT NULL,
    "requested_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewed_by" UUID,
    "reviewed_at" TIMESTAMPTZ(3),
    "review_notes" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "patient_merge_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_merge_executions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "merge_request_id" UUID NOT NULL,
    "source_uhid" TEXT NOT NULL,
    "target_uhid" TEXT NOT NULL,
    "moved_counts" JSONB NOT NULL,
    "preserved_notes" TEXT,
    "executed_by" UUID NOT NULL,
    "executed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "patient_merge_executions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_aliases" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "old_patient_id" UUID NOT NULL,
    "old_uhid" TEXT NOT NULL,
    "canonical_patient_id" UUID NOT NULL,
    "merge_execution_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "patient_aliases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_import_batches" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "file_name" TEXT NOT NULL,
    "file_type" TEXT NOT NULL,
    "idempotency_key" TEXT,
    "status" "PatientImportBatchStatus" NOT NULL DEFAULT 'PREVIEWED',
    "total_rows" INTEGER NOT NULL DEFAULT 0,
    "valid_rows" INTEGER NOT NULL DEFAULT 0,
    "invalid_rows" INTEGER NOT NULL DEFAULT 0,
    "duplicate_rows" INTEGER NOT NULL DEFAULT 0,
    "imported_rows" INTEGER NOT NULL DEFAULT 0,
    "skipped_rows" INTEGER NOT NULL DEFAULT 0,
    "failed_rows" INTEGER NOT NULL DEFAULT 0,
    "uploaded_by" UUID NOT NULL,
    "confirmed_by" UUID,
    "confirmed_at" TIMESTAMPTZ(3),
    "completed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "patient_import_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_import_rows" (
    "id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "row_number" INTEGER NOT NULL,
    "raw_data" JSONB NOT NULL,
    "normalized_data" JSONB,
    "status" "PatientImportRowStatus" NOT NULL,
    "errors" JSONB,
    "duplicate_matches" JSONB,
    "created_patient_id" UUID,
    "created_uhid" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "patient_import_rows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_domain_events" (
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

    CONSTRAINT "patient_domain_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_report_export_logs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "report_code" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "filters" JSONB NOT NULL DEFAULT '{}',
    "row_count" INTEGER NOT NULL DEFAULT 0,
    "exported_by" UUID NOT NULL,
    "exported_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "patient_report_export_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_booking_intents" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "doctor_id" UUID,
    "idempotency_key" TEXT NOT NULL,
    "website_id" TEXT,
    "contact_hash" TEXT NOT NULL,
    "verification_id" UUID,
    "verified_at" TIMESTAMPTZ(3),
    "patient_id" UUID,
    "booking_reference" TEXT,
    "status" TEXT NOT NULL DEFAULT 'INITIATED',
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "patient_booking_intents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "patient_configurations_organization_id_key" ON "patient_configurations"("organization_id");

-- CreateIndex
CREATE INDEX "patient_configurations_module_idx" ON "patient_configurations"("erp_module_id");

-- CreateIndex
CREATE INDEX "patient_perm_grants_org_user_branch_idx" ON "patient_permission_grants"("organization_id", "user_id", "branch_id", "revoked_at");

-- CreateIndex
CREATE INDEX "patient_perm_grants_user_cap_idx" ON "patient_permission_grants"("user_id", "capability", "revoked_at");

-- CreateIndex
CREATE INDEX "patients_org_status_reg_idx" ON "patients"("organization_id", "patient_status", "registered_at");

-- CreateIndex
CREATE INDEX "patients_org_norm_name_idx" ON "patients"("organization_id", "normalized_name");

-- CreateIndex
CREATE INDEX "patients_org_norm_mobile_idx" ON "patients"("organization_id", "normalized_mobile_number");

-- CreateIndex
CREATE INDEX "patients_org_norm_email_idx" ON "patients"("organization_id", "normalized_email");

-- CreateIndex
CREATE INDEX "patients_org_branch_date_idx" ON "patients"("organization_id", "registration_branch_id", "registration_date");

-- CreateIndex
CREATE INDEX "patients_org_source_date_idx" ON "patients"("organization_id", "registration_source", "registration_date");

-- CreateIndex
CREATE INDEX "patients_org_dob_idx" ON "patients"("organization_id", "date_of_birth");

-- CreateIndex
CREATE INDEX "patients_canonical_idx" ON "patients"("canonical_patient_id");

-- CreateIndex
CREATE UNIQUE INDEX "patients_org_uhid_key" ON "patients"("organization_id", "uhid");

-- CreateIndex
CREATE UNIQUE INDEX "patients_org_idempotency_key" ON "patients"("organization_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "patient_status_history_pat_idx" ON "patient_status_history"("patient_id", "changed_at");

-- CreateIndex
CREATE INDEX "patient_identifiers_lookup_idx" ON "patient_identifiers"("organization_id", "identifier_type", "blind_index_hmac");

-- CreateIndex
CREATE INDEX "patient_identifiers_patient_idx" ON "patient_identifiers"("patient_id");

-- CreateIndex
CREATE INDEX "patient_contacts_org_val_idx" ON "patient_contacts"("organization_id", "contact_type", "normalized_value");

-- CreateIndex
CREATE INDEX "patient_contacts_pat_type_idx" ON "patient_contacts"("patient_id", "contact_type", "status");

-- CreateIndex
CREATE INDEX "patient_contact_history_idx" ON "patient_contact_history"("contact_id", "changed_at");

-- CreateIndex
CREATE INDEX "patient_addresses_pat_active_idx" ON "patient_addresses"("patient_id", "archived_at");

-- CreateIndex
CREATE INDEX "patient_addresses_org_geo_idx" ON "patient_addresses"("organization_id", "city", "state");

-- CreateIndex
CREATE INDEX "patient_address_history_idx" ON "patient_address_history"("address_id", "changed_at");

-- CreateIndex
CREATE UNIQUE INDEX "patient_contact_verifications_challenge_id_key" ON "patient_contact_verifications"("challenge_id");

-- CreateIndex
CREATE INDEX "patient_verifications_lookup_idx" ON "patient_contact_verifications"("organization_id", "normalized_value", "purpose", "created_at");

-- CreateIndex
CREATE INDEX "patient_verifications_expiry_idx" ON "patient_contact_verifications"("expires_at", "consumed_at");

-- CreateIndex
CREATE INDEX "patient_emergency_contacts_pat_idx" ON "patient_emergency_contacts"("patient_id", "archived_at");

-- CreateIndex
CREATE INDEX "patient_branch_rel_org_branch_idx" ON "patient_branch_relationships"("organization_id", "branch_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "patient_branch_rel_pat_branch_key" ON "patient_branch_relationships"("patient_id", "branch_id");

-- CreateIndex
CREATE INDEX "patient_family_from_idx" ON "patient_family_relationships"("organization_id", "from_patient_id", "is_active");

-- CreateIndex
CREATE INDEX "patient_family_to_idx" ON "patient_family_relationships"("organization_id", "to_patient_id", "is_active");

-- CreateIndex
CREATE INDEX "patient_reps_pat_status_idx" ON "patient_representatives"("organization_id", "patient_id", "status");

-- CreateIndex
CREATE INDEX "patient_reps_actor_idx" ON "patient_representatives"("organization_id", "representative_patient_id", "status");

-- CreateIndex
CREATE INDEX "patient_reps_expiry_idx" ON "patient_representatives"("valid_until", "status");

-- CreateIndex
CREATE UNIQUE INDEX "patient_rep_grants_rep_scope_key" ON "patient_representative_grants"("representative_id", "scope");

-- CreateIndex
CREATE INDEX "patient_care_rel_lookup_idx" ON "patient_care_relationships"("organization_id", "doctor_id", "patient_id", "status");

-- CreateIndex
CREATE INDEX "patient_care_rel_patient_idx" ON "patient_care_relationships"("organization_id", "patient_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "patient_doc_categories_org_code_key" ON "patient_document_categories"("organization_id", "code");

-- CreateIndex
CREATE INDEX "patient_docs_org_pat_active_idx" ON "patient_documents"("organization_id", "patient_id", "archived_at");

-- CreateIndex
CREATE INDEX "patient_docs_org_expiry_idx" ON "patient_documents"("organization_id", "expiry_date", "archived_at");

-- CreateIndex
CREATE UNIQUE INDEX "patient_document_versions_storage_key_key" ON "patient_document_versions"("storage_key");

-- CreateIndex
CREATE UNIQUE INDEX "patient_doc_versions_doc_ver_key" ON "patient_document_versions"("document_id", "version_number");

-- CreateIndex
CREATE INDEX "patient_doc_access_logs_idx" ON "patient_document_access_logs"("document_id", "accessed_at");

-- CreateIndex
CREATE INDEX "patient_med_history_pat_idx" ON "patient_medical_histories"("organization_id", "patient_id", "current_status");

-- CreateIndex
CREATE UNIQUE INDEX "patient_med_hist_ver_key" ON "patient_medical_history_versions"("history_id", "version");

-- CreateIndex
CREATE INDEX "patient_allergies_pat_idx" ON "patient_allergies"("organization_id", "patient_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "patient_allergy_ver_key" ON "patient_allergy_versions"("allergy_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "patient_consent_tpl_org_code_key" ON "patient_consent_templates"("organization_id", "template_code");

-- CreateIndex
CREATE UNIQUE INDEX "patient_consent_tpl_ver_key" ON "patient_consent_template_versions"("template_id", "version");

-- CreateIndex
CREATE INDEX "patient_consents_lookup_idx" ON "patient_consents"("organization_id", "patient_id", "consent_type", "status");

-- CreateIndex
CREATE INDEX "patient_consents_expiry_idx" ON "patient_consents"("valid_until", "status");

-- CreateIndex
CREATE UNIQUE INDEX "patient_id_cards_card_number_key" ON "patient_id_cards"("card_number");

-- CreateIndex
CREATE UNIQUE INDEX "patient_id_cards_verification_hash_key" ON "patient_id_cards"("verification_hash");

-- CreateIndex
CREATE INDEX "patient_id_cards_pat_status_idx" ON "patient_id_cards"("organization_id", "patient_id", "status");

-- CreateIndex
CREATE INDEX "patient_id_card_verifications_idx" ON "patient_id_card_verifications"("card_id", "verified_at");

-- CreateIndex
CREATE INDEX "patient_dup_cand_status_idx" ON "patient_duplicate_candidates"("organization_id", "review_status");

-- CreateIndex
CREATE UNIQUE INDEX "patient_dup_cand_org_pair_key" ON "patient_duplicate_candidates"("organization_id", "patient_a_id", "patient_b_id");

-- CreateIndex
CREATE INDEX "patient_merge_reqs_org_status_idx" ON "patient_merge_requests"("organization_id", "status");

-- CreateIndex
CREATE INDEX "patient_merge_reqs_pair_idx" ON "patient_merge_requests"("source_patient_id", "target_patient_id");

-- CreateIndex
CREATE UNIQUE INDEX "patient_merge_executions_merge_request_id_key" ON "patient_merge_executions"("merge_request_id");

-- CreateIndex
CREATE UNIQUE INDEX "patient_aliases_old_patient_id_key" ON "patient_aliases"("old_patient_id");

-- CreateIndex
CREATE INDEX "patient_aliases_canonical_idx" ON "patient_aliases"("canonical_patient_id");

-- CreateIndex
CREATE UNIQUE INDEX "patient_aliases_org_uhid_key" ON "patient_aliases"("organization_id", "old_uhid");

-- CreateIndex
CREATE INDEX "patient_import_batches_org_status_idx" ON "patient_import_batches"("organization_id", "status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "patient_import_batches_org_idem_key" ON "patient_import_batches"("organization_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "patient_import_rows_batch_status_idx" ON "patient_import_rows"("batch_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "patient_import_rows_batch_num_key" ON "patient_import_rows"("batch_id", "row_number");

-- CreateIndex
CREATE UNIQUE INDEX "patient_domain_events_event_key_key" ON "patient_domain_events"("event_key");

-- CreateIndex
CREATE INDEX "patient_domain_events_status_idx" ON "patient_domain_events"("organization_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "patient_report_exports_org_date_idx" ON "patient_report_export_logs"("organization_id", "exported_at");

-- CreateIndex
CREATE INDEX "patient_booking_intents_status_idx" ON "patient_booking_intents"("organization_id", "status", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "patient_booking_intents_org_idem_key" ON "patient_booking_intents"("organization_id", "idempotency_key");

-- AddForeignKey
ALTER TABLE "patient_configurations" ADD CONSTRAINT "patient_configurations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_configurations" ADD CONSTRAINT "patient_configurations_erp_module_id_fkey" FOREIGN KEY ("erp_module_id") REFERENCES "erp_modules"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_permission_grants" ADD CONSTRAINT "patient_permission_grants_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_permission_grants" ADD CONSTRAINT "patient_permission_grants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_permission_grants" ADD CONSTRAINT "patient_permission_grants_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_uhid_counters" ADD CONSTRAINT "patient_uhid_counters_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patients" ADD CONSTRAINT "patients_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patients" ADD CONSTRAINT "patients_registration_branch_id_fkey" FOREIGN KEY ("registration_branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patients" ADD CONSTRAINT "patients_canonical_patient_id_fkey" FOREIGN KEY ("canonical_patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_status_history" ADD CONSTRAINT "patient_status_history_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_identifiers" ADD CONSTRAINT "patient_identifiers_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_contacts" ADD CONSTRAINT "patient_contacts_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_contact_history" ADD CONSTRAINT "patient_contact_history_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "patient_contacts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_addresses" ADD CONSTRAINT "patient_addresses_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_address_history" ADD CONSTRAINT "patient_address_history_address_id_fkey" FOREIGN KEY ("address_id") REFERENCES "patient_addresses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_contact_verifications" ADD CONSTRAINT "patient_contact_verifications_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_emergency_contacts" ADD CONSTRAINT "patient_emergency_contacts_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_branch_relationships" ADD CONSTRAINT "patient_branch_relationships_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_branch_relationships" ADD CONSTRAINT "patient_branch_relationships_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_family_relationships" ADD CONSTRAINT "patient_family_relationships_from_patient_id_fkey" FOREIGN KEY ("from_patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_family_relationships" ADD CONSTRAINT "patient_family_relationships_to_patient_id_fkey" FOREIGN KEY ("to_patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_representatives" ADD CONSTRAINT "patient_representatives_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_representatives" ADD CONSTRAINT "patient_representatives_representative_patient_id_fkey" FOREIGN KEY ("representative_patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_representative_grants" ADD CONSTRAINT "patient_representative_grants_representative_id_fkey" FOREIGN KEY ("representative_id") REFERENCES "patient_representatives"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_care_relationships" ADD CONSTRAINT "patient_care_relationships_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_care_relationships" ADD CONSTRAINT "patient_care_relationships_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_care_relationships" ADD CONSTRAINT "patient_care_relationships_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctor_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_care_relationships" ADD CONSTRAINT "patient_care_relationships_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_document_categories" ADD CONSTRAINT "patient_document_categories_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_documents" ADD CONSTRAINT "patient_documents_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_documents" ADD CONSTRAINT "patient_documents_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_documents" ADD CONSTRAINT "patient_documents_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "patient_document_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_document_versions" ADD CONSTRAINT "patient_document_versions_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "patient_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_document_access_logs" ADD CONSTRAINT "patient_document_access_logs_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "patient_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_medical_histories" ADD CONSTRAINT "patient_medical_histories_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_medical_history_versions" ADD CONSTRAINT "patient_medical_history_versions_history_id_fkey" FOREIGN KEY ("history_id") REFERENCES "patient_medical_histories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_allergies" ADD CONSTRAINT "patient_allergies_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_allergy_versions" ADD CONSTRAINT "patient_allergy_versions_allergy_id_fkey" FOREIGN KEY ("allergy_id") REFERENCES "patient_allergies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_consent_templates" ADD CONSTRAINT "patient_consent_templates_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_consent_template_versions" ADD CONSTRAINT "patient_consent_template_versions_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "patient_consent_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_consents" ADD CONSTRAINT "patient_consents_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_consents" ADD CONSTRAINT "patient_consents_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_consents" ADD CONSTRAINT "patient_consents_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_consents" ADD CONSTRAINT "patient_consents_consent_template_id_fkey" FOREIGN KEY ("consent_template_id") REFERENCES "patient_consent_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_id_cards" ADD CONSTRAINT "patient_id_cards_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_id_cards" ADD CONSTRAINT "patient_id_cards_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_id_card_verifications" ADD CONSTRAINT "patient_id_card_verifications_card_id_fkey" FOREIGN KEY ("card_id") REFERENCES "patient_id_cards"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_duplicate_candidates" ADD CONSTRAINT "patient_duplicate_candidates_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_duplicate_candidates" ADD CONSTRAINT "patient_duplicate_candidates_patient_a_id_fkey" FOREIGN KEY ("patient_a_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_duplicate_candidates" ADD CONSTRAINT "patient_duplicate_candidates_patient_b_id_fkey" FOREIGN KEY ("patient_b_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_merge_requests" ADD CONSTRAINT "patient_merge_requests_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_merge_requests" ADD CONSTRAINT "patient_merge_requests_source_patient_id_fkey" FOREIGN KEY ("source_patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_merge_requests" ADD CONSTRAINT "patient_merge_requests_target_patient_id_fkey" FOREIGN KEY ("target_patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_merge_executions" ADD CONSTRAINT "patient_merge_executions_merge_request_id_fkey" FOREIGN KEY ("merge_request_id") REFERENCES "patient_merge_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_aliases" ADD CONSTRAINT "patient_aliases_old_patient_id_fkey" FOREIGN KEY ("old_patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_aliases" ADD CONSTRAINT "patient_aliases_canonical_patient_id_fkey" FOREIGN KEY ("canonical_patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_aliases" ADD CONSTRAINT "patient_aliases_merge_execution_id_fkey" FOREIGN KEY ("merge_execution_id") REFERENCES "patient_merge_executions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_import_batches" ADD CONSTRAINT "patient_import_batches_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_import_rows" ADD CONSTRAINT "patient_import_rows_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "patient_import_batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_domain_events" ADD CONSTRAINT "patient_domain_events_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_report_export_logs" ADD CONSTRAINT "patient_report_export_logs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_booking_intents" ADD CONSTRAINT "patient_booking_intents_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_booking_intents" ADD CONSTRAINT "patient_booking_intents_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ==============================================================================
-- Phase 17 — Partial Unique Indexes & CHECK Constraints
-- ==============================================================================

-- Enforce at most one active primary contact per patient and contact_type
CREATE UNIQUE INDEX "patient_contacts_one_active_primary_idx"
  ON "patient_contacts" ("patient_id", "contact_type")
  WHERE "is_primary" = true AND "status" = 'ACTIVE';

-- Enforce at most one active primary address per patient
CREATE UNIQUE INDEX "patient_addresses_one_active_primary_idx"
  ON "patient_addresses" ("patient_id")
  WHERE "is_primary" = true AND "archived_at" IS NULL;

-- Enforce at most one active primary emergency contact per patient
CREATE UNIQUE INDEX "patient_emergency_contacts_one_primary_idx"
  ON "patient_emergency_contacts" ("patient_id")
  WHERE "is_primary" = true AND "archived_at" IS NULL;

-- Enforce at most one active family relationship in the same direction for the same type
CREATE UNIQUE INDEX "patient_family_one_active_pair_idx"
  ON "patient_family_relationships" ("organization_id", "from_patient_id", "to_patient_id", "relationship_type")
  WHERE "is_active" = true;

-- Enforce non-negative UHID counter & positive configuration bounds
ALTER TABLE "patient_uhid_counters" ADD CONSTRAINT "patient_uhid_counters_last_value_chk" CHECK ("last_value" >= 0);
ALTER TABLE "patient_configurations" ADD CONSTRAINT "patient_config_uhid_padding_chk" CHECK ("uhid_padding" >= 4 AND "uhid_padding" <= 12);
ALTER TABLE "patient_configurations" ADD CONSTRAINT "patient_config_minor_age_chk" CHECK ("minor_age_threshold" >= 1 AND "minor_age_threshold" <= 25);
ALTER TABLE "patient_configurations" ADD CONSTRAINT "patient_config_otp_expiry_chk" CHECK ("otp_expiry_seconds" >= 60 AND "otp_expiry_seconds" <= 1800);
ALTER TABLE "patient_configurations" ADD CONSTRAINT "patient_config_otp_attempts_chk" CHECK ("otp_max_attempts" >= 1 AND "otp_max_attempts" <= 10);

-- Prevent self-referencing family relationships, duplicates, merges, and canonical alias loops
ALTER TABLE "patient_family_relationships" ADD CONSTRAINT "patient_family_no_self_chk" CHECK ("from_patient_id" <> "to_patient_id");
ALTER TABLE "patient_duplicate_candidates" ADD CONSTRAINT "patient_dup_no_self_chk" CHECK ("patient_a_id" <> "patient_b_id");
ALTER TABLE "patient_merge_requests" ADD CONSTRAINT "patient_merge_no_self_chk" CHECK ("source_patient_id" <> "target_patient_id");
ALTER TABLE "patient_aliases" ADD CONSTRAINT "patient_alias_no_self_chk" CHECK ("old_patient_id" <> "canonical_patient_id");
ALTER TABLE "patients" ADD CONSTRAINT "patient_canonical_no_self_chk" CHECK ("canonical_patient_id" IS NULL OR "canonical_patient_id" <> "id");
ALTER TABLE "patients" ADD CONSTRAINT "patient_approx_age_chk" CHECK ("approximate_age" IS NULL OR ("approximate_age" >= 0 AND "approximate_age" <= 150));

-- Date validity checks
ALTER TABLE "patient_medical_histories" ADD CONSTRAINT "patient_med_hist_dates_chk" CHECK ("end_date" IS NULL OR "onset_date" IS NULL OR "end_date" >= "onset_date");
ALTER TABLE "patient_documents" ADD CONSTRAINT "patient_docs_dates_chk" CHECK ("expiry_date" IS NULL OR "issue_date" IS NULL OR "expiry_date" >= "issue_date");
ALTER TABLE "patient_representatives" ADD CONSTRAINT "patient_reps_dates_chk" CHECK ("valid_until" IS NULL OR "valid_until" >= "valid_from");
ALTER TABLE "patient_consents" ADD CONSTRAINT "patient_consents_dates_chk" CHECK ("valid_until" IS NULL OR "valid_until" >= "valid_from");
