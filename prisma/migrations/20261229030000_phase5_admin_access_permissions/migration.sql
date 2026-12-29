-- Phase 5 Additive Migration: Admin Branch and Dynamic Module Permission Management
-- Preserves all Phase 1, Phase 2, Phase 3, and Phase 4 tables, records, indexes, and constraints.

-- AlterEnum: Add Phase 5 Admin access audit actions
ALTER TYPE "AuditAction" ADD VALUE 'ADMIN_ACCESS_ASSIGNED';
ALTER TYPE "AuditAction" ADD VALUE 'ADMIN_ACCESS_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'ADMIN_BRANCH_ACCESS_REVOKED';
ALTER TYPE "AuditAction" ADD VALUE 'ADMIN_MODULE_ACCESS_REVOKED';

-- AlterTable: Add optimistic concurrency version counter to admin_profiles
ALTER TABLE "admin_profiles"
    ADD COLUMN "access_version" INTEGER NOT NULL DEFAULT 1,
    ADD CONSTRAINT "admin_profiles_access_version_positive_chk" CHECK ("access_version" >= 1);

-- CreateTable: Normalized Admin-to-Branch assignments (soft-revocable for history)
CREATE TABLE "admin_branch_assignments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "admin_profile_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "assigned_by" UUID NOT NULL,
    "assigned_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "revoked_by" UUID,

    CONSTRAINT "admin_branch_assignments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "admin_branch_assignments_revocation_pair_chk" CHECK (
        ("revoked_at" IS NULL AND "revoked_by" IS NULL)
        OR ("revoked_at" IS NOT NULL)
    )
);

-- CreateTable: Normalized per-branch dynamic module permissions for an Admin
CREATE TABLE "admin_module_permissions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "admin_branch_assignment_id" UUID NOT NULL,
    "module_id" UUID NOT NULL,
    "can_read" BOOLEAN NOT NULL DEFAULT false,
    "can_write" BOOLEAN NOT NULL DEFAULT false,
    "assigned_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "admin_module_permissions_pkey" PRIMARY KEY ("id"),
    -- Enforce canWrite implies canRead at the database layer
    CONSTRAINT "admin_module_permissions_write_implies_read_chk" CHECK (NOT "can_write" OR "can_read")
);

-- CreateIndex: admin_branch_assignments
CREATE INDEX "admin_branch_assignments_org_id_idx" ON "admin_branch_assignments"("organization_id");
CREATE INDEX "admin_branch_assignments_admin_active_idx" ON "admin_branch_assignments"("admin_profile_id", "revoked_at");
CREATE INDEX "admin_branch_assignments_branch_active_idx" ON "admin_branch_assignments"("branch_id", "revoked_at");
CREATE INDEX "admin_branch_assignments_org_admin_active_idx" ON "admin_branch_assignments"("organization_id", "admin_profile_id", "revoked_at");

-- Prevent duplicate active branch assignments for the same Admin profile
CREATE UNIQUE INDEX "admin_branch_assignments_active_unique_idx"
    ON "admin_branch_assignments"("admin_profile_id", "branch_id")
    WHERE "revoked_at" IS NULL;

-- CreateIndex: admin_module_permissions
CREATE UNIQUE INDEX "admin_module_permissions_assignment_module_key"
    ON "admin_module_permissions"("admin_branch_assignment_id", "module_id");
CREATE INDEX "admin_module_permissions_org_id_idx" ON "admin_module_permissions"("organization_id");
CREATE INDEX "admin_module_permissions_assignment_id_idx" ON "admin_module_permissions"("admin_branch_assignment_id");
CREATE INDEX "admin_module_permissions_module_id_idx" ON "admin_module_permissions"("module_id");

-- AddForeignKey: admin_branch_assignments
ALTER TABLE "admin_branch_assignments" ADD CONSTRAINT "admin_branch_assignments_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "admin_branch_assignments" ADD CONSTRAINT "admin_branch_assignments_admin_profile_id_fkey"
    FOREIGN KEY ("admin_profile_id") REFERENCES "admin_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "admin_branch_assignments" ADD CONSTRAINT "admin_branch_assignments_branch_id_fkey"
    FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "admin_branch_assignments" ADD CONSTRAINT "admin_branch_assignments_assigned_by_fkey"
    FOREIGN KEY ("assigned_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "admin_branch_assignments" ADD CONSTRAINT "admin_branch_assignments_revoked_by_fkey"
    FOREIGN KEY ("revoked_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey: admin_module_permissions
ALTER TABLE "admin_module_permissions" ADD CONSTRAINT "admin_module_permissions_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "admin_module_permissions" ADD CONSTRAINT "admin_module_permissions_admin_branch_assignment_id_fkey"
    FOREIGN KEY ("admin_branch_assignment_id") REFERENCES "admin_branch_assignments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "admin_module_permissions" ADD CONSTRAINT "admin_module_permissions_module_id_fkey"
    FOREIGN KEY ("module_id") REFERENCES "erp_modules"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "admin_module_permissions" ADD CONSTRAINT "admin_module_permissions_assigned_by_fkey"
    FOREIGN KEY ("assigned_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "admin_module_permissions" ADD CONSTRAINT "admin_module_permissions_updated_by_fkey"
    FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Enforce cross-organization consistency at the database layer via triggers
CREATE OR REPLACE FUNCTION enforce_admin_branch_assignment_org_consistency()
RETURNS TRIGGER AS $$
DECLARE
    v_admin_org UUID;
    v_branch_org UUID;
BEGIN
    SELECT "organization_id" INTO v_admin_org FROM "admin_profiles" WHERE "id" = NEW."admin_profile_id";
    SELECT "organization_id" INTO v_branch_org FROM "branches" WHERE "id" = NEW."branch_id";

    IF v_admin_org IS NULL OR v_branch_org IS NULL THEN
        RAISE EXCEPTION 'Referenced admin_profile or branch does not exist';
    END IF;

    IF v_admin_org <> NEW."organization_id" OR v_branch_org <> NEW."organization_id" THEN
        RAISE EXCEPTION 'Cross-organization admin branch assignment is forbidden'
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_admin_branch_assignment_org_consistency
    BEFORE INSERT OR UPDATE ON "admin_branch_assignments"
    FOR EACH ROW EXECUTE FUNCTION enforce_admin_branch_assignment_org_consistency();

CREATE OR REPLACE FUNCTION enforce_admin_module_permission_org_consistency()
RETURNS TRIGGER AS $$
DECLARE
    v_assignment_org UUID;
    v_module_org UUID;
BEGIN
    SELECT "organization_id" INTO v_assignment_org FROM "admin_branch_assignments" WHERE "id" = NEW."admin_branch_assignment_id";
    SELECT "organization_id" INTO v_module_org FROM "erp_modules" WHERE "id" = NEW."module_id";

    IF v_assignment_org IS NULL OR v_module_org IS NULL THEN
        RAISE EXCEPTION 'Referenced admin_branch_assignment or erp_module does not exist';
    END IF;

    IF v_assignment_org <> NEW."organization_id" OR v_module_org <> NEW."organization_id" THEN
        RAISE EXCEPTION 'Cross-organization admin module permission is forbidden'
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_admin_module_permission_org_consistency
    BEFORE INSERT OR UPDATE ON "admin_module_permissions"
    FOR EACH ROW EXECUTE FUNCTION enforce_admin_module_permission_org_consistency();
