-- Phase 2 Additive Migration: Dynamic Branch Management
-- Preserves all Phase 1 tables, records, indexes, and constraints.

-- AlterEnum: Add Branch Management audit actions
ALTER TYPE "AuditAction" ADD VALUE 'BRANCH_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'BRANCH_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'BRANCH_ACTIVATED';
ALTER TYPE "AuditAction" ADD VALUE 'BRANCH_DEACTIVATED';
ALTER TYPE "AuditAction" ADD VALUE 'BRANCH_DELETED';
ALTER TYPE "AuditAction" ADD VALUE 'BRANCH_RESTORED';
ALTER TYPE "AuditAction" ADD VALUE 'BRANCH_IMAGE_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'BRANCH_CERTIFICATION_UPLOADED';
ALTER TYPE "AuditAction" ADD VALUE 'BRANCH_CERTIFICATION_DELETED';

-- CreateTable: Per-organization transaction-safe branch code counter
CREATE TABLE "branch_code_counters" (
    "organization_id" UUID NOT NULL,
    "last_value" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "branch_code_counters_pkey" PRIMARY KEY ("organization_id"),
    CONSTRAINT "branch_code_counters_non_negative_chk" CHECK ("last_value" >= 0)
);

-- CreateTable: Branches
CREATE TABLE "branches" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_code" TEXT NOT NULL,
    "branch_name" TEXT NOT NULL,
    "branch_address" TEXT NOT NULL,
    "branch_mobile" TEXT NOT NULL,
    "branch_email" TEXT NOT NULL,
    "branch_image_key" TEXT NOT NULL,
    "branch_image_mime_type" TEXT NOT NULL,
    "branch_image_size" INTEGER NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "deleted_by" UUID,
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "branches_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "branches_branch_image_size_positive_chk" CHECK ("branch_image_size" > 0)
);

-- CreateTable: Branch Certifications
CREATE TABLE "branch_certifications" (
    "id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "original_file_name" TEXT NOT NULL,
    "file_key" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "file_size" INTEGER NOT NULL,
    "uploaded_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ(3),
    "deleted_by" UUID,

    CONSTRAINT "branch_certifications_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "branch_certifications_file_size_positive_chk" CHECK ("file_size" > 0)
);

-- CreateIndex
CREATE UNIQUE INDEX "branches_branch_image_key_key" ON "branches"("branch_image_key");

-- CreateIndex
CREATE INDEX "branches_organization_id_idx" ON "branches"("organization_id");

-- CreateIndex
CREATE INDEX "branches_branch_code_idx" ON "branches"("branch_code");

-- CreateIndex
CREATE INDEX "branches_branch_name_idx" ON "branches"("branch_name");

-- CreateIndex
CREATE INDEX "branches_is_active_idx" ON "branches"("is_active");

-- CreateIndex
CREATE INDEX "branches_deleted_at_idx" ON "branches"("deleted_at");

-- CreateIndex
CREATE INDEX "branches_created_at_idx" ON "branches"("created_at");

-- CreateIndex
CREATE INDEX "branches_org_deleted_active_idx" ON "branches"("organization_id", "deleted_at", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "branches_org_code_key" ON "branches"("organization_id", "branch_code");

-- CreateIndex: Enforce case-insensitive branch name uniqueness per organization among non-deleted branches
CREATE UNIQUE INDEX "branches_org_name_lower_active_idx"
    ON "branches" ("organization_id", LOWER(BTRIM("branch_name")))
    WHERE "deleted_at" IS NULL;

-- CreateIndex
CREATE UNIQUE INDEX "branch_certifications_file_key_key" ON "branch_certifications"("file_key");

-- CreateIndex
CREATE INDEX "branch_certifications_branch_id_idx" ON "branch_certifications"("branch_id");

-- CreateIndex
CREATE INDEX "branch_certifications_branch_deleted_idx" ON "branch_certifications"("branch_id", "deleted_at");

-- CreateIndex
CREATE INDEX "branch_certifications_deleted_at_idx" ON "branch_certifications"("deleted_at");

-- CreateIndex
CREATE INDEX "branch_certifications_created_at_idx" ON "branch_certifications"("created_at");

-- AddForeignKey
ALTER TABLE "branch_code_counters" ADD CONSTRAINT "branch_code_counters_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branches" ADD CONSTRAINT "branches_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branches" ADD CONSTRAINT "branches_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branches" ADD CONSTRAINT "branches_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branches" ADD CONSTRAINT "branches_deleted_by_fkey" FOREIGN KEY ("deleted_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branch_certifications" ADD CONSTRAINT "branch_certifications_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branch_certifications" ADD CONSTRAINT "branch_certifications_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branch_certifications" ADD CONSTRAINT "branch_certifications_deleted_by_fkey" FOREIGN KEY ("deleted_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
