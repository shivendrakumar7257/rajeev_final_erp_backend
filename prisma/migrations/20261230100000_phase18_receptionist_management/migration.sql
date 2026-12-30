-- CreateEnum
CREATE TYPE "ReceptionCapability" AS ENUM ('RECEPTION_DASHBOARD_READ', 'RECEPTION_PATIENT_SEARCH', 'RECEPTION_PATIENT_REGISTER', 'RECEPTION_PATIENT_UPDATE', 'RECEPTION_PATIENT_CONTACT_VERIFY', 'RECEPTION_PATIENT_CARD_GENERATE', 'RECEPTION_DOCTOR_DIRECTORY_READ', 'RECEPTION_DOCTOR_AVAILABILITY_READ', 'RECEPTION_APPOINTMENT_CREATE', 'RECEPTION_APPOINTMENT_READ', 'RECEPTION_APPOINTMENT_CONFIRM', 'RECEPTION_APPOINTMENT_RESCHEDULE', 'RECEPTION_APPOINTMENT_CANCEL', 'RECEPTION_APPOINTMENT_CHECKIN', 'RECEPTION_TOKEN_GENERATE', 'RECEPTION_QUEUE_MANAGE', 'RECEPTION_PATIENT_RECALL', 'RECEPTION_PRIORITY_REQUEST', 'RECEPTION_DOCTOR_REASSIGN', 'RECEPTION_FEE_VIEW', 'RECEPTION_PAYMENT_COLLECT', 'RECEPTION_PAYMENT_HISTORY_READ', 'RECEPTION_RECEIPT_PRINT', 'RECEPTION_REFUND_REQUEST', 'RECEPTION_DISCOUNT_REQUEST', 'RECEPTION_FOLLOWUP_BOOK', 'RECEPTION_NOTIFICATION_RESEND', 'RECEPTION_SHIFT_OPEN', 'RECEPTION_SHIFT_CLOSE', 'RECEPTION_HANDOVER', 'RECEPTION_REPORT_READ', 'RECEPTION_REPORT_EXPORT', 'RECEPTION_AUDIT_READ', 'RECEPTION_COUNTER_MANAGE', 'RECEPTION_DISCREPANCY_REVIEW');

-- CreateEnum
CREATE TYPE "ReceptionStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'SUSPENDED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "ReceptionCounterStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'MAINTENANCE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "ReceptionSessionStatus" AS ENUM ('OPEN', 'CLOSING', 'CLOSED', 'DISCREPANCY_REVIEW', 'RECONCILED');

-- CreateEnum
CREATE TYPE "ReceptionDiscrepancyStatus" AS ENUM ('OPEN', 'UNDER_REVIEW', 'APPROVED', 'RESOLVED', 'ESCALATED');

-- CreateEnum
CREATE TYPE "ReceptionHandoverStatus" AS ENUM ('PENDING', 'ACKNOWLEDGED', 'DISPUTED');

-- CreateTable
CREATE TABLE "reception_configurations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "erp_module_id" UUID NOT NULL,
    "default_timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "allow_multiple_sessions_per_counter" BOOLEAN NOT NULL DEFAULT false,
    "allow_multiple_sessions_per_reception" BOOLEAN NOT NULL DEFAULT false,
    "cash_discrepancy_threshold" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "require_supervisor_on_discrepancy" BOOLEAN NOT NULL DEFAULT true,
    "require_opening_cash_declaration" BOOLEAN NOT NULL DEFAULT true,
    "configured_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "reception_configurations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reception_permission_grants" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "branch_id" UUID,
    "capability" "ReceptionCapability" NOT NULL,
    "can_read" BOOLEAN NOT NULL DEFAULT true,
    "can_write" BOOLEAN NOT NULL DEFAULT false,
    "is_deny" BOOLEAN NOT NULL DEFAULT false,
    "granted_by" UUID NOT NULL,
    "reason" TEXT,
    "revoked_at" TIMESTAMPTZ(3),
    "revoked_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "reception_permission_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "receptionist_code_counters" (
    "organization_id" UUID NOT NULL,
    "last_value" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "receptionist_code_counters_pkey" PRIMARY KEY ("organization_id")
);

-- CreateTable
CREATE TABLE "receptionist_profiles" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "receptionist_code" TEXT NOT NULL,
    "primary_branch_id" UUID,
    "status" "ReceptionStatus" NOT NULL DEFAULT 'ACTIVE',
    "can_collect_cash" BOOLEAN NOT NULL DEFAULT false,
    "can_collect_online" BOOLEAN NOT NULL DEFAULT false,
    "can_print_receipts" BOOLEAN NOT NULL DEFAULT true,
    "can_perform_handover" BOOLEAN NOT NULL DEFAULT true,
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "notes" TEXT,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "archived_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "receptionist_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "receptionist_branch_assignments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "receptionist_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "status" "ReceptionStatus" NOT NULL DEFAULT 'ACTIVE',
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "assigned_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "receptionist_branch_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reception_counters" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "counter_code" TEXT NOT NULL,
    "counter_name" TEXT NOT NULL,
    "floor" TEXT,
    "location" TEXT,
    "description" TEXT,
    "payment_collection_enabled" BOOLEAN NOT NULL DEFAULT true,
    "status" "ReceptionCounterStatus" NOT NULL DEFAULT 'ACTIVE',
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "archived_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "reception_counters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reception_counter_assignments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "counter_id" UUID NOT NULL,
    "receptionist_id" UUID NOT NULL,
    "status" "ReceptionStatus" NOT NULL DEFAULT 'ACTIVE',
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "assigned_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "reception_counter_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reception_counter_sessions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "counter_id" UUID NOT NULL,
    "receptionist_id" UUID NOT NULL,
    "business_date" DATE NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "status" "ReceptionSessionStatus" NOT NULL DEFAULT 'OPEN',
    "opening_cash" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "cash_collected" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "cash_refunded" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "cash_adjustments" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "upi_collected" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "card_collected" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "online_collected" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "bank_transfer_collected" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "non_cash_refunded" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "expected_closing_cash" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "actual_closing_cash" DECIMAL(14,2),
    "cash_discrepancy" DECIMAL(14,2),
    "discrepancy_reason" TEXT,
    "opened_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_at" TIMESTAMPTZ(3),
    "opened_by" UUID NOT NULL,
    "closed_by" UUID,
    "reviewed_by" UUID,
    "reviewed_at" TIMESTAMPTZ(3),
    "review_notes" TEXT,
    "hrms_attendance_ref_id" UUID,
    "opening_notes" TEXT,
    "closing_notes" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "reception_counter_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reception_discrepancies" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "expected_amount" DECIMAL(14,2) NOT NULL,
    "actual_amount" DECIMAL(14,2) NOT NULL,
    "discrepancy_amount" DECIMAL(14,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "ReceptionDiscrepancyStatus" NOT NULL DEFAULT 'OPEN',
    "reported_by" UUID NOT NULL,
    "reviewed_by" UUID,
    "reviewed_at" TIMESTAMPTZ(3),
    "resolution_notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "reception_discrepancies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reception_handovers" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "from_receptionist_id" UUID NOT NULL,
    "to_receptionist_id" UUID,
    "cash_handed_over" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "pending_summary" TEXT,
    "status" "ReceptionHandoverStatus" NOT NULL DEFAULT 'PENDING',
    "acknowledged_by" UUID,
    "acknowledged_at" TIMESTAMPTZ(3),
    "acknowledgment_note" TEXT,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "reception_handovers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reception_handover_items" (
    "id" UUID NOT NULL,
    "handover_id" UUID NOT NULL,
    "item_type" TEXT NOT NULL,
    "reference_id" TEXT,
    "description" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reception_handover_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "reception_configurations_organization_id_key" ON "reception_configurations"("organization_id");

-- CreateIndex
CREATE INDEX "reception_perm_grants_lookup_idx" ON "reception_permission_grants"("organization_id", "user_id", "capability", "revoked_at");

-- CreateIndex
CREATE INDEX "reception_perm_grants_branch_idx" ON "reception_permission_grants"("organization_id", "branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "receptionist_profiles_employee_id_key" ON "receptionist_profiles"("employee_id");

-- CreateIndex
CREATE INDEX "receptionist_profiles_org_status_idx" ON "receptionist_profiles"("organization_id", "status");

-- CreateIndex
CREATE INDEX "receptionist_profiles_org_branch_idx" ON "receptionist_profiles"("organization_id", "primary_branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "receptionist_profiles_org_code_key" ON "receptionist_profiles"("organization_id", "receptionist_code");

-- CreateIndex
CREATE INDEX "receptionist_branch_assign_idx" ON "receptionist_branch_assignments"("organization_id", "branch_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "receptionist_branch_assign_key" ON "receptionist_branch_assignments"("receptionist_id", "branch_id");

-- CreateIndex
CREATE INDEX "reception_counters_org_branch_status_idx" ON "reception_counters"("organization_id", "branch_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "reception_counters_org_branch_code_key" ON "reception_counters"("organization_id", "branch_id", "counter_code");

-- CreateIndex
CREATE INDEX "reception_counter_assign_rec_idx" ON "reception_counter_assignments"("organization_id", "receptionist_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "reception_counter_assign_key" ON "reception_counter_assignments"("counter_id", "receptionist_id");

-- CreateIndex
CREATE INDEX "reception_sessions_branch_date_idx" ON "reception_counter_sessions"("organization_id", "branch_id", "business_date", "status");

-- CreateIndex
CREATE INDEX "reception_sessions_counter_status_idx" ON "reception_counter_sessions"("organization_id", "counter_id", "status");

-- CreateIndex
CREATE INDEX "reception_sessions_rec_status_idx" ON "reception_counter_sessions"("organization_id", "receptionist_id", "status");

-- CreateIndex
CREATE INDEX "reception_discrepancies_org_status_idx" ON "reception_discrepancies"("organization_id", "status");

-- CreateIndex
CREATE INDEX "reception_discrepancies_session_idx" ON "reception_discrepancies"("session_id");

-- CreateIndex
CREATE INDEX "reception_handovers_org_status_idx" ON "reception_handovers"("organization_id", "status");

-- CreateIndex
CREATE INDEX "reception_handovers_session_idx" ON "reception_handovers"("session_id");

-- CreateIndex
CREATE INDEX "reception_handover_items_handover_idx" ON "reception_handover_items"("handover_id");

-- AddForeignKey
ALTER TABLE "reception_configurations" ADD CONSTRAINT "reception_configurations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reception_configurations" ADD CONSTRAINT "reception_configurations_erp_module_id_fkey" FOREIGN KEY ("erp_module_id") REFERENCES "erp_modules"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reception_permission_grants" ADD CONSTRAINT "reception_permission_grants_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reception_permission_grants" ADD CONSTRAINT "reception_permission_grants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reception_permission_grants" ADD CONSTRAINT "reception_permission_grants_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receptionist_code_counters" ADD CONSTRAINT "receptionist_code_counters_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receptionist_profiles" ADD CONSTRAINT "receptionist_profiles_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receptionist_profiles" ADD CONSTRAINT "receptionist_profiles_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receptionist_profiles" ADD CONSTRAINT "receptionist_profiles_primary_branch_id_fkey" FOREIGN KEY ("primary_branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receptionist_branch_assignments" ADD CONSTRAINT "receptionist_branch_assignments_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receptionist_branch_assignments" ADD CONSTRAINT "receptionist_branch_assignments_receptionist_id_fkey" FOREIGN KEY ("receptionist_id") REFERENCES "receptionist_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receptionist_branch_assignments" ADD CONSTRAINT "receptionist_branch_assignments_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reception_counters" ADD CONSTRAINT "reception_counters_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reception_counters" ADD CONSTRAINT "reception_counters_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reception_counter_assignments" ADD CONSTRAINT "reception_counter_assignments_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reception_counter_assignments" ADD CONSTRAINT "reception_counter_assignments_counter_id_fkey" FOREIGN KEY ("counter_id") REFERENCES "reception_counters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reception_counter_assignments" ADD CONSTRAINT "reception_counter_assignments_receptionist_id_fkey" FOREIGN KEY ("receptionist_id") REFERENCES "receptionist_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reception_counter_sessions" ADD CONSTRAINT "reception_counter_sessions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reception_counter_sessions" ADD CONSTRAINT "reception_counter_sessions_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reception_counter_sessions" ADD CONSTRAINT "reception_counter_sessions_counter_id_fkey" FOREIGN KEY ("counter_id") REFERENCES "reception_counters"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reception_counter_sessions" ADD CONSTRAINT "reception_counter_sessions_receptionist_id_fkey" FOREIGN KEY ("receptionist_id") REFERENCES "receptionist_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reception_discrepancies" ADD CONSTRAINT "reception_discrepancies_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reception_discrepancies" ADD CONSTRAINT "reception_discrepancies_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "reception_counter_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reception_handovers" ADD CONSTRAINT "reception_handovers_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reception_handovers" ADD CONSTRAINT "reception_handovers_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "reception_counter_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reception_handovers" ADD CONSTRAINT "reception_handovers_from_receptionist_id_fkey" FOREIGN KEY ("from_receptionist_id") REFERENCES "receptionist_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reception_handovers" ADD CONSTRAINT "reception_handovers_to_receptionist_id_fkey" FOREIGN KEY ("to_receptionist_id") REFERENCES "receptionist_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reception_handover_items" ADD CONSTRAINT "reception_handover_items_handover_id_fkey" FOREIGN KEY ("handover_id") REFERENCES "reception_handovers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Phase 18 Safety CHECK Constraints
ALTER TABLE "receptionist_code_counters"
  ADD CONSTRAINT "receptionist_code_counters_last_value_check" CHECK ("last_value" >= 0);

ALTER TABLE "reception_configurations"
  ADD CONSTRAINT "reception_configurations_threshold_check" CHECK ("cash_discrepancy_threshold" >= 0);

ALTER TABLE "reception_counter_sessions"
  ADD CONSTRAINT "reception_counter_sessions_amounts_check" CHECK (
    "opening_cash" >= 0 AND
    "cash_collected" >= 0 AND
    "cash_refunded" >= 0 AND
    "upi_collected" >= 0 AND
    "card_collected" >= 0 AND
    "online_collected" >= 0 AND
    "bank_transfer_collected" >= 0 AND
    "non_cash_refunded" >= 0
  );
