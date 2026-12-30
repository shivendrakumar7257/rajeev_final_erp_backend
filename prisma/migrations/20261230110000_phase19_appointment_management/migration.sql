-- CreateEnum
CREATE TYPE "AppointmentCapability" AS ENUM ('APPOINTMENT_CREATE', 'APPOINTMENT_READ', 'APPOINTMENT_CONFIRM', 'APPOINTMENT_RESCHEDULE', 'APPOINTMENT_CANCEL', 'APPOINTMENT_CHECKIN', 'APPOINTMENT_NO_SHOW', 'APPOINTMENT_REASSIGN', 'APPOINTMENT_TOKEN_GENERATE', 'APPOINTMENT_QUEUE_MANAGE', 'APPOINTMENT_PRIORITY_OVERRIDE', 'APPOINTMENT_WAITLIST_MANAGE', 'APPOINTMENT_POLICY_MANAGE', 'APPOINTMENT_LEAVE_REVIEW', 'APPOINTMENT_REPORT_READ', 'APPOINTMENT_REPORT_EXPORT', 'APPOINTMENT_OVERRIDE');

-- CreateEnum
CREATE TYPE "AppointmentBookingSource" AS ENUM ('WEBSITE', 'WALK_IN', 'RECEPTION', 'PHONE_CALL', 'WHATSAPP', 'PATIENT_PORTAL', 'DOCTOR_REFERRAL', 'FOLLOW_UP', 'ADMIN', 'OTHER');

-- CreateEnum
CREATE TYPE "AppointmentStatus" AS ENUM ('DRAFT', 'PENDING_PAYMENT', 'PENDING_CONFIRMATION', 'CONFIRMED', 'CHECKED_IN', 'WAITING', 'IN_CONSULTATION', 'COMPLETED', 'CANCELLED', 'RESCHEDULED', 'NO_SHOW', 'EXPIRED', 'REQUIRES_REVIEW');

-- CreateEnum
CREATE TYPE "AppointmentConfirmationStatus" AS ENUM ('PENDING', 'AUTO_CONFIRMED', 'MANUAL_CONFIRMED', 'WAIVED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AppointmentVisitType" AS ENUM ('NEW', 'FOLLOW_UP', 'REVIEW', 'WALK_IN', 'EMERGENCY', 'PROCEDURE');

-- CreateEnum
CREATE TYPE "AppointmentPaymentRequirement" AS ENUM ('NONE', 'FREE_FOLLOW_UP', 'WAIVED', 'PAY_AT_CLINIC', 'ADVANCE_REQUIRED', 'FULL_PAYMENT_REQUIRED');

-- CreateEnum
CREATE TYPE "AppointmentPaymentProjection" AS ENUM ('NOT_REQUIRED', 'UNPAID', 'PENDING', 'PARTIALLY_PAID', 'PAID', 'PARTIALLY_REFUNDED', 'REFUNDED', 'REQUIRES_RECONCILIATION');

-- CreateEnum
CREATE TYPE "AppointmentQueueStatus" AS ENUM ('WAITING', 'CALLED', 'IN_CONSULTATION', 'ON_HOLD', 'SKIPPED', 'RECALLED', 'COMPLETED', 'CANCELLED', 'NO_SHOW');

-- CreateEnum
CREATE TYPE "AppointmentPriorityCategory" AS ENUM ('NORMAL', 'SENIOR_CITIZEN', 'PREGNANT', 'DIFFERENTLY_ABLED', 'PEDIATRIC', 'CLINICIAN_URGENT', 'VIP');

-- CreateEnum
CREATE TYPE "AppointmentWaitlistStatus" AS ENUM ('ACTIVE', 'OFFERED', 'ACCEPTED', 'DECLINED', 'EXPIRED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "TokenSequenceScope" AS ENUM ('BRANCH_DAILY', 'DOCTOR_DAILY', 'DEPARTMENT_DAILY', 'COUNTER_DAILY');

-- CreateEnum
CREATE TYPE "QueuePolicyMode" AS ENUM ('FCFS', 'APPOINTMENT_TIME', 'PRIORITY_WEIGHTED');

-- CreateTable
CREATE TABLE "appointment_configurations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "erp_module_id" UUID NOT NULL,
    "default_timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "appointment_number_prefix" TEXT NOT NULL DEFAULT 'APT',
    "slot_hold_duration_minutes" INTEGER NOT NULL DEFAULT 10,
    "advance_booking_days" INTEGER NOT NULL DEFAULT 60,
    "same_day_booking_allowed" BOOLEAN NOT NULL DEFAULT true,
    "min_booking_notice_minutes" INTEGER NOT NULL DEFAULT 15,
    "booking_cutoff_minutes" INTEGER NOT NULL DEFAULT 15,
    "default_walk_in_capacity_per_day" INTEGER NOT NULL DEFAULT 20,
    "max_daily_appointments_per_doc" INTEGER NOT NULL DEFAULT 100,
    "buffer_duration_minutes" INTEGER NOT NULL DEFAULT 0,
    "max_reschedules_allowed" INTEGER NOT NULL DEFAULT 3,
    "reschedule_cutoff_minutes" INTEGER NOT NULL DEFAULT 120,
    "early_arrival_grace_minutes" INTEGER NOT NULL DEFAULT 60,
    "late_arrival_grace_minutes" INTEGER NOT NULL DEFAULT 30,
    "auto_confirm_after_full_payment" BOOLEAN NOT NULL DEFAULT true,
    "auto_confirm_after_advance" BOOLEAN NOT NULL DEFAULT true,
    "allow_patient_overlap" BOOLEAN NOT NULL DEFAULT false,
    "token_sequence_scope" "TokenSequenceScope" NOT NULL DEFAULT 'DOCTOR_DAILY',
    "queue_policy_mode" "QueuePolicyMode" NOT NULL DEFAULT 'FCFS',
    "waitlist_offer_expiry_minutes" INTEGER NOT NULL DEFAULT 30,
    "configured_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "appointment_configurations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointment_permission_grants" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "branch_id" UUID,
    "capability" "AppointmentCapability" NOT NULL,
    "can_read" BOOLEAN NOT NULL DEFAULT true,
    "can_write" BOOLEAN NOT NULL DEFAULT false,
    "is_deny" BOOLEAN NOT NULL DEFAULT false,
    "granted_by" UUID NOT NULL,
    "reason" TEXT,
    "revoked_at" TIMESTAMPTZ(3),
    "revoked_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "appointment_permission_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointment_number_counters" (
    "organization_id" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "last_value" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "appointment_number_counters_pkey" PRIMARY KEY ("organization_id")
);

-- CreateTable
CREATE TABLE "appointment_booking_policies" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID,
    "consultation_type_id" UUID,
    "booking_source" "AppointmentBookingSource",
    "confirmation_policy" TEXT NOT NULL DEFAULT 'AUTO_AFTER_PAYMENT',
    "payment_requirement" "AppointmentPaymentRequirement" NOT NULL DEFAULT 'FULL_PAYMENT_REQUIRED',
    "slot_hold_minutes" INTEGER NOT NULL DEFAULT 10,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "appointment_booking_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointment_cancellation_policies" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID,
    "consultation_type_id" UUID,
    "name" TEXT NOT NULL,
    "hours_before_appointment" INTEGER NOT NULL,
    "cancellation_fee_percent" DECIMAL(5,2) NOT NULL DEFAULT 0.00,
    "cancellation_fee_flat" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "refund_eligible_percent" DECIMAL(5,2) NOT NULL DEFAULT 100.00,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "appointment_cancellation_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointment_cancellation_reasons" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "actor_type" TEXT NOT NULL DEFAULT 'ANY',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "appointment_cancellation_reasons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointment_booking_intents" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "doctor_id" UUID NOT NULL,
    "consultation_type_id" UUID,
    "consultation_mode" TEXT NOT NULL DEFAULT 'IN_CLINIC',
    "slot_id" UUID,
    "slot_hold_token" TEXT,
    "patient_id" UUID,
    "patient_intent_ref_id" UUID,
    "website_reference" TEXT,
    "idempotency_key" TEXT NOT NULL,
    "public_ref" TEXT NOT NULL,
    "expected_amount" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "appointment_id" UUID,
    "status" TEXT NOT NULL DEFAULT 'INITIATED',
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "appointment_booking_intents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "appointment_number" TEXT NOT NULL,
    "booking_reference" TEXT NOT NULL,
    "idempotency_key" TEXT,
    "patient_id" UUID NOT NULL,
    "doctor_id" UUID NOT NULL,
    "consultation_type_id" UUID,
    "consultation_mode" TEXT NOT NULL DEFAULT 'IN_CLINIC',
    "doctor_schedule_reference" UUID,
    "slot_reference" UUID,
    "slot_hold_reference" TEXT,
    "booking_source" "AppointmentBookingSource" NOT NULL DEFAULT 'RECEPTION',
    "website_reference" TEXT,
    "appointment_date" DATE NOT NULL,
    "start_at" TIMESTAMPTZ(3) NOT NULL,
    "end_at" TIMESTAMPTZ(3) NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "duration_minutes" INTEGER NOT NULL,
    "appointment_status" "AppointmentStatus" NOT NULL DEFAULT 'PENDING_CONFIRMATION',
    "confirmation_status" "AppointmentConfirmationStatus" NOT NULL DEFAULT 'PENDING',
    "visit_type" "AppointmentVisitType" NOT NULL DEFAULT 'NEW',
    "fee_snapshot" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "discount_snapshot" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "tax_snapshot" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "final_amount_snapshot" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "advance_required_snapshot" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "payment_requirement" "AppointmentPaymentRequirement" NOT NULL DEFAULT 'PAY_AT_CLINIC',
    "payment_status_projection" "AppointmentPaymentProjection" NOT NULL DEFAULT 'UNPAID',
    "follow_up_reference" UUID,
    "follow_up_entitlement_id" UUID,
    "original_appointment_id" UUID,
    "reschedule_count" INTEGER NOT NULL DEFAULT 0,
    "booked_by" UUID,
    "representative_grant_id" UUID,
    "clinical_encounter_id" UUID,
    "check_in_at" TIMESTAMPTZ(3),
    "consultation_started_at" TIMESTAMPTZ(3),
    "completed_at" TIMESTAMPTZ(3),
    "cancellation_reason" TEXT,
    "reschedule_reason" TEXT,
    "no_show_reason" TEXT,
    "review_reason" TEXT,
    "operational_remarks" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "appointments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointment_status_history" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "appointment_id" UUID NOT NULL,
    "previous_status" "AppointmentStatus",
    "new_status" "AppointmentStatus" NOT NULL,
    "reason" TEXT,
    "actor_id" UUID,
    "source" TEXT NOT NULL DEFAULT 'SYSTEM',
    "metadata" JSONB,
    "changed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "appointment_status_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointment_reschedules" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "appointment_id" UUID NOT NULL,
    "previous_doctor_id" UUID NOT NULL,
    "new_doctor_id" UUID NOT NULL,
    "previous_branch_id" UUID NOT NULL,
    "new_branch_id" UUID NOT NULL,
    "previous_slot_reference" UUID,
    "new_slot_reference" UUID,
    "previous_start_at" TIMESTAMPTZ(3) NOT NULL,
    "new_start_at" TIMESTAMPTZ(3) NOT NULL,
    "previous_end_at" TIMESTAMPTZ(3) NOT NULL,
    "new_end_at" TIMESTAMPTZ(3) NOT NULL,
    "previous_fee" DECIMAL(14,2) NOT NULL,
    "new_fee" DECIMAL(14,2) NOT NULL,
    "fee_delta" DECIMAL(14,2) NOT NULL,
    "requested_by_type" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "is_override" BOOLEAN NOT NULL DEFAULT false,
    "rescheduled_by" UUID NOT NULL,
    "rescheduled_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "appointment_reschedules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointment_cancellations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "appointment_id" UUID NOT NULL,
    "cancelled_by_type" TEXT NOT NULL,
    "reason_code" TEXT,
    "reason" TEXT NOT NULL,
    "policy_id" UUID,
    "cancellation_fee_snapshot" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "refund_eligible_preview" DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    "refund_request_ref_id" UUID,
    "slot_released" BOOLEAN NOT NULL DEFAULT false,
    "cancelled_by" UUID,
    "cancelled_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "appointment_cancellations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointment_check_ins" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "appointment_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "counter_id" UUID,
    "check_in_method" TEXT NOT NULL DEFAULT 'APPOINTMENT_NUMBER',
    "arrived_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "checked_in_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "arrival_status" TEXT NOT NULL DEFAULT 'ON_TIME',
    "checked_in_by" UUID NOT NULL,
    "remarks" TEXT,

    CONSTRAINT "appointment_check_ins_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointment_token_counters" (
    "organization_id" UUID NOT NULL,
    "scope_key" TEXT NOT NULL,
    "business_date" DATE NOT NULL,
    "last_value" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "appointment_token_counters_pkey" PRIMARY KEY ("organization_id","scope_key","business_date")
);

-- CreateTable
CREATE TABLE "appointment_tokens" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "doctor_id" UUID NOT NULL,
    "appointment_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "counter_id" UUID,
    "scope_key" TEXT NOT NULL,
    "token_number" TEXT NOT NULL,
    "token_sequence" INTEGER NOT NULL,
    "business_date" DATE NOT NULL,
    "priority_category" "AppointmentPriorityCategory" NOT NULL DEFAULT 'NORMAL',
    "queue_status" "AppointmentQueueStatus" NOT NULL DEFAULT 'WAITING',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "reprint_count" INTEGER NOT NULL DEFAULT 0,
    "issued_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "called_at" TIMESTAMPTZ(3),
    "completed_at" TIMESTAMPTZ(3),
    "issued_by" UUID NOT NULL,

    CONSTRAINT "appointment_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointment_queue_entries" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "doctor_id" UUID NOT NULL,
    "appointment_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "token_id" UUID,
    "token_number" TEXT NOT NULL,
    "counter_id" UUID,
    "cabin_label" TEXT,
    "business_date" DATE NOT NULL,
    "queue_status" "AppointmentQueueStatus" NOT NULL DEFAULT 'WAITING',
    "priority_category" "AppointmentPriorityCategory" NOT NULL DEFAULT 'NORMAL',
    "priority_rank" INTEGER NOT NULL DEFAULT 0,
    "priority_reason" TEXT,
    "recall_count" INTEGER NOT NULL DEFAULT 0,
    "checked_in_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "called_at" TIMESTAMPTZ(3),
    "called_by" UUID,
    "consultation_start_at" TIMESTAMPTZ(3),
    "consultation_end_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "appointment_queue_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointment_queue_history" (
    "id" UUID NOT NULL,
    "queue_entry_id" UUID NOT NULL,
    "previous_status" "AppointmentQueueStatus",
    "new_status" "AppointmentQueueStatus" NOT NULL,
    "action" TEXT NOT NULL,
    "reason" TEXT,
    "actor_id" UUID,
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "appointment_queue_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointment_waitlists" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "doctor_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "consultation_type_id" UUID,
    "preferred_date" DATE NOT NULL,
    "preferred_time_window" TEXT,
    "booking_source" "AppointmentBookingSource" NOT NULL DEFAULT 'RECEPTION',
    "contact_preference" TEXT NOT NULL DEFAULT 'WHATSAPP',
    "status" "AppointmentWaitlistStatus" NOT NULL DEFAULT 'ACTIVE',
    "notes" TEXT,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "appointment_waitlists_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointment_waitlist_offers" (
    "id" UUID NOT NULL,
    "waitlist_id" UUID NOT NULL,
    "slot_id" UUID NOT NULL,
    "slot_hold_token" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OFFERED',
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "responded_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "appointment_waitlist_offers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointment_affected_bookings" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "appointment_id" UUID NOT NULL,
    "source_type" TEXT NOT NULL,
    "source_ref_id" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING_REVIEW',
    "resolved_by" UUID,
    "resolved_at" TIMESTAMPTZ(3),
    "resolution_note" TEXT,
    "detected_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "appointment_affected_bookings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "appointment_configurations_organization_id_key" ON "appointment_configurations"("organization_id");

-- CreateIndex
CREATE INDEX "appt_perm_grants_lookup_idx" ON "appointment_permission_grants"("organization_id", "user_id", "capability", "revoked_at");

-- CreateIndex
CREATE INDEX "appt_booking_policies_lookup_idx" ON "appointment_booking_policies"("organization_id", "branch_id", "booking_source", "is_active");

-- CreateIndex
CREATE INDEX "appt_cancel_policies_lookup_idx" ON "appointment_cancellation_policies"("organization_id", "branch_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "appt_cancel_reasons_org_code_key" ON "appointment_cancellation_reasons"("organization_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "appointment_booking_intents_public_ref_key" ON "appointment_booking_intents"("public_ref");

-- CreateIndex
CREATE INDEX "appt_booking_intents_status_idx" ON "appointment_booking_intents"("organization_id", "status", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "appt_booking_intents_org_idem_key" ON "appointment_booking_intents"("organization_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "appointments_booking_reference_key" ON "appointments"("booking_reference");

-- CreateIndex
CREATE INDEX "appointments_branch_date_status_idx" ON "appointments"("organization_id", "branch_id", "appointment_date", "appointment_status");

-- CreateIndex
CREATE INDEX "appointments_doc_date_status_idx" ON "appointments"("organization_id", "doctor_id", "appointment_date", "appointment_status");

-- CreateIndex
CREATE INDEX "appointments_patient_date_idx" ON "appointments"("organization_id", "patient_id", "appointment_date");

-- CreateIndex
CREATE INDEX "appointments_source_date_idx" ON "appointments"("organization_id", "booking_source", "appointment_date");

-- CreateIndex
CREATE INDEX "appointments_slot_status_idx" ON "appointments"("slot_reference", "appointment_status");

-- CreateIndex
CREATE INDEX "appointments_org_time_idx" ON "appointments"("organization_id", "start_at", "end_at");

-- CreateIndex
CREATE UNIQUE INDEX "appointments_org_num_key" ON "appointments"("organization_id", "appointment_number");

-- CreateIndex
CREATE UNIQUE INDEX "appointments_org_idem_key" ON "appointments"("organization_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "appt_status_history_appt_idx" ON "appointment_status_history"("appointment_id", "changed_at");

-- CreateIndex
CREATE INDEX "appt_reschedules_appt_idx" ON "appointment_reschedules"("appointment_id", "rescheduled_at");

-- CreateIndex
CREATE UNIQUE INDEX "appointment_cancellations_appointment_id_key" ON "appointment_cancellations"("appointment_id");

-- CreateIndex
CREATE INDEX "appt_cancellations_org_idx" ON "appointment_cancellations"("organization_id", "cancelled_at");

-- CreateIndex
CREATE UNIQUE INDEX "appointment_check_ins_appointment_id_key" ON "appointment_check_ins"("appointment_id");

-- CreateIndex
CREATE INDEX "appt_check_ins_branch_idx" ON "appointment_check_ins"("organization_id", "branch_id", "checked_in_at");

-- CreateIndex
CREATE INDEX "appt_tokens_appt_idx" ON "appointment_tokens"("organization_id", "appointment_id");

-- CreateIndex
CREATE INDEX "appt_tokens_doc_date_idx" ON "appointment_tokens"("organization_id", "doctor_id", "business_date");

-- CreateIndex
CREATE UNIQUE INDEX "appt_tokens_org_num_key" ON "appointment_tokens"("organization_id", "token_number");

-- CreateIndex
CREATE UNIQUE INDEX "appt_tokens_scope_seq_key" ON "appointment_tokens"("organization_id", "scope_key", "business_date", "token_sequence");

-- CreateIndex
CREATE UNIQUE INDEX "appointment_queue_entries_appointment_id_key" ON "appointment_queue_entries"("appointment_id");

-- CreateIndex
CREATE INDEX "appt_queue_doc_date_status_idx" ON "appointment_queue_entries"("organization_id", "branch_id", "doctor_id", "business_date", "queue_status");

-- CreateIndex
CREATE INDEX "appt_queue_history_entry_idx" ON "appointment_queue_history"("queue_entry_id", "created_at");

-- CreateIndex
CREATE INDEX "appt_waitlist_doc_date_idx" ON "appointment_waitlists"("organization_id", "doctor_id", "preferred_date", "status");

-- CreateIndex
CREATE INDEX "appt_waitlist_offers_wl_idx" ON "appointment_waitlist_offers"("waitlist_id", "status");

-- CreateIndex
CREATE INDEX "appt_waitlist_offers_exp_idx" ON "appointment_waitlist_offers"("status", "expires_at");

-- CreateIndex
CREATE INDEX "appt_affected_org_status_idx" ON "appointment_affected_bookings"("organization_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "appt_affected_unique_key" ON "appointment_affected_bookings"("appointment_id", "source_type", "source_ref_id");

-- AddForeignKey
ALTER TABLE "appointment_configurations" ADD CONSTRAINT "appointment_configurations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_configurations" ADD CONSTRAINT "appointment_configurations_erp_module_id_fkey" FOREIGN KEY ("erp_module_id") REFERENCES "erp_modules"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_permission_grants" ADD CONSTRAINT "appointment_permission_grants_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_permission_grants" ADD CONSTRAINT "appointment_permission_grants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_permission_grants" ADD CONSTRAINT "appointment_permission_grants_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_number_counters" ADD CONSTRAINT "appointment_number_counters_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_booking_policies" ADD CONSTRAINT "appointment_booking_policies_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_booking_policies" ADD CONSTRAINT "appointment_booking_policies_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_cancellation_policies" ADD CONSTRAINT "appointment_cancellation_policies_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_cancellation_policies" ADD CONSTRAINT "appointment_cancellation_policies_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_cancellation_reasons" ADD CONSTRAINT "appointment_cancellation_reasons_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_booking_intents" ADD CONSTRAINT "appointment_booking_intents_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctor_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_status_history" ADD CONSTRAINT "appointment_status_history_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_reschedules" ADD CONSTRAINT "appointment_reschedules_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_cancellations" ADD CONSTRAINT "appointment_cancellations_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_check_ins" ADD CONSTRAINT "appointment_check_ins_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_tokens" ADD CONSTRAINT "appointment_tokens_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_tokens" ADD CONSTRAINT "appointment_tokens_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_tokens" ADD CONSTRAINT "appointment_tokens_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctor_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_tokens" ADD CONSTRAINT "appointment_tokens_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_tokens" ADD CONSTRAINT "appointment_tokens_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_queue_entries" ADD CONSTRAINT "appointment_queue_entries_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_queue_entries" ADD CONSTRAINT "appointment_queue_entries_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_queue_entries" ADD CONSTRAINT "appointment_queue_entries_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctor_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_queue_entries" ADD CONSTRAINT "appointment_queue_entries_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_queue_entries" ADD CONSTRAINT "appointment_queue_entries_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_queue_history" ADD CONSTRAINT "appointment_queue_history_queue_entry_id_fkey" FOREIGN KEY ("queue_entry_id") REFERENCES "appointment_queue_entries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_waitlists" ADD CONSTRAINT "appointment_waitlists_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_waitlists" ADD CONSTRAINT "appointment_waitlists_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_waitlists" ADD CONSTRAINT "appointment_waitlists_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctor_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_waitlists" ADD CONSTRAINT "appointment_waitlists_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_waitlist_offers" ADD CONSTRAINT "appointment_waitlist_offers_waitlist_id_fkey" FOREIGN KEY ("waitlist_id") REFERENCES "appointment_waitlists"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_affected_bookings" ADD CONSTRAINT "appointment_affected_bookings_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_affected_bookings" ADD CONSTRAINT "appointment_affected_bookings_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Phase 19 Safety CHECK Constraints & Partial Unique Indexes
ALTER TABLE "appointment_number_counters"
  ADD CONSTRAINT "appointment_number_counters_last_value_check" CHECK ("last_value" >= 0);

ALTER TABLE "appointment_token_counters"
  ADD CONSTRAINT "appointment_token_counters_last_value_check" CHECK ("last_value" >= 0);

ALTER TABLE "appointments"
  ADD CONSTRAINT "appointments_time_order_check" CHECK ("end_at" > "start_at"),
  ADD CONSTRAINT "appointments_duration_check" CHECK ("duration_minutes" > 0),
  ADD CONSTRAINT "appointments_amounts_check" CHECK (
    "fee_snapshot" >= 0 AND
    "discount_snapshot" >= 0 AND
    "tax_snapshot" >= 0 AND
    "final_amount_snapshot" >= 0 AND
    "advance_required_snapshot" >= 0
  );

ALTER TABLE "appointment_cancellation_policies"
  ADD CONSTRAINT "appt_cancel_policy_bounds_check" CHECK (
    "hours_before_appointment" >= 0 AND
    "cancellation_fee_percent" >= 0 AND "cancellation_fee_percent" <= 100 AND
    "cancellation_fee_flat" >= 0 AND
    "refund_eligible_percent" >= 0 AND "refund_eligible_percent" <= 100
  );

-- Prevent duplicate active tokens for the same appointment
CREATE UNIQUE INDEX IF NOT EXISTS "appt_tokens_active_appt_uidx"
  ON "appointment_tokens" ("appointment_id")
  WHERE "is_active" = true;
