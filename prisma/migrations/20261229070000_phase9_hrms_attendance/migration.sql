-- CreateEnum
CREATE TYPE "ShiftType" AS ENUM ('FIXED', 'FLEXIBLE', 'ROTATIONAL', 'SPLIT');

-- CreateEnum
CREATE TYPE "DutyRosterStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'CANCELLED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "DutyType" AS ENUM ('REGULAR', 'WEEKLY_OFF', 'TEMPORARY', 'REPLACEMENT', 'ON_CALL');

-- CreateEnum
CREATE TYPE "DutyRosterEntryStatus" AS ENUM ('SCHEDULED', 'REPLACED', 'CANCELLED', 'COMPLETED', 'NO_SHOW', 'INCOMPLETE');

-- CreateEnum
CREATE TYPE "ShiftSwapStatus" AS ENUM ('PENDING_EMPLOYEE_RESPONSE', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "AttendanceNetworkMode" AS ENUM ('NONE', 'GPS_ONLY', 'IP_ONLY', 'GPS_AND_IP', 'GPS_OR_IP');

-- CreateEnum
CREATE TYPE "UnscheduledAttendancePolicy" AS ENUM ('DISALLOW', 'ALLOW_FOR_REVIEW');

-- CreateEnum
CREATE TYPE "MissedCheckoutPolicy" AS ENUM ('MARK_MISSED_FOR_REVIEW', 'CLOSE_WITH_ACTUAL_ONLY');

-- CreateEnum
CREATE TYPE "AttendanceOperationalState" AS ENUM ('NOT_CHECKED_IN', 'WORKING', 'ON_BREAK', 'CHECKED_OUT', 'MISSED_CHECKOUT', 'PENDING_REVIEW', 'FINALIZED');

-- CreateEnum
CREATE TYPE "AttendanceClassification" AS ENUM ('PENDING', 'PRESENT', 'HALF_DAY', 'ABSENT', 'WEEKLY_OFF', 'INCOMPLETE');

-- CreateEnum
CREATE TYPE "AttendanceSessionStatus" AS ENUM ('OPEN', 'CLOSED', 'MISSED_CHECKOUT', 'PENDING_REVIEW', 'FINALIZED');

-- CreateEnum
CREATE TYPE "AttendancePunchType" AS ENUM ('CHECK_IN', 'CHECK_OUT', 'BREAK_START', 'BREAK_END');

-- CreateEnum
CREATE TYPE "AttendancePunchSource" AS ENUM ('WEB', 'MOBILE', 'MANUAL', 'BIOMETRIC_RESERVED');

-- CreateEnum
CREATE TYPE "GeofenceValidationStatus" AS ENUM ('NOT_REQUIRED', 'PASSED', 'FAILED');

-- CreateEnum
CREATE TYPE "NetworkValidationStatus" AS ENUM ('NOT_REQUIRED', 'PASSED', 'FAILED');

-- CreateEnum
CREATE TYPE "AttendanceFinalizationJobStatus" AS ENUM ('RUNNING', 'COMPLETED', 'PARTIAL_FAILURE', 'FAILED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'SHIFT_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'SHIFT_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'SHIFT_VERSION_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'SHIFT_DEACTIVATED';
ALTER TYPE "AuditAction" ADD VALUE 'SHIFT_RESTORED';
ALTER TYPE "AuditAction" ADD VALUE 'ROSTER_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'ROSTER_PUBLISHED';
ALTER TYPE "AuditAction" ADD VALUE 'ROSTER_CANCELLED';
ALTER TYPE "AuditAction" ADD VALUE 'ROSTER_ENTRY_ASSIGNED';
ALTER TYPE "AuditAction" ADD VALUE 'DUTY_REPLACED';
ALTER TYPE "AuditAction" ADD VALUE 'SHIFT_SWAP_REQUESTED';
ALTER TYPE "AuditAction" ADD VALUE 'SHIFT_SWAP_APPROVED';
ALTER TYPE "AuditAction" ADD VALUE 'SHIFT_SWAP_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE 'ATTENDANCE_SETTINGS_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'ATTENDANCE_LOCATION_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_CHECKED_IN';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_CHECKED_OUT';
ALTER TYPE "AuditAction" ADD VALUE 'MANUAL_ATTENDANCE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'ATTENDANCE_FINALIZED';
ALTER TYPE "AuditAction" ADD VALUE 'ATTENDANCE_MISSED_CHECKOUT';
ALTER TYPE "AuditAction" ADD VALUE 'ATTENDANCE_INCOMPLETE_CLOSED';
ALTER TYPE "AuditAction" ADD VALUE 'BREAK_STARTED';
ALTER TYPE "AuditAction" ADD VALUE 'BREAK_ENDED';
ALTER TYPE "AuditAction" ADD VALUE 'BREAK_EXCESS_DETECTED';
ALTER TYPE "AuditAction" ADD VALUE 'ATTENDANCE_EXPORTED';
ALTER TYPE "AuditAction" ADD VALUE 'ATTENDANCE_EVIDENCE_VIEWED';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "HrmsCapability" ADD VALUE 'HR_SHIFT_MANAGEMENT';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_DUTY_ROSTER';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_ROSTER_APPROVAL';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_SHIFT_SWAP_APPROVAL';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_ATTENDANCE_MONITORING';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_ATTENDANCE_MANAGEMENT';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_MANUAL_ATTENDANCE';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_ATTENDANCE_SETTINGS';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_ATTENDANCE_EXPORT';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_ATTENDANCE_EVIDENCE';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_BREAK_MANAGEMENT';

-- DropForeignKey
ALTER TABLE "refresh_tokens" DROP CONSTRAINT "refresh_tokens_replaced_by_fkey";

-- CreateTable
CREATE TABLE "shift_code_counters" (
    "organization_id" UUID NOT NULL,
    "last_value" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "shift_code_counters_pkey" PRIMARY KEY ("organization_id")
);

-- CreateTable
CREATE TABLE "shifts" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "shift_code" TEXT NOT NULL,
    "shift_name" TEXT NOT NULL,
    "shift_type" "ShiftType" NOT NULL,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "deleted_by" UUID,
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "shifts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shift_versions" (
    "id" UUID NOT NULL,
    "shift_id" UUID NOT NULL,
    "version_number" INTEGER NOT NULL,
    "start_time" TEXT,
    "end_time" TEXT,
    "ends_next_day" BOOLEAN NOT NULL DEFAULT false,
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "grace_period_minutes" INTEGER,
    "default_break_minutes" INTEGER,
    "minimum_full_day_minutes" INTEGER,
    "minimum_half_day_minutes" INTEGER,
    "early_exit_tolerance_minutes" INTEGER,
    "early_check_in_window_minutes" INTEGER,
    "maximum_late_check_in_minutes" INTEGER,
    "maximum_checkout_delay_minutes" INTEGER,
    "multiple_breaks_allowed" BOOLEAN,
    "break_paid" BOOLEAN,
    "overtime_eligible" BOOLEAN,
    "flexible_required_working_minutes" INTEGER,
    "working_days_configured" BOOLEAN NOT NULL DEFAULT false,
    "working_days" "HrWeekday"[] DEFAULT ARRAY[]::"HrWeekday"[],
    "weekly_off_days_configured" BOOLEAN NOT NULL DEFAULT false,
    "weekly_off_days" "HrWeekday"[] DEFAULT ARRAY[]::"HrWeekday"[],
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shift_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shift_segments" (
    "id" UUID NOT NULL,
    "shift_version_id" UUID NOT NULL,
    "segment_order" INTEGER NOT NULL,
    "start_time" TEXT NOT NULL,
    "end_time" TEXT NOT NULL,
    "ends_next_day" BOOLEAN NOT NULL DEFAULT false,
    "label" TEXT,

    CONSTRAINT "shift_segments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shift_branches" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "shift_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "assigned_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shift_branches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shift_rotation_patterns" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "shift_id" UUID NOT NULL,
    "pattern_name" TEXT NOT NULL,
    "cycle_length_days" INTEGER NOT NULL,
    "anchor_date" DATE NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "shift_rotation_patterns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shift_rotation_days" (
    "id" UUID NOT NULL,
    "pattern_id" UUID NOT NULL,
    "day_index" INTEGER NOT NULL,
    "target_shift_id" UUID,
    "is_weekly_off" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "shift_rotation_days_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "duty_rosters" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "roster_name" TEXT NOT NULL,
    "period_start" DATE NOT NULL,
    "period_end" DATE NOT NULL,
    "status" "DutyRosterStatus" NOT NULL DEFAULT 'DRAFT',
    "version_number" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "published_by" UUID,
    "published_at" TIMESTAMPTZ(3),
    "cancelled_at" TIMESTAMPTZ(3),
    "cancel_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "duty_rosters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "duty_roster_entries" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "roster_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "department_id" UUID,
    "shift_id" UUID,
    "shift_version_id" UUID,
    "duty_date" DATE NOT NULL,
    "scheduled_start_at" TIMESTAMPTZ(3),
    "scheduled_end_at" TIMESTAMPTZ(3),
    "timezone" TEXT NOT NULL,
    "duty_type" "DutyType" NOT NULL DEFAULT 'REGULAR',
    "status" "DutyRosterEntryStatus" NOT NULL DEFAULT 'SCHEDULED',
    "is_published_active" BOOLEAN NOT NULL DEFAULT false,
    "shift_snapshot" JSONB,
    "policy_snapshot" JSONB,
    "notes" TEXT,
    "assigned_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "duty_roster_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "duty_roster_segments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "roster_entry_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "segment_order" INTEGER NOT NULL,
    "label" TEXT,
    "scheduled_start_at" TIMESTAMPTZ(3) NOT NULL,
    "scheduled_end_at" TIMESTAMPTZ(3) NOT NULL,
    "is_published_active" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "duty_roster_segments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "duty_roster_change_history" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "roster_id" UUID NOT NULL,
    "entry_id" UUID,
    "action" TEXT NOT NULL,
    "changed_by" UUID NOT NULL,
    "reason" TEXT,
    "previous_data" JSONB,
    "new_data" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "duty_roster_change_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "duty_replacements" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "original_entry_id" UUID NOT NULL,
    "replacement_entry_id" UUID NOT NULL,
    "original_employee_profile_id" UUID NOT NULL,
    "new_employee_profile_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "replaced_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "duty_replacements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shift_swap_requests" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "requester_employee_id" UUID NOT NULL,
    "requester_entry_id" UUID NOT NULL,
    "target_employee_id" UUID NOT NULL,
    "target_entry_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "ShiftSwapStatus" NOT NULL DEFAULT 'PENDING_EMPLOYEE_RESPONSE',
    "target_responded_at" TIMESTAMPTZ(3),
    "target_response_note" TEXT,
    "reviewed_by" UUID,
    "reviewed_at" TIMESTAMPTZ(3),
    "review_note" TEXT,
    "cancelled_at" TIMESTAMPTZ(3),
    "expires_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "shift_swap_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "branch_attendance_settings" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "attendance_enabled" BOOLEAN NOT NULL DEFAULT true,
    "network_validation_mode" "AttendanceNetworkMode" NOT NULL DEFAULT 'NONE',
    "gps_required" BOOLEAN,
    "geofence_required" BOOLEAN,
    "max_location_accuracy_meters" INTEGER NOT NULL DEFAULT 100,
    "location_max_age_seconds" INTEGER NOT NULL DEFAULT 120,
    "selfie_required_at_check_in" BOOLEAN,
    "selfie_required_at_check_out" BOOLEAN,
    "office_ip_restriction_enabled" BOOLEAN NOT NULL DEFAULT false,
    "unscheduled_attendance_policy" "UnscheduledAttendancePolicy" NOT NULL DEFAULT 'DISALLOW',
    "early_check_in_window_minutes" INTEGER NOT NULL DEFAULT 60,
    "maximum_late_check_in_minutes" INTEGER NOT NULL DEFAULT 240,
    "max_open_duration_minutes" INTEGER NOT NULL DEFAULT 960,
    "missed_checkout_policy" "MissedCheckoutPolicy" NOT NULL DEFAULT 'MARK_MISSED_FOR_REVIEW',
    "require_end_break_before_checkout" BOOLEAN NOT NULL DEFAULT true,
    "max_breaks_per_shift" INTEGER,
    "max_daily_break_minutes" INTEGER,
    "evidence_retention_days" INTEGER,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "branch_attendance_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "branch_attendance_locations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "location_name" TEXT NOT NULL,
    "latitude" DECIMAL(10,7) NOT NULL,
    "longitude" DECIMAL(10,7) NOT NULL,
    "allowed_radius_meters" INTEGER NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "branch_attendance_locations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "branch_office_networks" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "cidr_or_ip" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "branch_office_networks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_days" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "duty_date" DATE NOT NULL,
    "timezone" TEXT NOT NULL,
    "scheduled_seconds" INTEGER NOT NULL DEFAULT 0,
    "required_working_seconds" INTEGER NOT NULL DEFAULT 0,
    "gross_working_seconds" INTEGER NOT NULL DEFAULT 0,
    "total_break_seconds" INTEGER NOT NULL DEFAULT 0,
    "paid_break_seconds" INTEGER NOT NULL DEFAULT 0,
    "unpaid_break_seconds" INTEGER NOT NULL DEFAULT 0,
    "net_working_seconds" INTEGER NOT NULL DEFAULT 0,
    "late_seconds" INTEGER NOT NULL DEFAULT 0,
    "early_exit_seconds" INTEGER NOT NULL DEFAULT 0,
    "extra_working_seconds" INTEGER NOT NULL DEFAULT 0,
    "excess_break_seconds" INTEGER NOT NULL DEFAULT 0,
    "operational_state" "AttendanceOperationalState" NOT NULL DEFAULT 'NOT_CHECKED_IN',
    "attendance_status" "AttendanceClassification" NOT NULL DEFAULT 'PENDING',
    "is_late" BOOLEAN NOT NULL DEFAULT false,
    "is_early_exit" BOOLEAN NOT NULL DEFAULT false,
    "has_missed_punch" BOOLEAN NOT NULL DEFAULT false,
    "has_open_session" BOOLEAN NOT NULL DEFAULT false,
    "has_excess_break" BOOLEAN NOT NULL DEFAULT false,
    "has_extra_working_time" BOOLEAN NOT NULL DEFAULT false,
    "requires_review" BOOLEAN NOT NULL DEFAULT false,
    "review_reason" TEXT,
    "closed_incomplete_by" UUID,
    "closed_incomplete_at" TIMESTAMPTZ(3),
    "closed_incomplete_reason" TEXT,
    "finalized_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "attendance_days_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_policy_snapshots" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "attendance_day_id" UUID NOT NULL,
    "policy_version_id" UUID,
    "shift_id" UUID,
    "shift_version_id" UUID,
    "timezone" TEXT NOT NULL,
    "snapshot_payload" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendance_policy_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_sessions" (
    "id" UUID NOT NULL,
    "attendance_day_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "roster_entry_id" UUID,
    "roster_segment_id" UUID,
    "check_in_at" TIMESTAMPTZ(3) NOT NULL,
    "check_out_at" TIMESTAMPTZ(3),
    "status" "AttendanceSessionStatus" NOT NULL DEFAULT 'OPEN',
    "check_in_source" "AttendancePunchSource" NOT NULL,
    "check_out_source" "AttendancePunchSource",
    "gross_seconds" INTEGER NOT NULL DEFAULT 0,
    "break_seconds" INTEGER NOT NULL DEFAULT 0,
    "paid_break_seconds" INTEGER NOT NULL DEFAULT 0,
    "unpaid_break_seconds" INTEGER NOT NULL DEFAULT 0,
    "net_working_seconds" INTEGER NOT NULL DEFAULT 0,
    "is_unscheduled" BOOLEAN NOT NULL DEFAULT false,
    "manual_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "attendance_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_punches" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "attendance_session_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "punch_type" "AttendancePunchType" NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL,
    "recorded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "source" "AttendancePunchSource" NOT NULL,
    "recorded_by" UUID NOT NULL,
    "idempotency_key" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendance_punches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_evidence" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "punch_id" UUID NOT NULL,
    "encrypted_location" TEXT,
    "accuracy_meters" DECIMAL(10,2),
    "location_captured_at" TIMESTAMPTZ(3),
    "matched_location_id" UUID,
    "distance_meters" DECIMAL(10,2),
    "geofence_status" "GeofenceValidationStatus" NOT NULL DEFAULT 'NOT_REQUIRED',
    "network_status" "NetworkValidationStatus" NOT NULL DEFAULT 'NOT_REQUIRED',
    "matched_network_label" TEXT,
    "encrypted_selfie_key" TEXT,
    "selfie_mime_type" TEXT,
    "selfie_size_bytes" INTEGER,
    "retention_until" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendance_evidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_idempotency_records" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "actor_user_id" UUID NOT NULL,
    "endpoint" TEXT NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "payload_hash" TEXT NOT NULL,
    "response_status" INTEGER NOT NULL,
    "response_body" JSONB NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendance_idempotency_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_finalization_jobs" (
    "id" UUID NOT NULL,
    "organization_id" UUID,
    "worker_id" TEXT NOT NULL,
    "reference_time" TIMESTAMPTZ(3) NOT NULL,
    "status" "AttendanceFinalizationJobStatus" NOT NULL DEFAULT 'RUNNING',
    "processed_entries" INTEGER NOT NULL DEFAULT 0,
    "finalized_days" INTEGER NOT NULL DEFAULT 0,
    "absent_days" INTEGER NOT NULL DEFAULT 0,
    "missed_checkouts" INTEGER NOT NULL DEFAULT 0,
    "incomplete_days" INTEGER NOT NULL DEFAULT 0,
    "error_count" INTEGER NOT NULL DEFAULT 0,
    "sanitized_errors" JSONB NOT NULL DEFAULT '[]',
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(3),

    CONSTRAINT "attendance_finalization_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "break_types" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID,
    "break_name" TEXT NOT NULL,
    "default_duration_minutes" INTEGER NOT NULL,
    "maximum_duration_minutes" INTEGER,
    "is_paid" BOOLEAN NOT NULL DEFAULT false,
    "requires_reason" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "break_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_breaks" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "attendance_session_id" UUID NOT NULL,
    "break_type_id" UUID NOT NULL,
    "started_at" TIMESTAMPTZ(3) NOT NULL,
    "ended_at" TIMESTAMPTZ(3),
    "duration_seconds" INTEGER NOT NULL DEFAULT 0,
    "allowed_seconds" INTEGER,
    "is_paid" BOOLEAN NOT NULL,
    "reason" TEXT,
    "is_excess" BOOLEAN NOT NULL DEFAULT false,
    "excess_seconds" INTEGER NOT NULL DEFAULT 0,
    "closed_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "attendance_breaks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "shifts_org_state_idx" ON "shifts"("organization_id", "deleted_at", "is_active");

-- CreateIndex
CREATE INDEX "shifts_type_idx" ON "shifts"("shift_type");

-- CreateIndex
CREATE INDEX "shifts_name_idx" ON "shifts"("shift_name");

-- CreateIndex
CREATE UNIQUE INDEX "shifts_org_code_key" ON "shifts"("organization_id", "shift_code");

-- CreateIndex
CREATE INDEX "shift_versions_shift_dates_idx" ON "shift_versions"("shift_id", "effective_from", "effective_to");

-- CreateIndex
CREATE UNIQUE INDEX "shift_versions_shift_version_key" ON "shift_versions"("shift_id", "version_number");

-- CreateIndex
CREATE UNIQUE INDEX "shift_segments_version_order_key" ON "shift_segments"("shift_version_id", "segment_order");

-- CreateIndex
CREATE INDEX "shift_branches_org_branch_idx" ON "shift_branches"("organization_id", "branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "shift_branches_shift_branch_key" ON "shift_branches"("shift_id", "branch_id");

-- CreateIndex
CREATE INDEX "shift_rotation_patterns_org_shift_idx" ON "shift_rotation_patterns"("organization_id", "shift_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "shift_rotation_days_pattern_day_key" ON "shift_rotation_days"("pattern_id", "day_index");

-- CreateIndex
CREATE INDEX "duty_rosters_org_branch_status_idx" ON "duty_rosters"("organization_id", "branch_id", "status");

-- CreateIndex
CREATE INDEX "duty_rosters_period_idx" ON "duty_rosters"("period_start", "period_end");

-- CreateIndex
CREATE INDEX "duty_roster_entries_org_emp_date_idx" ON "duty_roster_entries"("organization_id", "employee_profile_id", "duty_date");

-- CreateIndex
CREATE INDEX "duty_roster_entries_org_branch_date_idx" ON "duty_roster_entries"("organization_id", "branch_id", "duty_date");

-- CreateIndex
CREATE INDEX "duty_roster_entries_roster_status_idx" ON "duty_roster_entries"("roster_id", "status");

-- CreateIndex
CREATE INDEX "duty_roster_entries_emp_active_start_idx" ON "duty_roster_entries"("employee_profile_id", "is_published_active", "scheduled_start_at");

-- CreateIndex
CREATE INDEX "duty_roster_segments_emp_active_idx" ON "duty_roster_segments"("employee_profile_id", "is_published_active", "scheduled_start_at");

-- CreateIndex
CREATE UNIQUE INDEX "duty_roster_segments_entry_order_key" ON "duty_roster_segments"("roster_entry_id", "segment_order");

-- CreateIndex
CREATE INDEX "duty_roster_history_roster_created_idx" ON "duty_roster_change_history"("roster_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "duty_replacements_replacement_entry_id_key" ON "duty_replacements"("replacement_entry_id");

-- CreateIndex
CREATE INDEX "duty_replacements_orig_active_idx" ON "duty_replacements"("original_entry_id", "is_active");

-- CreateIndex
CREATE INDEX "shift_swap_requests_org_status_idx" ON "shift_swap_requests"("organization_id", "status");

-- CreateIndex
CREATE INDEX "shift_swap_requests_req_status_idx" ON "shift_swap_requests"("requester_employee_id", "status");

-- CreateIndex
CREATE INDEX "shift_swap_requests_target_status_idx" ON "shift_swap_requests"("target_employee_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "branch_attendance_settings_branch_id_key" ON "branch_attendance_settings"("branch_id");

-- CreateIndex
CREATE INDEX "branch_attendance_settings_org_idx" ON "branch_attendance_settings"("organization_id");

-- CreateIndex
CREATE INDEX "branch_att_locations_org_branch_idx" ON "branch_attendance_locations"("organization_id", "branch_id", "is_active", "deleted_at");

-- CreateIndex
CREATE INDEX "branch_office_networks_org_branch_idx" ON "branch_office_networks"("organization_id", "branch_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "branch_office_networks_branch_cidr_key" ON "branch_office_networks"("branch_id", "cidr_or_ip");

-- CreateIndex
CREATE INDEX "attendance_days_org_date_status_idx" ON "attendance_days"("organization_id", "duty_date", "attendance_status");

-- CreateIndex
CREATE INDEX "attendance_days_org_branch_date_idx" ON "attendance_days"("organization_id", "branch_id", "duty_date");

-- CreateIndex
CREATE INDEX "attendance_days_org_op_state_idx" ON "attendance_days"("organization_id", "operational_state");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_days_emp_date_key" ON "attendance_days"("employee_profile_id", "duty_date");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_policy_snapshots_attendance_day_id_key" ON "attendance_policy_snapshots"("attendance_day_id");

-- CreateIndex
CREATE INDEX "att_policy_snapshots_org_idx" ON "attendance_policy_snapshots"("organization_id");

-- CreateIndex
CREATE INDEX "attendance_sessions_day_idx" ON "attendance_sessions"("attendance_day_id");

-- CreateIndex
CREATE INDEX "attendance_sessions_org_emp_status_idx" ON "attendance_sessions"("organization_id", "employee_profile_id", "status");

-- CreateIndex
CREATE INDEX "attendance_sessions_org_branch_status_idx" ON "attendance_sessions"("organization_id", "branch_id", "status");

-- CreateIndex
CREATE INDEX "attendance_sessions_roster_entry_idx" ON "attendance_sessions"("roster_entry_id");

-- CreateIndex
CREATE INDEX "attendance_punches_session_occurred_idx" ON "attendance_punches"("attendance_session_id", "occurred_at");

-- CreateIndex
CREATE INDEX "attendance_punches_emp_occurred_idx" ON "attendance_punches"("employee_profile_id", "occurred_at");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_punches_org_idemp_key" ON "attendance_punches"("organization_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_evidence_punch_id_key" ON "attendance_evidence"("punch_id");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_evidence_encrypted_selfie_key_key" ON "attendance_evidence"("encrypted_selfie_key");

-- CreateIndex
CREATE INDEX "attendance_evidence_org_retention_idx" ON "attendance_evidence"("organization_id", "retention_until");

-- CreateIndex
CREATE INDEX "att_idempotency_expires_idx" ON "attendance_idempotency_records"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "att_idempotency_unique_key" ON "attendance_idempotency_records"("organization_id", "actor_user_id", "endpoint", "idempotency_key");

-- CreateIndex
CREATE INDEX "att_finalization_jobs_started_idx" ON "attendance_finalization_jobs"("started_at");

-- CreateIndex
CREATE INDEX "break_types_org_branch_state_idx" ON "break_types"("organization_id", "branch_id", "is_active", "deleted_at");

-- CreateIndex
CREATE INDEX "attendance_breaks_session_started_idx" ON "attendance_breaks"("attendance_session_id", "started_at");

-- CreateIndex
CREATE INDEX "attendance_breaks_org_emp_excess_idx" ON "attendance_breaks"("organization_id", "employee_profile_id", "is_excess");

-- AddForeignKey
ALTER TABLE "shift_code_counters" ADD CONSTRAINT "shift_code_counters_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shifts" ADD CONSTRAINT "shifts_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shifts" ADD CONSTRAINT "shifts_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shifts" ADD CONSTRAINT "shifts_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shifts" ADD CONSTRAINT "shifts_deleted_by_fkey" FOREIGN KEY ("deleted_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_versions" ADD CONSTRAINT "shift_versions_shift_id_fkey" FOREIGN KEY ("shift_id") REFERENCES "shifts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_versions" ADD CONSTRAINT "shift_versions_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_segments" ADD CONSTRAINT "shift_segments_shift_version_id_fkey" FOREIGN KEY ("shift_version_id") REFERENCES "shift_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_branches" ADD CONSTRAINT "shift_branches_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_branches" ADD CONSTRAINT "shift_branches_shift_id_fkey" FOREIGN KEY ("shift_id") REFERENCES "shifts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_branches" ADD CONSTRAINT "shift_branches_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_branches" ADD CONSTRAINT "shift_branches_assigned_by_fkey" FOREIGN KEY ("assigned_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_rotation_patterns" ADD CONSTRAINT "shift_rotation_patterns_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_rotation_patterns" ADD CONSTRAINT "shift_rotation_patterns_shift_id_fkey" FOREIGN KEY ("shift_id") REFERENCES "shifts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_rotation_patterns" ADD CONSTRAINT "shift_rotation_patterns_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_rotation_days" ADD CONSTRAINT "shift_rotation_days_pattern_id_fkey" FOREIGN KEY ("pattern_id") REFERENCES "shift_rotation_patterns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_rotation_days" ADD CONSTRAINT "shift_rotation_days_target_shift_id_fkey" FOREIGN KEY ("target_shift_id") REFERENCES "shifts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duty_rosters" ADD CONSTRAINT "duty_rosters_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duty_rosters" ADD CONSTRAINT "duty_rosters_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duty_rosters" ADD CONSTRAINT "duty_rosters_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duty_rosters" ADD CONSTRAINT "duty_rosters_published_by_fkey" FOREIGN KEY ("published_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duty_roster_entries" ADD CONSTRAINT "duty_roster_entries_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duty_roster_entries" ADD CONSTRAINT "duty_roster_entries_roster_id_fkey" FOREIGN KEY ("roster_id") REFERENCES "duty_rosters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duty_roster_entries" ADD CONSTRAINT "duty_roster_entries_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duty_roster_entries" ADD CONSTRAINT "duty_roster_entries_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duty_roster_entries" ADD CONSTRAINT "duty_roster_entries_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duty_roster_entries" ADD CONSTRAINT "duty_roster_entries_shift_id_fkey" FOREIGN KEY ("shift_id") REFERENCES "shifts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duty_roster_entries" ADD CONSTRAINT "duty_roster_entries_shift_version_id_fkey" FOREIGN KEY ("shift_version_id") REFERENCES "shift_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duty_roster_entries" ADD CONSTRAINT "duty_roster_entries_assigned_by_fkey" FOREIGN KEY ("assigned_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duty_roster_segments" ADD CONSTRAINT "duty_roster_segments_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duty_roster_segments" ADD CONSTRAINT "duty_roster_segments_roster_entry_id_fkey" FOREIGN KEY ("roster_entry_id") REFERENCES "duty_roster_entries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duty_roster_segments" ADD CONSTRAINT "duty_roster_segments_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duty_roster_change_history" ADD CONSTRAINT "duty_roster_change_history_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duty_roster_change_history" ADD CONSTRAINT "duty_roster_change_history_roster_id_fkey" FOREIGN KEY ("roster_id") REFERENCES "duty_rosters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duty_roster_change_history" ADD CONSTRAINT "duty_roster_change_history_changed_by_fkey" FOREIGN KEY ("changed_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duty_replacements" ADD CONSTRAINT "duty_replacements_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duty_replacements" ADD CONSTRAINT "duty_replacements_original_entry_id_fkey" FOREIGN KEY ("original_entry_id") REFERENCES "duty_roster_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duty_replacements" ADD CONSTRAINT "duty_replacements_replacement_entry_id_fkey" FOREIGN KEY ("replacement_entry_id") REFERENCES "duty_roster_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duty_replacements" ADD CONSTRAINT "duty_replacements_original_employee_profile_id_fkey" FOREIGN KEY ("original_employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duty_replacements" ADD CONSTRAINT "duty_replacements_new_employee_profile_id_fkey" FOREIGN KEY ("new_employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duty_replacements" ADD CONSTRAINT "duty_replacements_replaced_by_fkey" FOREIGN KEY ("replaced_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_swap_requests" ADD CONSTRAINT "shift_swap_requests_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_swap_requests" ADD CONSTRAINT "shift_swap_requests_requester_employee_id_fkey" FOREIGN KEY ("requester_employee_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_swap_requests" ADD CONSTRAINT "shift_swap_requests_requester_entry_id_fkey" FOREIGN KEY ("requester_entry_id") REFERENCES "duty_roster_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_swap_requests" ADD CONSTRAINT "shift_swap_requests_target_employee_id_fkey" FOREIGN KEY ("target_employee_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_swap_requests" ADD CONSTRAINT "shift_swap_requests_target_entry_id_fkey" FOREIGN KEY ("target_entry_id") REFERENCES "duty_roster_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_swap_requests" ADD CONSTRAINT "shift_swap_requests_reviewed_by_fkey" FOREIGN KEY ("reviewed_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branch_attendance_settings" ADD CONSTRAINT "branch_attendance_settings_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branch_attendance_settings" ADD CONSTRAINT "branch_attendance_settings_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branch_attendance_settings" ADD CONSTRAINT "branch_attendance_settings_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branch_attendance_locations" ADD CONSTRAINT "branch_attendance_locations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branch_attendance_locations" ADD CONSTRAINT "branch_attendance_locations_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branch_attendance_locations" ADD CONSTRAINT "branch_attendance_locations_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branch_attendance_locations" ADD CONSTRAINT "branch_attendance_locations_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branch_office_networks" ADD CONSTRAINT "branch_office_networks_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branch_office_networks" ADD CONSTRAINT "branch_office_networks_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branch_office_networks" ADD CONSTRAINT "branch_office_networks_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_days" ADD CONSTRAINT "attendance_days_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_days" ADD CONSTRAINT "attendance_days_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_days" ADD CONSTRAINT "attendance_days_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_days" ADD CONSTRAINT "attendance_days_closed_incomplete_by_fkey" FOREIGN KEY ("closed_incomplete_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_policy_snapshots" ADD CONSTRAINT "attendance_policy_snapshots_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_policy_snapshots" ADD CONSTRAINT "attendance_policy_snapshots_attendance_day_id_fkey" FOREIGN KEY ("attendance_day_id") REFERENCES "attendance_days"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_sessions" ADD CONSTRAINT "attendance_sessions_attendance_day_id_fkey" FOREIGN KEY ("attendance_day_id") REFERENCES "attendance_days"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_sessions" ADD CONSTRAINT "attendance_sessions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_sessions" ADD CONSTRAINT "attendance_sessions_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_sessions" ADD CONSTRAINT "attendance_sessions_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_sessions" ADD CONSTRAINT "attendance_sessions_roster_entry_id_fkey" FOREIGN KEY ("roster_entry_id") REFERENCES "duty_roster_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_sessions" ADD CONSTRAINT "attendance_sessions_roster_segment_id_fkey" FOREIGN KEY ("roster_segment_id") REFERENCES "duty_roster_segments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_punches" ADD CONSTRAINT "attendance_punches_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_punches" ADD CONSTRAINT "attendance_punches_attendance_session_id_fkey" FOREIGN KEY ("attendance_session_id") REFERENCES "attendance_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_punches" ADD CONSTRAINT "attendance_punches_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_punches" ADD CONSTRAINT "attendance_punches_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_evidence" ADD CONSTRAINT "attendance_evidence_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_evidence" ADD CONSTRAINT "attendance_evidence_punch_id_fkey" FOREIGN KEY ("punch_id") REFERENCES "attendance_punches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_evidence" ADD CONSTRAINT "attendance_evidence_matched_location_id_fkey" FOREIGN KEY ("matched_location_id") REFERENCES "branch_attendance_locations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_idempotency_records" ADD CONSTRAINT "attendance_idempotency_records_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_idempotency_records" ADD CONSTRAINT "attendance_idempotency_records_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_finalization_jobs" ADD CONSTRAINT "attendance_finalization_jobs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "break_types" ADD CONSTRAINT "break_types_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "break_types" ADD CONSTRAINT "break_types_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "break_types" ADD CONSTRAINT "break_types_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "break_types" ADD CONSTRAINT "break_types_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_breaks" ADD CONSTRAINT "attendance_breaks_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_breaks" ADD CONSTRAINT "attendance_breaks_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_breaks" ADD CONSTRAINT "attendance_breaks_attendance_session_id_fkey" FOREIGN KEY ("attendance_session_id") REFERENCES "attendance_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_breaks" ADD CONSTRAINT "attendance_breaks_break_type_id_fkey" FOREIGN KEY ("break_type_id") REFERENCES "break_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_breaks" ADD CONSTRAINT "attendance_breaks_closed_by_fkey" FOREIGN KEY ("closed_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ==============================================================================
-- Phase 9 PostgreSQL Integrity Constraints, Exclusion Constraints & Triggers
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "btree_gist";

-- Counter safety
ALTER TABLE "shift_code_counters"
  ADD CONSTRAINT "shift_code_counters_last_value_chk" CHECK ("last_value" >= 0);

-- Case-insensitive unique shift name per organization (soft-delete aware)
CREATE UNIQUE INDEX "shifts_org_name_active_unique_idx"
  ON "shifts" ("organization_id", LOWER(BTRIM("shift_name")))
  WHERE "deleted_at" IS NULL;

-- ShiftVersion validity & non-overlapping effective date ranges per shift
ALTER TABLE "shift_versions"
  ADD CONSTRAINT "shift_versions_effective_range_chk"
    CHECK ("effective_to" IS NULL OR "effective_to" >= "effective_from"),
  ADD CONSTRAINT "shift_versions_grace_nonneg_chk"
    CHECK ("grace_period_minutes" IS NULL OR "grace_period_minutes" >= 0),
  ADD CONSTRAINT "shift_versions_break_nonneg_chk"
    CHECK ("default_break_minutes" IS NULL OR "default_break_minutes" >= 0),
  ADD CONSTRAINT "shift_versions_thresholds_chk"
    CHECK (
      "minimum_half_day_minutes" IS NULL
      OR "minimum_full_day_minutes" IS NULL
      OR "minimum_half_day_minutes" <= "minimum_full_day_minutes"
    ),
  ADD CONSTRAINT "shift_versions_no_overlap_excl"
    EXCLUDE USING gist (
      "shift_id" WITH =,
      daterange("effective_from", COALESCE("effective_to", DATE '9999-12-31'), '[]') WITH &&
    );

-- Shift rotation cycle bounds
ALTER TABLE "shift_rotation_patterns"
  ADD CONSTRAINT "shift_rotation_patterns_cycle_chk" CHECK ("cycle_length_days" >= 1 AND "cycle_length_days" <= 366);

ALTER TABLE "shift_rotation_days"
  ADD CONSTRAINT "shift_rotation_days_index_chk" CHECK ("day_index" >= 0),
  ADD CONSTRAINT "shift_rotation_days_target_or_off_chk"
    CHECK (("is_weekly_off" = true AND "target_shift_id" IS NULL) OR ("is_weekly_off" = false AND "target_shift_id" IS NOT NULL));

-- DutyRoster period sanity
ALTER TABLE "duty_rosters"
  ADD CONSTRAINT "duty_rosters_period_chk" CHECK ("period_end" >= "period_start");

-- DutyRosterEntry scheduled time sanity
ALTER TABLE "duty_roster_entries"
  ADD CONSTRAINT "duty_roster_entries_interval_chk"
    CHECK ("scheduled_start_at" IS NULL OR "scheduled_end_at" IS NULL OR "scheduled_end_at" > "scheduled_start_at");

-- DutyRosterSegment half-open interval sanity + cross-branch published overlap EXCLUSION constraint!
ALTER TABLE "duty_roster_segments"
  ADD CONSTRAINT "duty_roster_segments_interval_chk"
    CHECK ("scheduled_end_at" > "scheduled_start_at"),
  ADD CONSTRAINT "duty_roster_segments_no_published_overlap_excl"
    EXCLUDE USING gist (
      "employee_profile_id" WITH =,
      tstzrange("scheduled_start_at", "scheduled_end_at", '[)') WITH &&
    )
    WHERE ("is_published_active" = true);

-- At most one active replacement per original duty entry
CREATE UNIQUE INDEX "duty_replacements_one_active_unique_idx"
  ON "duty_replacements" ("original_entry_id")
  WHERE "is_active" = true;

-- Prevent self-swaps at the database layer
ALTER TABLE "shift_swap_requests"
  ADD CONSTRAINT "shift_swap_requests_no_self_swap_chk"
    CHECK ("requester_employee_id" <> "target_employee_id"),
  ADD CONSTRAINT "shift_swap_requests_distinct_entries_chk"
    CHECK ("requester_entry_id" <> "target_entry_id");

-- Branch attendance location coordinate bounds
ALTER TABLE "branch_attendance_locations"
  ADD CONSTRAINT "branch_att_locations_lat_chk" CHECK ("latitude" >= -90 AND "latitude" <= 90),
  ADD CONSTRAINT "branch_att_locations_lng_chk" CHECK ("longitude" >= -180 AND "longitude" <= 180),
  ADD CONSTRAINT "branch_att_locations_radius_chk" CHECK ("allowed_radius_meters" > 0 AND "allowed_radius_meters" <= 100000);

-- Branch attendance settings bounds
ALTER TABLE "branch_attendance_settings"
  ADD CONSTRAINT "branch_att_settings_accuracy_chk" CHECK ("max_location_accuracy_meters" > 0),
  ADD CONSTRAINT "branch_att_settings_age_chk" CHECK ("location_max_age_seconds" >= 10),
  ADD CONSTRAINT "branch_att_settings_early_window_chk" CHECK ("early_check_in_window_minutes" >= 0),
  ADD CONSTRAINT "branch_att_settings_late_window_chk" CHECK ("maximum_late_check_in_minutes" >= 0),
  ADD CONSTRAINT "branch_att_settings_max_open_chk" CHECK ("max_open_duration_minutes" > 0),
  ADD CONSTRAINT "branch_att_settings_retention_chk" CHECK ("evidence_retention_days" IS NULL OR "evidence_retention_days" > 0);

-- Attendance day non-negative seconds checks
ALTER TABLE "attendance_days"
  ADD CONSTRAINT "attendance_days_seconds_nonneg_chk" CHECK (
    "scheduled_seconds" >= 0
    AND "required_working_seconds" >= 0
    AND "gross_working_seconds" >= 0
    AND "total_break_seconds" >= 0
    AND "paid_break_seconds" >= 0
    AND "unpaid_break_seconds" >= 0
    AND "net_working_seconds" >= 0
    AND "late_seconds" >= 0
    AND "early_exit_seconds" >= 0
    AND "extra_working_seconds" >= 0
    AND "excess_break_seconds" >= 0
  );

-- Attendance sessions: valid interval + AT MOST ONE OPEN SESSION PER EMPLOYEE ACROSS ALL BRANCHES!
ALTER TABLE "attendance_sessions"
  ADD CONSTRAINT "attendance_sessions_interval_chk"
    CHECK ("check_out_at" IS NULL OR "check_out_at" >= "check_in_at"),
  ADD CONSTRAINT "attendance_sessions_seconds_nonneg_chk" CHECK (
    "gross_seconds" >= 0
    AND "break_seconds" >= 0
    AND "paid_break_seconds" >= 0
    AND "unpaid_break_seconds" >= 0
    AND "net_working_seconds" >= 0
  );

CREATE UNIQUE INDEX "attendance_sessions_one_open_per_emp_unique_idx"
  ON "attendance_sessions" ("employee_profile_id")
  WHERE "status" = 'OPEN';

-- BreakType uniqueness & positive durations
CREATE UNIQUE INDEX "break_types_org_default_name_unique_idx"
  ON "break_types" ("organization_id", LOWER(BTRIM("break_name")))
  WHERE "branch_id" IS NULL AND "deleted_at" IS NULL;

CREATE UNIQUE INDEX "break_types_branch_name_unique_idx"
  ON "break_types" ("organization_id", "branch_id", LOWER(BTRIM("break_name")))
  WHERE "branch_id" IS NOT NULL AND "deleted_at" IS NULL;

ALTER TABLE "break_types"
  ADD CONSTRAINT "break_types_duration_chk" CHECK (
    "default_duration_minutes" > 0
    AND ("maximum_duration_minutes" IS NULL OR "maximum_duration_minutes" >= "default_duration_minutes")
  );

-- AttendanceBreak: valid interval + AT MOST ONE OPEN BREAK PER SESSION!
ALTER TABLE "attendance_breaks"
  ADD CONSTRAINT "attendance_breaks_interval_chk"
    CHECK ("ended_at" IS NULL OR "ended_at" >= "started_at"),
  ADD CONSTRAINT "attendance_breaks_seconds_nonneg_chk" CHECK (
    "duration_seconds" >= 0
    AND "excess_seconds" >= 0
  );

CREATE UNIQUE INDEX "attendance_breaks_one_open_per_session_unique_idx"
  ON "attendance_breaks" ("attendance_session_id")
  WHERE "ended_at" IS NULL;

-- Append-only enforcement on attendance_punches (never overwrite or delete raw punch events)
CREATE OR REPLACE FUNCTION prevent_attendance_punch_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'attendance_punches is append-only; % operations are forbidden', TG_OP
    USING ERRCODE = '55000';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "attendance_punches_immutable_trg"
  BEFORE UPDATE OR DELETE ON "attendance_punches"
  FOR EACH ROW
  EXECUTE FUNCTION prevent_attendance_punch_mutation();
