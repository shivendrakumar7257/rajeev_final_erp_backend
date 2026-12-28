-- Phase 3 Additive Migration: Dynamic Module Management
-- Preserves all Phase 1 and Phase 2 tables, records, indexes, and constraints.

-- AlterEnum: Add Module Management audit action
ALTER TYPE "AuditAction" ADD VALUE 'MODULE_CREATED';

-- CreateTable: Organization-level dynamic ERP modules
CREATE TABLE "erp_modules" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "module_name" TEXT NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "erp_modules_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "erp_modules_organization_id_idx" ON "erp_modules"("organization_id");

-- CreateIndex
CREATE INDEX "erp_modules_created_at_idx" ON "erp_modules"("created_at");

-- CreateIndex: Enforce case-insensitive, whitespace-normalized module name uniqueness per organization
CREATE UNIQUE INDEX "erp_modules_org_name_normalized_key"
    ON "erp_modules" ("organization_id", LOWER(REGEXP_REPLACE(BTRIM("module_name"), '[[:space:]]+', ' ', 'g')));

-- AddForeignKey
ALTER TABLE "erp_modules" ADD CONSTRAINT "erp_modules_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "erp_modules" ADD CONSTRAINT "erp_modules_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
