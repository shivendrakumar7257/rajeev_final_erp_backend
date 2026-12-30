-- CreateEnum
CREATE TYPE "BillingCapability" AS ENUM ('BILLING_CONFIG_MANAGE', 'BILLING_FEE_PREVIEW', 'BILLING_INVOICE_CREATE', 'BILLING_INVOICE_READ', 'BILLING_INVOICE_ISSUE', 'BILLING_INVOICE_VOID', 'BILLING_PAYMENT_COLLECT', 'BILLING_PAYMENT_READ', 'BILLING_PAYMENT_VERIFY', 'BILLING_RECEIPT_PRINT', 'BILLING_DISCOUNT_REQUEST', 'BILLING_DISCOUNT_APPROVE', 'BILLING_REFUND_REQUEST', 'BILLING_REFUND_APPROVE', 'BILLING_REFUND_PROCESS', 'BILLING_CREDIT_NOTE_MANAGE', 'BILLING_CASH_ADJUST', 'BILLING_RECONCILE', 'BILLING_REPORT_READ', 'BILLING_REPORT_EXPORT');

-- CreateEnum
CREATE TYPE "BillingInvoiceStatus" AS ENUM ('DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'CANCELLED', 'VOID', 'CREDITED');

-- CreateEnum
CREATE TYPE "PaymentMode" AS ENUM ('CASH', 'UPI', 'CARD', 'NET_BANKING', 'RAZORPAY', 'BANK_TRANSFER', 'WAIVER', 'OTHER_APPROVED_MODE');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('CREATED', 'PENDING', 'AUTHORIZED', 'CAPTURED', 'VERIFIED', 'FAILED', 'CANCELLED', 'PARTIALLY_REFUNDED', 'REFUNDED', 'REQUIRES_RECONCILIATION');

-- CreateEnum
CREATE TYPE "PaymentVerificationStatus" AS ENUM ('NOT_REQUIRED', 'PENDING_VERIFICATION', 'MANUAL_VERIFIED', 'GATEWAY_VERIFIED', 'REJECTED');

-- CreateEnum
CREATE TYPE "RefundStatus" AS ENUM ('REQUESTED', 'PENDING_APPROVAL', 'APPROVED', 'PROCESSING', 'PROCESSED', 'FAILED', 'REJECTED', 'REQUIRES_RECONCILIATION');

-- CreateEnum
CREATE TYPE "DiscountType" AS ENUM ('FIXED', 'PERCENTAGE', 'WAIVER', 'FREE_FOLLOW_UP');

-- CreateEnum
CREATE TYPE "DiscountApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'APPLIED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "CreditNoteStatus" AS ENUM ('DRAFT', 'ISSUED', 'APPLIED', 'VOID');

-- CreateTable
CREATE TABLE "billing_configurations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "erp_module_id" UUID NOT NULL,
    "invoice_prefix" TEXT NOT NULL DEFAULT 'INV',
    "receipt_prefix" TEXT NOT NULL DEFAULT 'RCP',
    "refund_prefix" TEXT NOT NULL DEFAULT 'RFD',
    "credit_note_prefix" TEXT NOT NULL DEFAULT 'CN',
    "financial_year_start_month" INTEGER NOT NULL DEFAULT 4,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "organization_legal_name" TEXT,
    "billing_address" TEXT,
    "gst_registration_number" TEXT,
    "receipt_footer" TEXT,
    "invoice_terms" TEXT,
    "allow_partial_payments" BOOLEAN NOT NULL DEFAULT true,
    "allow_advance_payments" BOOLEAN NOT NULL DEFAULT true,
    "auto_issue_on_booking" BOOLEAN NOT NULL DEFAULT true,
    "discount_approval_threshold" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "refund_approval_threshold" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "max_self_discount_percent" DECIMAL(5,2) NOT NULL DEFAULT 0.00,
    "default_timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "version" INTEGER NOT NULL DEFAULT 1,
    "configured_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "billing_configurations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing_permission_grants" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "branch_id" UUID,
    "capability" "BillingCapability" NOT NULL,
    "can_read" BOOLEAN NOT NULL DEFAULT true,
    "can_write" BOOLEAN NOT NULL DEFAULT false,
    "is_deny" BOOLEAN NOT NULL DEFAULT false,
    "granted_by" UUID NOT NULL,
    "reason" TEXT,
    "revoked_at" TIMESTAMPTZ(3),
    "revoked_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "billing_permission_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing_number_counters" (
    "organization_id" UUID NOT NULL,
    "counter_type" TEXT NOT NULL,
    "year_key" INTEGER NOT NULL,
    "last_value" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "billing_number_counters_pkey" PRIMARY KEY ("organization_id","counter_type","year_key")
);

-- CreateTable
CREATE TABLE "billing_tax_rules" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "tax_code" TEXT NOT NULL,
    "tax_name" TEXT NOT NULL,
    "rate_percent" DECIMAL(5,2) NOT NULL DEFAULT 0.00,
    "service_type" TEXT NOT NULL DEFAULT 'CONSULTATION',
    "is_exempt" BOOLEAN NOT NULL DEFAULT true,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "approved_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "billing_tax_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing_services" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "service_code" TEXT NOT NULL,
    "service_name" TEXT NOT NULL,
    "service_type" TEXT NOT NULL DEFAULT 'CONSULTATION',
    "default_price" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "tax_code" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "billing_services_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing_charge_snapshots" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "doctor_id" UUID NOT NULL,
    "patient_id" UUID,
    "consultation_type_id" UUID NOT NULL,
    "consultation_mode" TEXT NOT NULL,
    "fee_version_id" UUID NOT NULL,
    "base_fee" DECIMAL(14,2) NOT NULL,
    "follow_up_status" TEXT NOT NULL DEFAULT 'STANDARD',
    "discount_amount" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "additional_charges" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "tax_amount" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "tax_rate_percent" DECIMAL(5,2) NOT NULL DEFAULT 0.00,
    "final_amount" DECIMAL(14,2) NOT NULL,
    "advance_required" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "resolved_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "billing_charge_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing_invoices" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "invoice_number" TEXT NOT NULL,
    "patient_id" UUID NOT NULL,
    "patient_name_snapshot" TEXT NOT NULL,
    "patient_uhid_snapshot" TEXT NOT NULL,
    "appointment_id" UUID,
    "doctor_id" UUID,
    "invoice_date" DATE NOT NULL,
    "billing_address" TEXT,
    "subtotal" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "discount_total" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "additional_charges" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "tax_total" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "grand_total" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "paid_amount_projection" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "refunded_amount_projection" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "outstanding_balance" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "advance_required" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "status" "BillingInvoiceStatus" NOT NULL DEFAULT 'DRAFT',
    "issued_by" UUID,
    "issued_at" TIMESTAMPTZ(3),
    "void_reason" TEXT,
    "voided_by" UUID,
    "voided_at" TIMESTAMPTZ(3),
    "notes" TEXT,
    "idempotency_key" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "billing_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing_invoice_items" (
    "id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "service_type" TEXT NOT NULL DEFAULT 'CONSULTATION',
    "service_ref_id" TEXT,
    "description" TEXT NOT NULL,
    "quantity" DECIMAL(10,2) NOT NULL DEFAULT 1.00,
    "unit_price" DECIMAL(14,2) NOT NULL,
    "discount_amount" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "tax_rate_percent" DECIMAL(5,2) NOT NULL DEFAULT 0.00,
    "tax_amount" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "line_total" DECIMAL(14,2) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "billing_invoice_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing_discount_rules" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID,
    "name" TEXT NOT NULL,
    "discount_type" "DiscountType" NOT NULL,
    "max_amount" DECIMAL(14,2),
    "max_percent" DECIMAL(5,2),
    "approval_threshold" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "applicable_services" TEXT[] DEFAULT ARRAY['CONSULTATION']::TEXT[],
    "reason_required" BOOLEAN NOT NULL DEFAULT true,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "billing_discount_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing_discounts" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "discount_type" "DiscountType" NOT NULL,
    "requested_value" DECIMAL(14,2) NOT NULL,
    "calculated_amount" DECIMAL(14,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "DiscountApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "requested_by" UUID NOT NULL,
    "approved_by" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "rejection_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "billing_discounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "appointment_id" UUID,
    "counter_session_id" UUID,
    "idempotency_key" TEXT NOT NULL,
    "payment_mode" "PaymentMode" NOT NULL,
    "provider" TEXT,
    "provider_order_id" TEXT,
    "provider_payment_id" TEXT,
    "provider_status" TEXT,
    "external_reference" TEXT,
    "amount" DECIMAL(14,2) NOT NULL,
    "refunded_amount" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "status" "PaymentStatus" NOT NULL DEFAULT 'CREATED',
    "verification_status" "PaymentVerificationStatus" NOT NULL DEFAULT 'PENDING_VERIFICATION',
    "is_advance" BOOLEAN NOT NULL DEFAULT false,
    "paid_at" TIMESTAMPTZ(3),
    "received_by" UUID,
    "verified_by" UUID,
    "verified_at" TIMESTAMPTZ(3),
    "remarks" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_attempts" (
    "id" UUID NOT NULL,
    "payment_id" UUID,
    "gateway_order_id" UUID,
    "provider" TEXT NOT NULL,
    "provider_payment_id" TEXT,
    "attempt_number" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL,
    "failure_code" TEXT,
    "failure_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_allocations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_gateway_orders" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "appointment_id" UUID,
    "booking_intent_id" UUID,
    "provider" TEXT NOT NULL DEFAULT 'RAZORPAY',
    "provider_order_id" TEXT NOT NULL,
    "expected_amount" DECIMAL(14,2) NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "receipt_ref" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'CREATED',
    "provider_metadata" JSONB,
    "created_by" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payment_gateway_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_gateway_events" (
    "id" UUID NOT NULL,
    "organization_id" UUID,
    "provider" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "event_type" TEXT NOT NULL,
    "provider_order_id" TEXT,
    "provider_payment_id" TEXT,
    "payload_hash" TEXT NOT NULL,
    "redacted_payload" JSONB NOT NULL,
    "processing_status" TEXT NOT NULL DEFAULT 'RECEIVED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "sanitized_error" TEXT,
    "processed_at" TIMESTAMPTZ(3),
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_gateway_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_receipts" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "receipt_number" TEXT NOT NULL,
    "payment_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "payment_mode" "PaymentMode" NOT NULL,
    "masked_reference" TEXT,
    "reprint_count" INTEGER NOT NULL DEFAULT 0,
    "issued_by" UUID,
    "issued_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refunds" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "refund_number" TEXT NOT NULL,
    "payment_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "counter_session_id" UUID,
    "idempotency_key" TEXT NOT NULL,
    "requested_amount" DECIMAL(14,2) NOT NULL,
    "approved_amount" DECIMAL(14,2),
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "refund_method" "PaymentMode" NOT NULL,
    "reason_code" TEXT,
    "reason" TEXT NOT NULL,
    "status" "RefundStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
    "provider" TEXT,
    "provider_refund_id" TEXT,
    "requested_by" UUID NOT NULL,
    "approved_by" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "rejected_by" UUID,
    "rejection_reason" TEXT,
    "processed_by" UUID,
    "processed_at" TIMESTAMPTZ(3),
    "sanitized_error" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refund_attempts" (
    "id" UUID NOT NULL,
    "refund_id" UUID NOT NULL,
    "attempt_number" INTEGER NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "provider_refund_id" TEXT,
    "sanitized_error" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refund_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refund_allocations" (
    "id" UUID NOT NULL,
    "refund_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refund_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "credit_notes" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "credit_note_number" TEXT NOT NULL,
    "invoice_id" UUID NOT NULL,
    "refund_id" UUID,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "reason" TEXT NOT NULL,
    "status" "CreditNoteStatus" NOT NULL DEFAULT 'ISSUED',
    "issued_by" UUID NOT NULL,
    "issued_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "credit_notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_counter_transactions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "transaction_type" TEXT NOT NULL,
    "reference_type" TEXT,
    "reference_id" TEXT,
    "amount" DECIMAL(14,2) NOT NULL,
    "direction" TEXT NOT NULL,
    "remarks" TEXT,
    "recorded_by" UUID NOT NULL,
    "recorded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cash_counter_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_reconciliations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "run_type" TEXT NOT NULL DEFAULT 'SCHEDULED',
    "checked_count" INTEGER NOT NULL DEFAULT 0,
    "matched_count" INTEGER NOT NULL DEFAULT 0,
    "mismatch_count" INTEGER NOT NULL DEFAULT 0,
    "resolved_count" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'COMPLETED',
    "details" JSONB,
    "run_by" UUID,
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(3),

    CONSTRAINT "payment_reconciliations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "financial_adjustments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID,
    "invoice_id" UUID,
    "adjustment_type" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'APPROVED',
    "requested_by" UUID NOT NULL,
    "approved_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "financial_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "billing_configurations_organization_id_key" ON "billing_configurations"("organization_id");

-- CreateIndex
CREATE INDEX "billing_perm_grants_lookup_idx" ON "billing_permission_grants"("organization_id", "user_id", "capability", "revoked_at");

-- CreateIndex
CREATE UNIQUE INDEX "billing_tax_rules_org_code_key" ON "billing_tax_rules"("organization_id", "tax_code");

-- CreateIndex
CREATE UNIQUE INDEX "billing_services_org_code_key" ON "billing_services"("organization_id", "service_code");

-- CreateIndex
CREATE INDEX "billing_charge_snap_doc_idx" ON "billing_charge_snapshots"("organization_id", "doctor_id", "resolved_at");

-- CreateIndex
CREATE INDEX "billing_invoices_branch_date_idx" ON "billing_invoices"("organization_id", "branch_id", "invoice_date", "status");

-- CreateIndex
CREATE INDEX "billing_invoices_patient_idx" ON "billing_invoices"("organization_id", "patient_id", "invoice_date");

-- CreateIndex
CREATE INDEX "billing_invoices_doctor_idx" ON "billing_invoices"("organization_id", "doctor_id", "invoice_date");

-- CreateIndex
CREATE INDEX "billing_invoices_appt_idx" ON "billing_invoices"("appointment_id");

-- CreateIndex
CREATE UNIQUE INDEX "billing_invoices_org_num_key" ON "billing_invoices"("organization_id", "invoice_number");

-- CreateIndex
CREATE UNIQUE INDEX "billing_invoices_org_idem_key" ON "billing_invoices"("organization_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "billing_invoice_items_inv_idx" ON "billing_invoice_items"("invoice_id");

-- CreateIndex
CREATE INDEX "billing_discounts_org_status_idx" ON "billing_discounts"("organization_id", "status");

-- CreateIndex
CREATE INDEX "billing_discounts_inv_idx" ON "billing_discounts"("invoice_id");

-- CreateIndex
CREATE INDEX "payments_branch_status_date_idx" ON "payments"("organization_id", "branch_id", "status", "paid_at");

-- CreateIndex
CREATE INDEX "payments_patient_idx" ON "payments"("organization_id", "patient_id");

-- CreateIndex
CREATE INDEX "payments_appt_idx" ON "payments"("appointment_id");

-- CreateIndex
CREATE INDEX "payments_provider_order_idx" ON "payments"("provider_order_id");

-- CreateIndex
CREATE UNIQUE INDEX "payments_org_idem_key" ON "payments"("organization_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "payments_provider_pid_key" ON "payments"("provider", "provider_payment_id");

-- CreateIndex
CREATE INDEX "payment_attempts_order_idx" ON "payment_attempts"("gateway_order_id");

-- CreateIndex
CREATE INDEX "payment_allocations_inv_idx" ON "payment_allocations"("invoice_id");

-- CreateIndex
CREATE INDEX "payment_allocations_pay_idx" ON "payment_allocations"("payment_id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_gateway_orders_provider_order_id_key" ON "payment_gateway_orders"("provider_order_id");

-- CreateIndex
CREATE INDEX "payment_gw_orders_org_inv_idx" ON "payment_gateway_orders"("organization_id", "invoice_id");

-- CreateIndex
CREATE INDEX "payment_gw_orders_appt_idx" ON "payment_gateway_orders"("appointment_id");

-- CreateIndex
CREATE INDEX "payment_gw_events_status_idx" ON "payment_gateway_events"("processing_status", "received_at");

-- CreateIndex
CREATE UNIQUE INDEX "payment_gw_events_provider_evt_key" ON "payment_gateway_events"("provider", "event_id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_receipts_org_num_key" ON "payment_receipts"("organization_id", "receipt_number");

-- CreateIndex
CREATE UNIQUE INDEX "payment_receipts_payment_key" ON "payment_receipts"("payment_id");

-- CreateIndex
CREATE UNIQUE INDEX "refunds_provider_refund_id_key" ON "refunds"("provider_refund_id");

-- CreateIndex
CREATE INDEX "refunds_org_status_idx" ON "refunds"("organization_id", "status");

-- CreateIndex
CREATE INDEX "refunds_payment_status_idx" ON "refunds"("payment_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "refunds_org_num_key" ON "refunds"("organization_id", "refund_number");

-- CreateIndex
CREATE UNIQUE INDEX "refunds_org_idem_key" ON "refunds"("organization_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "refund_attempts_idempotency_key_key" ON "refund_attempts"("idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "credit_notes_org_num_key" ON "credit_notes"("organization_id", "credit_note_number");

-- CreateIndex
CREATE INDEX "cash_counter_tx_session_idx" ON "cash_counter_transactions"("session_id", "recorded_at");

-- CreateIndex
CREATE INDEX "payment_reconciliations_org_idx" ON "payment_reconciliations"("organization_id", "started_at");

-- AddForeignKey
ALTER TABLE "billing_configurations" ADD CONSTRAINT "billing_configurations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_configurations" ADD CONSTRAINT "billing_configurations_erp_module_id_fkey" FOREIGN KEY ("erp_module_id") REFERENCES "erp_modules"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_permission_grants" ADD CONSTRAINT "billing_permission_grants_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_permission_grants" ADD CONSTRAINT "billing_permission_grants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_permission_grants" ADD CONSTRAINT "billing_permission_grants_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_tax_rules" ADD CONSTRAINT "billing_tax_rules_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_services" ADD CONSTRAINT "billing_services_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_invoices" ADD CONSTRAINT "billing_invoices_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_invoices" ADD CONSTRAINT "billing_invoices_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_invoices" ADD CONSTRAINT "billing_invoices_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_invoices" ADD CONSTRAINT "billing_invoices_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_invoices" ADD CONSTRAINT "billing_invoices_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctor_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_invoice_items" ADD CONSTRAINT "billing_invoice_items_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "billing_invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_discount_rules" ADD CONSTRAINT "billing_discount_rules_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_discounts" ADD CONSTRAINT "billing_discounts_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_discounts" ADD CONSTRAINT "billing_discounts_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "billing_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_counter_session_id_fkey" FOREIGN KEY ("counter_session_id") REFERENCES "reception_counter_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_attempts" ADD CONSTRAINT "payment_attempts_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "billing_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_gateway_orders" ADD CONSTRAINT "payment_gateway_orders_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_gateway_orders" ADD CONSTRAINT "payment_gateway_orders_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "billing_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_gateway_orders" ADD CONSTRAINT "payment_gateway_orders_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_receipts" ADD CONSTRAINT "payment_receipts_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_receipts" ADD CONSTRAINT "payment_receipts_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_receipts" ADD CONSTRAINT "payment_receipts_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "billing_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "billing_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_counter_session_id_fkey" FOREIGN KEY ("counter_session_id") REFERENCES "reception_counter_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refund_attempts" ADD CONSTRAINT "refund_attempts_refund_id_fkey" FOREIGN KEY ("refund_id") REFERENCES "refunds"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refund_allocations" ADD CONSTRAINT "refund_allocations_refund_id_fkey" FOREIGN KEY ("refund_id") REFERENCES "refunds"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "billing_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_counter_transactions" ADD CONSTRAINT "cash_counter_transactions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_counter_transactions" ADD CONSTRAINT "cash_counter_transactions_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "reception_counter_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_reconciliations" ADD CONSTRAINT "payment_reconciliations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_adjustments" ADD CONSTRAINT "financial_adjustments_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Phase 20 Safety CHECK Constraints (Database-Level Financial Integrity)
ALTER TABLE "billing_number_counters"
  ADD CONSTRAINT "billing_number_counters_last_value_check" CHECK ("last_value" >= 0);

ALTER TABLE "billing_invoices"
  ADD CONSTRAINT "billing_invoices_amounts_check" CHECK (
    "subtotal" >= 0 AND
    "discount_total" >= 0 AND
    "additional_charges" >= 0 AND
    "tax_total" >= 0 AND
    "grand_total" >= 0 AND
    "paid_amount_projection" >= 0 AND
    "refunded_amount_projection" >= 0 AND
    "outstanding_balance" >= 0
  );

ALTER TABLE "payments"
  ADD CONSTRAINT "payments_amounts_check" CHECK (
    "amount" >= 0 AND
    "refunded_amount" >= 0 AND
    "refunded_amount" <= "amount"
  );

ALTER TABLE "payment_allocations"
  ADD CONSTRAINT "payment_allocations_amount_check" CHECK ("amount" > 0);

ALTER TABLE "refunds"
  ADD CONSTRAINT "refunds_amount_check" CHECK ("requested_amount" > 0),
  ADD CONSTRAINT "refunds_separation_of_duties_check" CHECK (
    "approved_by" IS NULL OR "approved_by" <> "requested_by"
  );

ALTER TABLE "billing_tax_rules"
  ADD CONSTRAINT "billing_tax_rules_rate_check" CHECK ("rate_percent" >= 0 AND "rate_percent" <= 100);
