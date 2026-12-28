-- Phase 4 Additive Migration: Admin Management, Email Onboarding & First-Login Security
-- Preserves all Phase 1, Phase 2, and Phase 3 tables, records, indexes, and constraints.

-- AlterEnum: Add Phase 4 Admin Management & Onboarding audit actions
ALTER TYPE "AuditAction" ADD VALUE 'ADMIN_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'ADMIN_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'ADMIN_ACTIVATED';
ALTER TYPE "AuditAction" ADD VALUE 'ADMIN_DEACTIVATED';
ALTER TYPE "AuditAction" ADD VALUE 'ADMIN_INVITATION_SENT';
ALTER TYPE "AuditAction" ADD VALUE 'ADMIN_INVITATION_FAILED';
ALTER TYPE "AuditAction" ADD VALUE 'ADMIN_INVITATION_RESENT';
ALTER TYPE "AuditAction" ADD VALUE 'ADMIN_TEMPORARY_LOGIN_SUCCESS';
ALTER TYPE "AuditAction" ADD VALUE 'ADMIN_FIRST_PASSWORD_CHANGED';
ALTER TYPE "AuditAction" ADD VALUE 'ADMIN_DOCUMENT_VIEWED';
ALTER TYPE "AuditAction" ADD VALUE 'ADMIN_DOCUMENT_UPDATED';

-- CreateEnum: Invitation email delivery lifecycle
CREATE TYPE "EmailDeliveryStatus" AS ENUM ('PENDING', 'ACCEPTED', 'FAILED');

-- CreateTable: Per-organization transaction-safe admin code counter
CREATE TABLE "admin_code_counters" (
    "organization_id" UUID NOT NULL,
    "last_value" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "admin_code_counters_pkey" PRIMARY KEY ("organization_id"),
    CONSTRAINT "admin_code_counters_non_negative_chk" CHECK ("last_value" >= 0)
);

-- CreateTable: Admin profiles (1-to-1 with centralized users table)
CREATE TABLE "admin_profiles" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "admin_code" TEXT NOT NULL,
    "secondary_mobile" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "aadhaar_last_four" TEXT NOT NULL,
    "aadhaar_fingerprint" TEXT NOT NULL,
    "aadhaar_document_key" TEXT NOT NULL,
    "aadhaar_document_mime_type" TEXT NOT NULL,
    "aadhaar_document_size" INTEGER NOT NULL,
    "profile_photo_key" TEXT NOT NULL,
    "joining_date" DATE NOT NULL,
    "onboarding_completed_at" TIMESTAMPTZ(3),
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "admin_profiles_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "admin_profiles_aadhaar_last_four_chk" CHECK ("aadhaar_last_four" ~ '^[0-9]{4}$'),
    CONSTRAINT "admin_profiles_aadhaar_doc_size_positive_chk" CHECK ("aadhaar_document_size" > 0)
);

-- CreateTable: Admin invitations (never stores plaintext temporary passwords)
CREATE TABLE "admin_invitations" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "consumed_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "email_delivery_status" "EmailDeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "email_sent_at" TIMESTAMPTZ(3),
    "delivery_attempts" INTEGER NOT NULL DEFAULT 0,
    "sanitized_failure_reason" TEXT,

    CONSTRAINT "admin_invitations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "admin_invitations_delivery_attempts_non_negative_chk" CHECK ("delivery_attempts" >= 0)
);

-- CreateTable: Single-use restricted first-login password change challenge records
CREATE TABLE "first_login_challenges" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "invitation_id" UUID NOT NULL,
    "token_digest" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "consumed_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "first_login_challenges_pkey" PRIMARY KEY ("id")
);

-- CreateIndex: admin_profiles
CREATE UNIQUE INDEX "admin_profiles_user_id_key" ON "admin_profiles"("user_id");
CREATE UNIQUE INDEX "admin_profiles_aadhaar_document_key_key" ON "admin_profiles"("aadhaar_document_key");
CREATE UNIQUE INDEX "admin_profiles_profile_photo_key_key" ON "admin_profiles"("profile_photo_key");
CREATE UNIQUE INDEX "admin_profiles_org_code_key" ON "admin_profiles"("organization_id", "admin_code");
CREATE UNIQUE INDEX "admin_profiles_org_aadhaar_fp_key" ON "admin_profiles"("organization_id", "aadhaar_fingerprint");
CREATE INDEX "admin_profiles_organization_id_idx" ON "admin_profiles"("organization_id");
CREATE INDEX "admin_profiles_admin_code_idx" ON "admin_profiles"("admin_code");
CREATE INDEX "admin_profiles_onboarding_completed_idx" ON "admin_profiles"("onboarding_completed_at");
CREATE INDEX "admin_profiles_created_at_idx" ON "admin_profiles"("created_at");

-- CreateIndex: admin_invitations
CREATE INDEX "admin_invitations_user_created_idx" ON "admin_invitations"("user_id", "created_at");
CREATE INDEX "admin_invitations_org_delivery_idx" ON "admin_invitations"("organization_id", "email_delivery_status");
CREATE INDEX "admin_invitations_expires_at_idx" ON "admin_invitations"("expires_at");

-- Enforce at most one active (unconsumed, unrevoked) invitation per user at the database layer
CREATE UNIQUE INDEX "admin_invitations_one_active_per_user_idx"
    ON "admin_invitations"("user_id")
    WHERE "consumed_at" IS NULL AND "revoked_at" IS NULL;

-- CreateIndex: first_login_challenges
CREATE UNIQUE INDEX "first_login_challenges_token_digest_key" ON "first_login_challenges"("token_digest");
CREATE INDEX "first_login_challenges_user_state_idx" ON "first_login_challenges"("user_id", "revoked_at", "consumed_at");
CREATE INDEX "first_login_challenges_invitation_id_idx" ON "first_login_challenges"("invitation_id");
CREATE INDEX "first_login_challenges_expires_at_idx" ON "first_login_challenges"("expires_at");

-- AddForeignKey: admin_code_counters
ALTER TABLE "admin_code_counters" ADD CONSTRAINT "admin_code_counters_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey: admin_profiles
ALTER TABLE "admin_profiles" ADD CONSTRAINT "admin_profiles_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "admin_profiles" ADD CONSTRAINT "admin_profiles_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "admin_profiles" ADD CONSTRAINT "admin_profiles_created_by_fkey"
    FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "admin_profiles" ADD CONSTRAINT "admin_profiles_updated_by_fkey"
    FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey: admin_invitations
ALTER TABLE "admin_invitations" ADD CONSTRAINT "admin_invitations_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "admin_invitations" ADD CONSTRAINT "admin_invitations_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "admin_invitations" ADD CONSTRAINT "admin_invitations_created_by_fkey"
    FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey: first_login_challenges
ALTER TABLE "first_login_challenges" ADD CONSTRAINT "first_login_challenges_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "first_login_challenges" ADD CONSTRAINT "first_login_challenges_invitation_id_fkey"
    FOREIGN KEY ("invitation_id") REFERENCES "admin_invitations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
