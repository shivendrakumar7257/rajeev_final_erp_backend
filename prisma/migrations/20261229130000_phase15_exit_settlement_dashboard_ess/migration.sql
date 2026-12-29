-- CreateEnum
CREATE TYPE "ResignationStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'ACCEPTED', 'WITHDRAWAL_REQUESTED', 'WITHDRAWN', 'REJECTED', 'SERVING_NOTICE', 'CLEARANCE_PENDING', 'SETTLEMENT_PENDING', 'EXIT_COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ClearanceItemStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'WAIVED');

-- CreateEnum
CREATE TYPE "FinalSettlementStatus" AS ENUM ('DRAFT', 'CALCULATED', 'SUBMITTED', 'APPROVED', 'REJECTED', 'LOCKED', 'PARTIALLY_PAID', 'PAID', 'CANCELLED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'RESIGNATION_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'RESIGNATION_SUBMITTED';
ALTER TYPE "AuditAction" ADD VALUE 'RESIGNATION_WITHDRAWN';
ALTER TYPE "AuditAction" ADD VALUE 'RESIGNATION_APPROVED';
ALTER TYPE "AuditAction" ADD VALUE 'RESIGNATION_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE 'NOTICE_PERIOD_ADJUSTED';
ALTER TYPE "AuditAction" ADD VALUE 'EXIT_CLEARANCE_STARTED';
ALTER TYPE "AuditAction" ADD VALUE 'EXIT_CLEARANCE_APPROVED';
ALTER TYPE "AuditAction" ADD VALUE 'EXIT_CLEARANCE_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE 'EXIT_INTERVIEW_RECORDED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_EXIT_COMPLETED';
ALTER TYPE "AuditAction" ADD VALUE 'EXIT_DOCUMENT_GENERATED';
ALTER TYPE "AuditAction" ADD VALUE 'FINAL_SETTLEMENT_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'FINAL_SETTLEMENT_CALCULATED';
ALTER TYPE "AuditAction" ADD VALUE 'FINAL_SETTLEMENT_SUBMITTED';
ALTER TYPE "AuditAction" ADD VALUE 'FINAL_SETTLEMENT_APPROVED';
ALTER TYPE "AuditAction" ADD VALUE 'FINAL_SETTLEMENT_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE 'FINAL_SETTLEMENT_LOCKED';
ALTER TYPE "AuditAction" ADD VALUE 'FINAL_SETTLEMENT_PAYMENT_RECORDED';
ALTER TYPE "AuditAction" ADD VALUE 'FINAL_SETTLEMENT_PAYMENT_REVERSED';
ALTER TYPE "AuditAction" ADD VALUE 'HR_REPORT_EXPORTED';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "HrmsCapability" ADD VALUE 'HR_RESIGNATION';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_EXIT_APPROVAL';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_EXIT_CLEARANCE';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_EXIT_INTERVIEW';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_FINAL_SETTLEMENT';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_FINAL_SETTLEMENT_APPROVAL';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_RELIEVING_LETTER';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_ANALYTICS';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_REPORT_EXPORT';

-- CreateTable
CREATE TABLE "employee_resignations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "department_id" UUID,
    "reporting_manager_id" UUID,
    "resignation_date" DATE NOT NULL,
    "preferred_lwd" DATE NOT NULL,
    "expected_lwd" DATE NOT NULL,
    "revised_lwd" DATE,
    "applicable_notice_days" INTEGER NOT NULL DEFAULT 30,
    "reason" TEXT NOT NULL,
    "remarks" TEXT,
    "handover_details" TEXT,
    "letter_storage_key" TEXT,
    "status" "ResignationStatus" NOT NULL DEFAULT 'DRAFT',
    "submitted_at" TIMESTAMPTZ(3),
    "withdrawn_at" TIMESTAMPTZ(3),
    "rejection_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "employee_resignations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "resignation_approvals" (
    "id" UUID NOT NULL,
    "resignation_id" UUID NOT NULL,
    "approver_id" UUID NOT NULL,
    "approver_role" TEXT NOT NULL,
    "decision" TEXT NOT NULL,
    "remarks" TEXT,
    "decided_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "resignation_approvals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notice_period_adjustments" (
    "id" UUID NOT NULL,
    "resignation_id" UUID NOT NULL,
    "adjustment_type" TEXT NOT NULL,
    "previous_days" INTEGER NOT NULL,
    "new_days" INTEGER NOT NULL,
    "previous_lwd" DATE NOT NULL,
    "new_lwd" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "approved_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notice_period_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_separations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "resignation_id" UUID,
    "employee_profile_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "separation_type" TEXT NOT NULL DEFAULT 'RESIGNATION',
    "last_working_date" DATE NOT NULL,
    "status" "ResignationStatus" NOT NULL DEFAULT 'CLEARANCE_PENDING',
    "completed_at" TIMESTAMPTZ(3),
    "completed_by" UUID,
    "access_revoked_at" TIMESTAMPTZ(3),
    "id_cards_revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "employee_separations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exit_interviews" (
    "id" UUID NOT NULL,
    "separation_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "interviewer_id" UUID NOT NULL,
    "interview_date" DATE NOT NULL,
    "reason_category" TEXT,
    "feedback_summary" TEXT NOT NULL,
    "would_rejoin" BOOLEAN,
    "recorded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "exit_interviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exit_clearances" (
    "id" UUID NOT NULL,
    "separation_id" UUID NOT NULL,
    "detected_issues" JSONB NOT NULL DEFAULT '{}',
    "started_by" UUID NOT NULL,
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(3),

    CONSTRAINT "exit_clearances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exit_clearance_items" (
    "id" UUID NOT NULL,
    "clearance_id" UUID NOT NULL,
    "department_label" TEXT NOT NULL,
    "item_title" TEXT NOT NULL,
    "assigned_officer_id" UUID,
    "status" "ClearanceItemStatus" NOT NULL DEFAULT 'PENDING',
    "detected_count" INTEGER NOT NULL DEFAULT 0,
    "remarks" TEXT,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "exit_clearance_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exit_documents" (
    "id" UUID NOT NULL,
    "separation_id" UUID NOT NULL,
    "document_type" TEXT NOT NULL,
    "reference_number" TEXT NOT NULL,
    "storage_key" TEXT NOT NULL,
    "generated_by" UUID NOT NULL,
    "generated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "exit_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "final_settlements" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "separation_id" UUID,
    "employee_profile_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "settlement_number" TEXT NOT NULL,
    "current_version" INTEGER NOT NULL DEFAULT 1,
    "total_earnings" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total_recoveries" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "net_payable" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "paid_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "outstanding_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "status" "FinalSettlementStatus" NOT NULL DEFAULT 'DRAFT',
    "locked_at" TIMESTAMPTZ(3),
    "locked_by" UUID,
    "approved_by" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "acknowledged_at" TIMESTAMPTZ(3),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "final_settlements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "final_settlement_versions" (
    "id" UUID NOT NULL,
    "settlement_id" UUID NOT NULL,
    "version_number" INTEGER NOT NULL,
    "total_earnings" DECIMAL(14,2) NOT NULL,
    "total_recoveries" DECIMAL(14,2) NOT NULL,
    "net_payable" DECIMAL(14,2) NOT NULL,
    "breakdown" JSONB NOT NULL DEFAULT '{}',
    "calculated_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "final_settlement_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "final_settlement_components" (
    "id" UUID NOT NULL,
    "settlement_id" UUID NOT NULL,
    "component_type" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "source_type" TEXT,
    "source_id" TEXT,
    "is_authorized" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT,

    CONSTRAINT "final_settlement_components_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "final_settlement_input_snapshots" (
    "id" UUID NOT NULL,
    "settlement_id" UUID NOT NULL,
    "snapshot_data" JSONB NOT NULL,
    "captured_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "final_settlement_input_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "final_settlement_adjustments" (
    "id" UUID NOT NULL,
    "settlement_id" UUID NOT NULL,
    "adjustment_type" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "final_settlement_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "final_settlement_approvals" (
    "id" UUID NOT NULL,
    "settlement_id" UUID NOT NULL,
    "approver_id" UUID NOT NULL,
    "decision" TEXT NOT NULL,
    "remarks" TEXT,
    "decided_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "final_settlement_approvals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "final_settlement_payments" (
    "id" UUID NOT NULL,
    "settlement_id" UUID NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "payment_mode" TEXT NOT NULL,
    "payment_reference" TEXT NOT NULL,
    "payment_date" DATE NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RECORDED',
    "reversed_reason" TEXT,
    "reversed_by" UUID,
    "reversed_at" TIMESTAMPTZ(3),
    "recorded_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "final_settlement_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "final_settlement_history" (
    "id" UUID NOT NULL,
    "settlement_id" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "from_status" TEXT,
    "to_status" TEXT,
    "remarks" TEXT,
    "actor_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "final_settlement_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "final_settlement_documents" (
    "id" UUID NOT NULL,
    "settlement_id" UUID NOT NULL,
    "storage_key" TEXT NOT NULL,
    "generated_by" UUID NOT NULL,
    "generated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "final_settlement_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr_notifications" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'GENERAL',
    "reference_type" TEXT,
    "reference_id" UUID,
    "read_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "hr_notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr_report_export_logs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "report_code" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "filters" JSONB NOT NULL DEFAULT '{}',
    "row_count" INTEGER NOT NULL DEFAULT 0,
    "exported_by" UUID NOT NULL,
    "exported_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "hr_report_export_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "emp_resign_org_status_idx" ON "employee_resignations"("organization_id", "status");

-- CreateIndex
CREATE INDEX "emp_resign_emp_idx" ON "employee_resignations"("employee_profile_id");

-- CreateIndex
CREATE UNIQUE INDEX "employee_separations_resignation_id_key" ON "employee_separations"("resignation_id");

-- CreateIndex
CREATE INDEX "emp_sep_org_emp_idx" ON "employee_separations"("organization_id", "employee_profile_id");

-- CreateIndex
CREATE UNIQUE INDEX "exit_interviews_separation_id_key" ON "exit_interviews"("separation_id");

-- CreateIndex
CREATE UNIQUE INDEX "exit_clearances_separation_id_key" ON "exit_clearances"("separation_id");

-- CreateIndex
CREATE INDEX "exit_clr_items_clr_idx" ON "exit_clearance_items"("clearance_id");

-- CreateIndex
CREATE UNIQUE INDEX "exit_documents_storage_key_key" ON "exit_documents"("storage_key");

-- CreateIndex
CREATE UNIQUE INDEX "final_settlements_separation_id_key" ON "final_settlements"("separation_id");

-- CreateIndex
CREATE INDEX "fnf_settlements_org_emp_status_idx" ON "final_settlements"("organization_id", "employee_profile_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "fnf_settlements_org_num_key" ON "final_settlements"("organization_id", "settlement_number");

-- CreateIndex
CREATE UNIQUE INDEX "fnf_versions_set_num_key" ON "final_settlement_versions"("settlement_id", "version_number");

-- CreateIndex
CREATE INDEX "fnf_comps_set_idx" ON "final_settlement_components"("settlement_id");

-- CreateIndex
CREATE UNIQUE INDEX "final_settlement_payments_idempotency_key_key" ON "final_settlement_payments"("idempotency_key");

-- CreateIndex
CREATE INDEX "fnf_payments_set_idx" ON "final_settlement_payments"("settlement_id");

-- CreateIndex
CREATE UNIQUE INDEX "final_settlement_documents_storage_key_key" ON "final_settlement_documents"("storage_key");

-- CreateIndex
CREATE INDEX "hr_notifications_user_read_idx" ON "hr_notifications"("user_id", "read_at", "created_at");

-- CreateIndex
CREATE INDEX "hr_report_exports_org_date_idx" ON "hr_report_export_logs"("organization_id", "exported_at");

-- AddForeignKey
ALTER TABLE "employee_resignations" ADD CONSTRAINT "employee_resignations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resignation_approvals" ADD CONSTRAINT "resignation_approvals_resignation_id_fkey" FOREIGN KEY ("resignation_id") REFERENCES "employee_resignations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notice_period_adjustments" ADD CONSTRAINT "notice_period_adjustments_resignation_id_fkey" FOREIGN KEY ("resignation_id") REFERENCES "employee_resignations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_separations" ADD CONSTRAINT "employee_separations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_separations" ADD CONSTRAINT "employee_separations_resignation_id_fkey" FOREIGN KEY ("resignation_id") REFERENCES "employee_resignations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exit_interviews" ADD CONSTRAINT "exit_interviews_separation_id_fkey" FOREIGN KEY ("separation_id") REFERENCES "employee_separations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exit_clearances" ADD CONSTRAINT "exit_clearances_separation_id_fkey" FOREIGN KEY ("separation_id") REFERENCES "employee_separations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exit_clearance_items" ADD CONSTRAINT "exit_clearance_items_clearance_id_fkey" FOREIGN KEY ("clearance_id") REFERENCES "exit_clearances"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exit_documents" ADD CONSTRAINT "exit_documents_separation_id_fkey" FOREIGN KEY ("separation_id") REFERENCES "employee_separations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "final_settlements" ADD CONSTRAINT "final_settlements_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "final_settlements" ADD CONSTRAINT "final_settlements_separation_id_fkey" FOREIGN KEY ("separation_id") REFERENCES "employee_separations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "final_settlement_versions" ADD CONSTRAINT "final_settlement_versions_settlement_id_fkey" FOREIGN KEY ("settlement_id") REFERENCES "final_settlements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "final_settlement_components" ADD CONSTRAINT "final_settlement_components_settlement_id_fkey" FOREIGN KEY ("settlement_id") REFERENCES "final_settlements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "final_settlement_input_snapshots" ADD CONSTRAINT "final_settlement_input_snapshots_settlement_id_fkey" FOREIGN KEY ("settlement_id") REFERENCES "final_settlements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "final_settlement_adjustments" ADD CONSTRAINT "final_settlement_adjustments_settlement_id_fkey" FOREIGN KEY ("settlement_id") REFERENCES "final_settlements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "final_settlement_approvals" ADD CONSTRAINT "final_settlement_approvals_settlement_id_fkey" FOREIGN KEY ("settlement_id") REFERENCES "final_settlements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "final_settlement_payments" ADD CONSTRAINT "final_settlement_payments_settlement_id_fkey" FOREIGN KEY ("settlement_id") REFERENCES "final_settlements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "final_settlement_history" ADD CONSTRAINT "final_settlement_history_settlement_id_fkey" FOREIGN KEY ("settlement_id") REFERENCES "final_settlements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "final_settlement_documents" ADD CONSTRAINT "final_settlement_documents_settlement_id_fkey" FOREIGN KEY ("settlement_id") REFERENCES "final_settlements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr_notifications" ADD CONSTRAINT "hr_notifications_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr_report_export_logs" ADD CONSTRAINT "hr_report_export_logs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

