-- CreateEnum
CREATE TYPE "ApprovalRequestType" AS ENUM ('ATTENDANCE_REGULARIZATION', 'OVERTIME', 'LEAVE', 'LEAVE_CANCELLATION', 'LEAVE_ENCASHMENT', 'COMPENSATORY_OFF', 'HOLIDAY_DUTY');

-- CreateEnum
CREATE TYPE "ApprovalWorkflowStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "ApprovalVersionStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "ApprovalApproverType" AS ENUM ('REPORTING_MANAGER', 'DEPARTMENT_HEAD', 'AUTHORIZED_HR', 'AUTHORIZED_ADMIN', 'SUPER_ADMIN', 'SPECIFIC_AUTHORIZED_USER');

-- CreateEnum
CREATE TYPE "ApprovalStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'IN_REVIEW', 'APPROVED', 'REJECTED', 'CHANGES_REQUESTED', 'CANCELLED', 'WITHDRAWN', 'EXPIRED');

-- CreateEnum
CREATE TYPE "ApprovalStepStatus" AS ENUM ('PENDING', 'IN_REVIEW', 'APPROVED', 'REJECTED', 'CHANGES_REQUESTED', 'SKIPPED', 'REASSIGNED', 'ESCALATED');

-- CreateEnum
CREATE TYPE "ApprovalActionType" AS ENUM ('SUBMITTED', 'APPROVED', 'REJECTED', 'CHANGES_REQUESTED', 'REASSIGNED', 'ESCALATED', 'WITHDRAWN', 'CANCELLED', 'RESUBMITTED', 'EXPIRED', 'REMINDER_SENT');

-- CreateEnum
CREATE TYPE "RegularizationCorrectionType" AS ENUM ('MISSED_CHECKIN', 'MISSED_CHECKOUT', 'INCORRECT_CHECKIN', 'INCORRECT_CHECKOUT', 'MISSING_ATTENDANCE', 'MISSING_BREAK', 'INCORRECT_BREAK_TIMING', 'OFFICIAL_OUTSIDE_DUTY', 'TECHNICAL_ISSUE');

-- CreateEnum
CREATE TYPE "RegularizationRequestStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'IN_REVIEW', 'APPROVED', 'REJECTED', 'CHANGES_REQUESTED', 'WITHDRAWN', 'CANCELLED');

-- CreateEnum
CREATE TYPE "OvertimeRoundingMode" AS ENUM ('NONE', 'NEAREST', 'FLOOR', 'CEIL');

-- CreateEnum
CREATE TYPE "OvertimeSettlementMethod" AS ENUM ('PAID_OVERTIME', 'COMPENSATORY_OFF');

-- CreateEnum
CREATE TYPE "OvertimeCategory" AS ENUM ('REGULAR_DAY', 'WEEKLY_OFF', 'PUBLIC_HOLIDAY', 'NIGHT_DUTY');

-- CreateEnum
CREATE TYPE "OvertimeRecordStatus" AS ENUM ('DETECTED', 'PENDING_APPROVAL', 'APPROVED', 'PARTIALLY_APPROVED', 'REJECTED', 'WITHDRAWN', 'SETTLED_PAID', 'SETTLED_COMP_OFF', 'REEVALUATION_REQUIRED');

-- CreateEnum
CREATE TYPE "CompOffCreditStatus" AS ENUM ('PENDING_APPROVAL', 'ACTIVE', 'PARTIALLY_USED', 'FULLY_USED', 'EXPIRED', 'REJECTED', 'REVERSED');

-- CreateEnum
CREATE TYPE "LeavePaymentType" AS ENUM ('PAID', 'UNPAID', 'PARTIALLY_PAID');

-- CreateEnum
CREATE TYPE "LeaveBalanceUnit" AS ENUM ('DAYS', 'HOURS');

-- CreateEnum
CREATE TYPE "LeaveAccrualFrequency" AS ENUM ('NONE', 'ANNUAL', 'MONTHLY', 'QUARTERLY');

-- CreateEnum
CREATE TYPE "LeaveYearType" AS ENUM ('CALENDAR_YEAR', 'FINANCIAL_YEAR', 'CUSTOM');

-- CreateEnum
CREATE TYPE "LeaveDurationType" AS ENUM ('FULL_DAY', 'FIRST_HALF', 'SECOND_HALF', 'HOURLY');

-- CreateEnum
CREATE TYPE "LeaveRequestStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'IN_REVIEW', 'APPROVED', 'REJECTED', 'CHANGES_REQUESTED', 'WITHDRAWN', 'CANCELLED', 'PARTIALLY_CANCELLED');

-- CreateEnum
CREATE TYPE "LeaveLedgerTxnType" AS ENUM ('OPENING_BALANCE', 'ANNUAL_ALLOCATION', 'MONTHLY_ACCRUAL', 'MANUAL_CREDIT', 'MANUAL_DEBIT', 'LEAVE_DEBIT', 'LEAVE_REVERSAL', 'CARRY_FORWARD', 'CARRY_FORWARD_EXPIRY', 'LEAVE_EXPIRY', 'COMP_OFF_CREDIT', 'COMP_OFF_DEBIT', 'ENCASHMENT_RESERVATION', 'ENCASHMENT_REVERSAL', 'ADJUSTMENT');

-- CreateEnum
CREATE TYPE "LeaveCreditLotStatus" AS ENUM ('ACTIVE', 'DEPLETED', 'EXPIRED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "LeaveReservationStatus" AS ENUM ('RESERVED', 'CONSUMED', 'RELEASED');

-- CreateEnum
CREATE TYPE "LeaveEncashmentStatus" AS ENUM ('SUBMITTED', 'IN_REVIEW', 'APPROVED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "HolidayType" AS ENUM ('PUBLIC_HOLIDAY', 'FESTIVAL', 'OPTIONAL', 'RESTRICTED', 'EMERGENCY_CLOSURE', 'HALF_DAY');

-- CreateEnum
CREATE TYPE "HolidayStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'CANCELLED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "OptionalHolidaySelectionStatus" AS ENUM ('PENDING_APPROVAL', 'SELECTED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "HolidayDutyStatus" AS ENUM ('ASSIGNED', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "EffectiveAttendanceStatus" AS ENUM ('PRESENT', 'HALF_DAY', 'ABSENT', 'PAID_LEAVE', 'UNPAID_LEAVE', 'PARTIALLY_PAID_LEAVE', 'HOLIDAY', 'OPTIONAL_HOLIDAY', 'WEEKLY_OFF', 'HOLIDAY_WORKED', 'WEEKLY_OFF_WORKED', 'ON_DUTY', 'INCOMPLETE', 'PENDING_REVIEW');

-- CreateEnum
CREATE TYPE "ReconciliationConflictType" AS ENUM ('WORKED_DURING_LEAVE', 'COMP_OFF_CONSUMED_ADJUSTMENT', 'HOLIDAY_ROSTER_CONFLICT', 'OVERTIME_REEVALUATION', 'PAYROLL_PERIOD_ADJUSTMENT');

-- CreateEnum
CREATE TYPE "ReconciliationConflictStatus" AS ENUM ('OPEN', 'RESOLVED', 'WAIVED');

-- CreateEnum
CREATE TYPE "NotificationDeliveryChannel" AS ENUM ('EMAIL', 'IN_APP');

-- CreateEnum
CREATE TYPE "NotificationDeliveryState" AS ENUM ('PENDING', 'SENT', 'FAILED', 'SKIPPED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'APPROVAL_WORKFLOW_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'APPROVAL_WORKFLOW_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'APPROVAL_WORKFLOW_VERSION_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'APPROVAL_WORKFLOW_PUBLISHED';
ALTER TYPE "AuditAction" ADD VALUE 'APPROVAL_WORKFLOW_STATUS_CHANGED';
ALTER TYPE "AuditAction" ADD VALUE 'APPROVAL_ACTION_TAKEN';
ALTER TYPE "AuditAction" ADD VALUE 'APPROVAL_REASSIGNED';
ALTER TYPE "AuditAction" ADD VALUE 'APPROVAL_ESCALATED';
ALTER TYPE "AuditAction" ADD VALUE 'REGULARIZATION_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'REGULARIZATION_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'REGULARIZATION_SUBMITTED';
ALTER TYPE "AuditAction" ADD VALUE 'REGULARIZATION_WITHDRAWN';
ALTER TYPE "AuditAction" ADD VALUE 'REGULARIZATION_RESUBMITTED';
ALTER TYPE "AuditAction" ADD VALUE 'REGULARIZATION_APPROVED';
ALTER TYPE "AuditAction" ADD VALUE 'REGULARIZATION_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE 'REGULARIZATION_CHANGES_REQUESTED';
ALTER TYPE "AuditAction" ADD VALUE 'ATTENDANCE_ADJUSTMENT_APPLIED';
ALTER TYPE "AuditAction" ADD VALUE 'REGULARIZATION_ATTACHMENT_VIEWED';
ALTER TYPE "AuditAction" ADD VALUE 'OVERTIME_POLICY_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'OVERTIME_POLICY_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'OVERTIME_POLICY_VERSION_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'OVERTIME_POLICY_PUBLISHED';
ALTER TYPE "AuditAction" ADD VALUE 'OVERTIME_DETECTED';
ALTER TYPE "AuditAction" ADD VALUE 'OVERTIME_REQUESTED';
ALTER TYPE "AuditAction" ADD VALUE 'OVERTIME_APPROVED';
ALTER TYPE "AuditAction" ADD VALUE 'OVERTIME_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE 'OVERTIME_WITHDRAWN';
ALTER TYPE "AuditAction" ADD VALUE 'OVERTIME_REEVALUATED';
ALTER TYPE "AuditAction" ADD VALUE 'COMP_OFF_CREDIT_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'COMP_OFF_CREDIT_APPROVED';
ALTER TYPE "AuditAction" ADD VALUE 'COMP_OFF_CREDIT_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE 'COMP_OFF_CREDIT_CONSUMED';
ALTER TYPE "AuditAction" ADD VALUE 'COMP_OFF_CREDIT_EXPIRED';
ALTER TYPE "AuditAction" ADD VALUE 'COMP_OFF_CREDIT_REVERSED';
ALTER TYPE "AuditAction" ADD VALUE 'LEAVE_TYPE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'LEAVE_TYPE_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'LEAVE_TYPE_STATUS_CHANGED';
ALTER TYPE "AuditAction" ADD VALUE 'LEAVE_TYPE_DELETED';
ALTER TYPE "AuditAction" ADD VALUE 'LEAVE_TYPE_RESTORED';
ALTER TYPE "AuditAction" ADD VALUE 'LEAVE_POLICY_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'LEAVE_POLICY_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'LEAVE_POLICY_VERSION_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'LEAVE_POLICY_PUBLISHED';
ALTER TYPE "AuditAction" ADD VALUE 'LEAVE_REQUEST_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'LEAVE_REQUEST_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'LEAVE_REQUEST_SUBMITTED';
ALTER TYPE "AuditAction" ADD VALUE 'LEAVE_REQUEST_WITHDRAWN';
ALTER TYPE "AuditAction" ADD VALUE 'LEAVE_REQUEST_RESUBMITTED';
ALTER TYPE "AuditAction" ADD VALUE 'LEAVE_REQUEST_APPROVED';
ALTER TYPE "AuditAction" ADD VALUE 'LEAVE_REQUEST_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE 'LEAVE_REQUEST_CHANGES_REQUESTED';
ALTER TYPE "AuditAction" ADD VALUE 'LEAVE_REQUEST_CANCELLED';
ALTER TYPE "AuditAction" ADD VALUE 'LEAVE_REQUEST_PARTIALLY_CANCELLED';
ALTER TYPE "AuditAction" ADD VALUE 'LEAVE_ATTACHMENT_UPLOADED';
ALTER TYPE "AuditAction" ADD VALUE 'LEAVE_ATTACHMENT_VIEWED';
ALTER TYPE "AuditAction" ADD VALUE 'LEAVE_BALANCE_ADJUSTED';
ALTER TYPE "AuditAction" ADD VALUE 'LEAVE_ACCRUAL_PROCESSED';
ALTER TYPE "AuditAction" ADD VALUE 'LEAVE_CARRY_FORWARD_PROCESSED';
ALTER TYPE "AuditAction" ADD VALUE 'LEAVE_CREDIT_EXPIRED';
ALTER TYPE "AuditAction" ADD VALUE 'LEAVE_YEAR_CLOSED';
ALTER TYPE "AuditAction" ADD VALUE 'LEAVE_ENCASHMENT_REQUESTED';
ALTER TYPE "AuditAction" ADD VALUE 'LEAVE_ENCASHMENT_APPROVED';
ALTER TYPE "AuditAction" ADD VALUE 'LEAVE_ENCASHMENT_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE 'LEAVE_ENCASHMENT_CANCELLED';
ALTER TYPE "AuditAction" ADD VALUE 'HOLIDAY_CALENDAR_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'HOLIDAY_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'HOLIDAY_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'HOLIDAY_PUBLISHED';
ALTER TYPE "AuditAction" ADD VALUE 'HOLIDAY_CANCELLED';
ALTER TYPE "AuditAction" ADD VALUE 'HOLIDAY_DELETED';
ALTER TYPE "AuditAction" ADD VALUE 'HOLIDAY_RESTORED';
ALTER TYPE "AuditAction" ADD VALUE 'OPTIONAL_HOLIDAY_SELECTED';
ALTER TYPE "AuditAction" ADD VALUE 'OPTIONAL_HOLIDAY_CANCELLED';
ALTER TYPE "AuditAction" ADD VALUE 'HOLIDAY_DUTY_ASSIGNED';
ALTER TYPE "AuditAction" ADD VALUE 'HOLIDAY_IMPORTED';
ALTER TYPE "AuditAction" ADD VALUE 'PHASE10_REPORT_EXPORTED';
ALTER TYPE "AuditAction" ADD VALUE 'ATTENDANCE_RECONCILED';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "HrmsCapability" ADD VALUE 'HR_ATTENDANCE_REGULARIZATION';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_ATTENDANCE_CORRECTION_APPROVAL';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_OVERTIME_MANAGEMENT';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_OVERTIME_APPROVAL';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_OVERTIME_POLICY';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_LEAVE_TYPE_MANAGEMENT';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_LEAVE_POLICY_MANAGEMENT';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_LEAVE_MANAGEMENT';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_LEAVE_APPROVAL';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_LEAVE_BALANCE_MANAGEMENT';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_LEAVE_BALANCE_ADJUSTMENT';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_COMP_OFF_MANAGEMENT';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_COMP_OFF_APPROVAL';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_HOLIDAY_MANAGEMENT';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_HOLIDAY_APPROVAL';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_APPROVAL_WORKFLOW_SETTINGS';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_PHASE10_REPORT_EXPORT';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_LEAVE_SENSITIVE_DOCUMENTS';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_LEAVE_ENCASHMENT_APPROVAL';

-- CreateTable
CREATE TABLE "approval_workflows" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "request_type" "ApprovalRequestType" NOT NULL,
    "workflow_name" TEXT NOT NULL,
    "description" TEXT,
    "branch_id" UUID,
    "department_id" UUID,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "status" "ApprovalWorkflowStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "approval_workflows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_workflow_versions" (
    "id" UUID NOT NULL,
    "workflow_id" UUID NOT NULL,
    "version_number" INTEGER NOT NULL,
    "status" "ApprovalVersionStatus" NOT NULL DEFAULT 'DRAFT',
    "minimum_approval_levels" INTEGER NOT NULL DEFAULT 1,
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "escalation_fallback_type" "ApprovalApproverType",
    "escalation_fallback_user_id" UUID,
    "published_at" TIMESTAMPTZ(3),
    "published_by" UUID,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "approval_workflow_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_workflow_steps" (
    "id" UUID NOT NULL,
    "version_id" UUID NOT NULL,
    "step_order" INTEGER NOT NULL,
    "step_name" TEXT NOT NULL,
    "approver_type" "ApprovalApproverType" NOT NULL,
    "specific_user_id" UUID,
    "required_capability" "HrmsCapability",
    "sla_hours" INTEGER,
    "escalate_after_hours" INTEGER,
    "escalate_to_type" "ApprovalApproverType",
    "escalate_to_user_id" UUID,
    "allow_reassignment" BOOLEAN NOT NULL DEFAULT true,
    "require_comment_on_approve" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "approval_workflow_steps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_requests" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "workflow_id" UUID NOT NULL,
    "workflow_version_id" UUID NOT NULL,
    "workflow_snapshot" JSONB NOT NULL,
    "request_type" "ApprovalRequestType" NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" UUID NOT NULL,
    "branch_id" UUID,
    "department_id" UUID,
    "requester_user_id" UUID NOT NULL,
    "requester_employee_id" UUID,
    "summary" TEXT NOT NULL,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'SUBMITTED',
    "current_step_order" INTEGER NOT NULL DEFAULT 1,
    "total_steps" INTEGER NOT NULL,
    "submitted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(3),
    "row_version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "approval_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_request_steps" (
    "id" UUID NOT NULL,
    "approval_request_id" UUID NOT NULL,
    "step_order" INTEGER NOT NULL,
    "step_name" TEXT NOT NULL,
    "approver_type" "ApprovalApproverType" NOT NULL,
    "assigned_user_id" UUID,
    "required_capability" "HrmsCapability",
    "status" "ApprovalStepStatus" NOT NULL DEFAULT 'PENDING',
    "due_at" TIMESTAMPTZ(3),
    "escalate_at" TIMESTAMPTZ(3),
    "escalated_at" TIMESTAMPTZ(3),
    "escalate_to_type" "ApprovalApproverType",
    "escalate_to_user_id" UUID,
    "acted_by_user_id" UUID,
    "acted_at" TIMESTAMPTZ(3),
    "comment" TEXT,
    "reminder_sent_count" INTEGER NOT NULL DEFAULT 0,
    "last_reminder_sent_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "approval_request_steps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_action_history" (
    "id" UUID NOT NULL,
    "approval_request_id" UUID NOT NULL,
    "step_order" INTEGER,
    "action_type" "ApprovalActionType" NOT NULL,
    "actor_user_id" UUID,
    "from_status" TEXT,
    "to_status" TEXT,
    "comment" TEXT,
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "approval_action_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_regularization_requests" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "attendance_day_id" UUID,
    "attendance_session_id" UUID,
    "roster_entry_id" UUID,
    "duty_date" DATE NOT NULL,
    "correction_type" "RegularizationCorrectionType" NOT NULL,
    "requested_check_in_at" TIMESTAMPTZ(3),
    "requested_check_out_at" TIMESTAMPTZ(3),
    "reason" TEXT NOT NULL,
    "is_late_window_exception" BOOLEAN NOT NULL DEFAULT false,
    "exception_reason" TEXT,
    "source_attendance_snapshot" JSONB,
    "source_updated_at" TIMESTAMPTZ(3),
    "approval_request_id" UUID,
    "status" "RegularizationRequestStatus" NOT NULL DEFAULT 'DRAFT',
    "submitted_at" TIMESTAMPTZ(3),
    "approved_at" TIMESTAMPTZ(3),
    "approved_by" UUID,
    "rejected_at" TIMESTAMPTZ(3),
    "rejection_reason" TEXT,
    "row_version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "attendance_regularization_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_regularization_items" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "item_type" TEXT NOT NULL,
    "target_session_id" UUID,
    "target_break_id" UUID,
    "target_roster_seg_id" UUID,
    "break_type_id" UUID,
    "requested_start_at" TIMESTAMPTZ(3),
    "requested_end_at" TIMESTAMPTZ(3),
    "is_paid_break" BOOLEAN,
    "notes" TEXT,

    CONSTRAINT "attendance_regularization_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_regularization_attachments" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "storage_key" TEXT NOT NULL,
    "original_file_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "file_size" INTEGER NOT NULL,
    "is_encrypted" BOOLEAN NOT NULL DEFAULT false,
    "uploaded_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendance_regularization_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_adjustments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "attendance_day_id" UUID NOT NULL,
    "regularization_id" UUID NOT NULL,
    "duty_date" DATE NOT NULL,
    "applied_by" UUID NOT NULL,
    "applied_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reason" TEXT NOT NULL,
    "revision_number" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendance_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_adjustment_versions" (
    "id" UUID NOT NULL,
    "adjustment_id" UUID NOT NULL,
    "version_number" INTEGER NOT NULL,
    "original_values" JSONB NOT NULL,
    "adjusted_values" JSONB NOT NULL,
    "calculated_before" JSONB NOT NULL,
    "calculated_after" JSONB NOT NULL,
    "effective_intervals" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendance_adjustment_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_reevaluation_records" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "attendance_day_id" UUID NOT NULL,
    "adjustment_id" UUID,
    "duty_date" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "affected_types" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "resolved_by" UUID,
    "resolved_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendance_reevaluation_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "overtime_policies" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID,
    "policy_name" TEXT NOT NULL,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "overtime_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "overtime_policy_versions" (
    "id" UUID NOT NULL,
    "policy_id" UUID NOT NULL,
    "version_number" INTEGER NOT NULL,
    "status" "ApprovalVersionStatus" NOT NULL DEFAULT 'DRAFT',
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "minimum_overtime_minutes" INTEGER NOT NULL DEFAULT 0,
    "maximum_daily_overtime_minutes" INTEGER,
    "maximum_weekly_overtime_minutes" INTEGER,
    "maximum_monthly_overtime_minutes" INTEGER,
    "approval_required" BOOLEAN NOT NULL DEFAULT true,
    "rounding_mode" "OvertimeRoundingMode" NOT NULL DEFAULT 'NONE',
    "rounding_interval_minutes" INTEGER NOT NULL DEFAULT 1,
    "settlement_method" "OvertimeSettlementMethod" NOT NULL DEFAULT 'PAID_OVERTIME',
    "weekday_multiplier" DECIMAL(6,3),
    "weekly_off_multiplier" DECIMAL(6,3),
    "holiday_multiplier" DECIMAL(6,3),
    "night_duty_multiplier" DECIMAL(6,3),
    "category_precedence" "OvertimeCategory"[] DEFAULT ARRAY['PUBLIC_HOLIDAY', 'WEEKLY_OFF', 'NIGHT_DUTY', 'REGULAR_DAY']::"OvertimeCategory"[],
    "comp_off_conversion_rules" JSONB,
    "comp_off_expiry_days" INTEGER,
    "published_at" TIMESTAMPTZ(3),
    "published_by" UUID,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "overtime_policy_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "overtime_eligibility_rules" (
    "id" UUID NOT NULL,
    "policy_id" UUID NOT NULL,
    "branch_id" UUID,
    "department_id" UUID,
    "designation_id" UUID,
    "employment_type" "EmploymentType",
    "shift_id" UUID,
    "employee_profile_id" UUID,
    "is_eligible" BOOLEAN NOT NULL DEFAULT true,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "overtime_eligibility_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "overtime_records" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "attendance_day_id" UUID NOT NULL,
    "attendance_revision" INTEGER NOT NULL DEFAULT 0,
    "duty_date" DATE NOT NULL,
    "overtime_category" "OvertimeCategory" NOT NULL,
    "observed_extra_seconds" INTEGER NOT NULL DEFAULT 0,
    "eligible_overtime_seconds" INTEGER NOT NULL DEFAULT 0,
    "requested_overtime_seconds" INTEGER NOT NULL DEFAULT 0,
    "approved_overtime_seconds" INTEGER NOT NULL DEFAULT 0,
    "rejected_overtime_seconds" INTEGER NOT NULL DEFAULT 0,
    "settlement_method" "OvertimeSettlementMethod" NOT NULL,
    "applicable_multiplier" DECIMAL(6,3),
    "policy_version_id" UUID NOT NULL,
    "approval_request_id" UUID,
    "status" "OvertimeRecordStatus" NOT NULL DEFAULT 'DETECTED',
    "payroll_ready" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "overtime_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "overtime_requests" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "overtime_record_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "requested_seconds" INTEGER NOT NULL,
    "approved_seconds" INTEGER NOT NULL DEFAULT 0,
    "rejected_seconds" INTEGER NOT NULL DEFAULT 0,
    "settlement_method" "OvertimeSettlementMethod" NOT NULL,
    "reason" TEXT NOT NULL,
    "partial_approval_reason" TEXT,
    "rejection_reason" TEXT,
    "exceeds_eligible_exception" BOOLEAN NOT NULL DEFAULT false,
    "approval_request_id" UUID,
    "status" "OvertimeRecordStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
    "submitted_by" UUID NOT NULL,
    "submitted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_at" TIMESTAMPTZ(3),
    "row_version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "overtime_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "overtime_approvals" (
    "id" UUID NOT NULL,
    "overtime_record_id" UUID NOT NULL,
    "approver_user_id" UUID NOT NULL,
    "decision" TEXT NOT NULL,
    "approved_seconds" INTEGER NOT NULL,
    "rejected_seconds" INTEGER NOT NULL,
    "reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "overtime_approvals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "overtime_settlement_allocations" (
    "id" UUID NOT NULL,
    "overtime_record_id" UUID NOT NULL,
    "settlement_method" "OvertimeSettlementMethod" NOT NULL,
    "allocated_seconds" INTEGER NOT NULL,
    "comp_off_credit_id" UUID,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "overtime_settlement_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "comp_off_credits" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "overtime_record_id" UUID,
    "source_duty_date" DATE,
    "credited_units" DECIMAL(10,4) NOT NULL,
    "remaining_units" DECIMAL(10,4) NOT NULL,
    "unit_type" "LeaveBalanceUnit" NOT NULL DEFAULT 'DAYS',
    "available_from" DATE NOT NULL,
    "expires_on" DATE,
    "status" "CompOffCreditStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
    "approval_request_id" UUID,
    "approved_by" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "rejection_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "comp_off_credits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "comp_off_consumptions" (
    "id" UUID NOT NULL,
    "comp_off_credit_id" UUID NOT NULL,
    "leave_request_id" UUID,
    "units" DECIMAL(10,4) NOT NULL,
    "reversed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "comp_off_consumptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_types" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "leave_code" TEXT NOT NULL,
    "leave_name" TEXT NOT NULL,
    "description" TEXT,
    "payment_type" "LeavePaymentType" NOT NULL,
    "paid_percentage" DECIMAL(5,2),
    "balance_unit" "LeaveBalanceUnit" NOT NULL DEFAULT 'DAYS',
    "requires_balance" BOOLEAN NOT NULL DEFAULT true,
    "is_comp_off" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "leave_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_policies" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "leave_type_id" UUID NOT NULL,
    "policy_name" TEXT NOT NULL,
    "description" TEXT,
    "is_org_default" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "leave_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_policy_versions" (
    "id" UUID NOT NULL,
    "policy_id" UUID NOT NULL,
    "version_number" INTEGER NOT NULL,
    "status" "ApprovalVersionStatus" NOT NULL DEFAULT 'DRAFT',
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "eligible_branch_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "eligible_department_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "eligible_designation_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "eligible_employment_types" "EmploymentType"[] DEFAULT ARRAY[]::"EmploymentType"[],
    "override_employee_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "eligibility_after_joining_days" INTEGER NOT NULL DEFAULT 0,
    "probation_eligible" BOOLEAN NOT NULL DEFAULT true,
    "annual_allocation" DECIMAL(10,4) NOT NULL DEFAULT 0,
    "monthly_accrual" DECIMAL(10,4) NOT NULL DEFAULT 0,
    "accrual_frequency" "LeaveAccrualFrequency" NOT NULL DEFAULT 'ANNUAL',
    "joining_date_proration" BOOLEAN NOT NULL DEFAULT true,
    "accrual_credit_day" INTEGER NOT NULL DEFAULT 1,
    "leave_year_type" "LeaveYearType" NOT NULL DEFAULT 'CALENDAR_YEAR',
    "leave_year_start_month" INTEGER NOT NULL DEFAULT 1,
    "leave_year_start_day" INTEGER NOT NULL DEFAULT 1,
    "max_balance" DECIMAL(10,4),
    "max_consecutive_days" DECIMAL(10,4),
    "min_advance_notice_days" INTEGER NOT NULL DEFAULT 0,
    "max_advance_application_days" INTEGER,
    "backdated_allowed" BOOLEAN NOT NULL DEFAULT false,
    "max_backdated_days" INTEGER,
    "half_day_allowed" BOOLEAN NOT NULL DEFAULT true,
    "hourly_leave_allowed" BOOLEAN NOT NULL DEFAULT false,
    "min_hourly_leave_minutes" INTEGER,
    "medical_doc_required_after_days" DECIMAL(10,4),
    "supporting_doc_required" BOOLEAN NOT NULL DEFAULT false,
    "carry_forward_allowed" BOOLEAN NOT NULL DEFAULT false,
    "max_carry_forward" DECIMAL(10,4),
    "carry_forward_expiry_days" INTEGER,
    "encashment_allowed" BOOLEAN NOT NULL DEFAULT false,
    "encashment_min_retained_balance" DECIMAL(10,4) NOT NULL DEFAULT 0,
    "encashment_max_units" DECIMAL(10,4),
    "negative_balance_allowed" BOOLEAN NOT NULL DEFAULT false,
    "max_negative_balance" DECIMAL(10,4) NOT NULL DEFAULT 0,
    "count_weekends" BOOLEAN NOT NULL DEFAULT false,
    "count_holidays" BOOLEAN NOT NULL DEFAULT false,
    "sandwich_policy_enabled" BOOLEAN NOT NULL DEFAULT false,
    "approval_workflow_id" UUID,
    "cancellation_requires_approval" BOOLEAN NOT NULL DEFAULT true,
    "disallowed_combination_type_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "published_at" TIMESTAMPTZ(3),
    "published_by" UUID,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "leave_policy_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_balance_accounts" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "leave_type_id" UUID NOT NULL,
    "leave_year_key" TEXT NOT NULL,
    "balance_unit" "LeaveBalanceUnit" NOT NULL DEFAULT 'DAYS',
    "allocated_units" DECIMAL(12,4) NOT NULL DEFAULT 0,
    "carried_forward_units" DECIMAL(12,4) NOT NULL DEFAULT 0,
    "adjusted_units" DECIMAL(12,4) NOT NULL DEFAULT 0,
    "used_units" DECIMAL(12,4) NOT NULL DEFAULT 0,
    "reserved_units" DECIMAL(12,4) NOT NULL DEFAULT 0,
    "expired_units" DECIMAL(12,4) NOT NULL DEFAULT 0,
    "available_units" DECIMAL(12,4) NOT NULL DEFAULT 0,
    "allocated_seconds" INTEGER NOT NULL DEFAULT 0,
    "used_seconds" INTEGER NOT NULL DEFAULT 0,
    "reserved_seconds" INTEGER NOT NULL DEFAULT 0,
    "available_seconds" INTEGER NOT NULL DEFAULT 0,
    "is_closed" BOOLEAN NOT NULL DEFAULT false,
    "closed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "leave_balance_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_ledger_entries" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "leave_type_id" UUID NOT NULL,
    "transaction_type" "LeaveLedgerTxnType" NOT NULL,
    "units" DECIMAL(12,4) NOT NULL,
    "seconds" INTEGER NOT NULL DEFAULT 0,
    "balance_after_units" DECIMAL(12,4) NOT NULL,
    "idempotency_key" TEXT,
    "source_entity_type" TEXT,
    "source_entity_id" UUID,
    "policy_version_id" UUID,
    "actor_user_id" UUID,
    "reason" TEXT NOT NULL,
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "leave_ledger_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_credit_lots" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "source_type" "LeaveLedgerTxnType" NOT NULL,
    "original_units" DECIMAL(12,4) NOT NULL,
    "remaining_units" DECIMAL(12,4) NOT NULL,
    "effective_from" DATE NOT NULL,
    "expires_on" DATE,
    "is_carry_forward" BOOLEAN NOT NULL DEFAULT false,
    "status" "LeaveCreditLotStatus" NOT NULL DEFAULT 'ACTIVE',
    "source_ledger_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "leave_credit_lots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_reservations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "source_entity_type" TEXT NOT NULL,
    "source_entity_id" UUID NOT NULL,
    "reserved_units" DECIMAL(12,4) NOT NULL,
    "reserved_seconds" INTEGER NOT NULL DEFAULT 0,
    "status" "LeaveReservationStatus" NOT NULL DEFAULT 'RESERVED',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "leave_reservations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_settlement_allocations" (
    "id" UUID NOT NULL,
    "leave_request_id" UUID NOT NULL,
    "credit_lot_id" UUID NOT NULL,
    "units" DECIMAL(12,4) NOT NULL,
    "restored_units" DECIMAL(12,4) NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "leave_settlement_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_year_closures" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "leave_year_key" TEXT NOT NULL,
    "next_leave_year_key" TEXT NOT NULL,
    "processed_employees" INTEGER NOT NULL DEFAULT 0,
    "carried_forward_total" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "expired_total" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "closed_by" UUID,
    "closed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "leave_year_closures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_requests" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "leave_type_id" UUID NOT NULL,
    "leave_policy_version_id" UUID NOT NULL,
    "from_date" DATE NOT NULL,
    "to_date" DATE NOT NULL,
    "duration_type" "LeaveDurationType" NOT NULL DEFAULT 'FULL_DAY',
    "first_day_portion" "LeaveDurationType",
    "last_day_portion" "LeaveDurationType",
    "hourly_start_time" TEXT,
    "hourly_end_time" TEXT,
    "reason" TEXT NOT NULL,
    "emergency_contact" TEXT,
    "handover_details" TEXT,
    "handover_employee_id" UUID,
    "total_leave_units" DECIMAL(10,4) NOT NULL,
    "paid_leave_units" DECIMAL(10,4) NOT NULL DEFAULT 0,
    "unpaid_leave_units" DECIMAL(10,4) NOT NULL DEFAULT 0,
    "total_leave_seconds" INTEGER NOT NULL DEFAULT 0,
    "approval_request_id" UUID,
    "status" "LeaveRequestStatus" NOT NULL DEFAULT 'DRAFT',
    "submitted_at" TIMESTAMPTZ(3),
    "approved_at" TIMESTAMPTZ(3),
    "rejected_at" TIMESTAMPTZ(3),
    "rejection_reason" TEXT,
    "cancelled_at" TIMESTAMPTZ(3),
    "cancellation_reason" TEXT,
    "row_version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "leave_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_request_days" (
    "id" UUID NOT NULL,
    "leave_request_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "business_date" DATE NOT NULL,
    "roster_entry_id" UUID,
    "shift_segment_id" UUID,
    "duration_type" "LeaveDurationType" NOT NULL,
    "interval_start_at" TIMESTAMPTZ(3),
    "interval_end_at" TIMESTAMPTZ(3),
    "work_duration_seconds" INTEGER NOT NULL DEFAULT 0,
    "deduction_units" DECIMAL(10,4) NOT NULL,
    "payment_type" "LeavePaymentType" NOT NULL,
    "is_holiday" BOOLEAN NOT NULL DEFAULT false,
    "is_weekly_off" BOOLEAN NOT NULL DEFAULT false,
    "is_cancelled" BOOLEAN NOT NULL DEFAULT false,
    "is_active_block" BOOLEAN NOT NULL DEFAULT false,
    "policy_version_id" UUID NOT NULL,

    CONSTRAINT "leave_request_days_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_request_attachments" (
    "id" UUID NOT NULL,
    "leave_request_id" UUID NOT NULL,
    "storage_key" TEXT NOT NULL,
    "original_file_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "file_size" INTEGER NOT NULL,
    "is_medical" BOOLEAN NOT NULL DEFAULT false,
    "is_encrypted" BOOLEAN NOT NULL DEFAULT true,
    "uploaded_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "leave_request_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_cancellation_requests" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "leave_request_id" UUID NOT NULL,
    "cancelled_dates" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "is_partial" BOOLEAN NOT NULL DEFAULT false,
    "restored_units" DECIMAL(10,4) NOT NULL DEFAULT 0,
    "reason" TEXT NOT NULL,
    "approval_request_id" UUID,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'SUBMITTED',
    "requested_by" UUID NOT NULL,
    "processed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "leave_cancellation_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_encashment_requests" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "leave_type_id" UUID NOT NULL,
    "leave_year_key" TEXT NOT NULL,
    "requested_units" DECIMAL(10,4) NOT NULL,
    "approved_units" DECIMAL(10,4) NOT NULL DEFAULT 0,
    "reason" TEXT,
    "approval_request_id" UUID,
    "status" "LeaveEncashmentStatus" NOT NULL DEFAULT 'SUBMITTED',
    "payroll_ready" BOOLEAN NOT NULL DEFAULT false,
    "decided_at" TIMESTAMPTZ(3),
    "rejection_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "leave_encashment_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "holiday_calendars" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "calendar_name" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "description" TEXT,
    "max_optional_holidays" INTEGER NOT NULL DEFAULT 0,
    "optional_deadline" DATE,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "holiday_calendars_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "holidays" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "calendar_id" UUID NOT NULL,
    "holiday_name" TEXT NOT NULL,
    "holiday_type" "HolidayType" NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "start_time" TEXT,
    "end_time" TEXT,
    "applicable_state" TEXT,
    "description" TEXT,
    "is_org_wide" BOOLEAN NOT NULL DEFAULT true,
    "is_paid" BOOLEAN NOT NULL DEFAULT true,
    "is_optional" BOOLEAN NOT NULL DEFAULT false,
    "duty_allowed" BOOLEAN NOT NULL DEFAULT false,
    "compensatory_off_eligible" BOOLEAN NOT NULL DEFAULT false,
    "overtime_eligible" BOOLEAN NOT NULL DEFAULT false,
    "status" "HolidayStatus" NOT NULL DEFAULT 'DRAFT',
    "revision_number" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "approved_by" UUID,
    "published_at" TIMESTAMPTZ(3),
    "cancelled_at" TIMESTAMPTZ(3),
    "cancel_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "holidays_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "holiday_branches" (
    "id" UUID NOT NULL,
    "holiday_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "holiday_branches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "holiday_employee_eligibilities" (
    "id" UUID NOT NULL,
    "holiday_id" UUID NOT NULL,
    "employee_profile_id" UUID,
    "department_id" UUID,
    "designation_id" UUID,
    "is_eligible" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "holiday_employee_eligibilities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "optional_holiday_selections" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "holiday_id" UUID NOT NULL,
    "calendar_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "status" "OptionalHolidaySelectionStatus" NOT NULL DEFAULT 'SELECTED',
    "selected_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelled_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "optional_holiday_selections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "holiday_duty_assignments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "holiday_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "roster_entry_id" UUID,
    "duty_date" DATE NOT NULL,
    "duty_role" TEXT,
    "overtime_eligible" BOOLEAN NOT NULL DEFAULT false,
    "compensatory_off_eligible" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "approval_request_id" UUID,
    "status" "HolidayDutyStatus" NOT NULL DEFAULT 'ASSIGNED',
    "assigned_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "holiday_duty_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "holiday_revision_history" (
    "id" UUID NOT NULL,
    "holiday_id" UUID NOT NULL,
    "revision_number" INTEGER NOT NULL,
    "action" TEXT NOT NULL,
    "changed_by" UUID NOT NULL,
    "reason" TEXT,
    "previous_data" JSONB,
    "new_data" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "holiday_revision_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "holiday_import_batches" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "calendar_id" UUID NOT NULL,
    "uploaded_by" UUID NOT NULL,
    "file_name" TEXT NOT NULL,
    "total_rows" INTEGER NOT NULL,
    "valid_rows" INTEGER NOT NULL,
    "error_rows" INTEGER NOT NULL,
    "imported_rows" INTEGER NOT NULL DEFAULT 0,
    "preview_data" JSONB NOT NULL,
    "errors" JSONB NOT NULL DEFAULT '[]',
    "status" TEXT NOT NULL DEFAULT 'PREVIEWED',
    "confirmed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "holiday_import_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "effective_attendance_days" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "attendance_day_id" UUID,
    "duty_date" DATE NOT NULL,
    "effective_classification" "EffectiveAttendanceStatus" NOT NULL,
    "revision_number" INTEGER NOT NULL DEFAULT 1,
    "scheduled_seconds" INTEGER NOT NULL DEFAULT 0,
    "worked_net_seconds" INTEGER NOT NULL DEFAULT 0,
    "paid_break_seconds" INTEGER NOT NULL DEFAULT 0,
    "unpaid_break_seconds" INTEGER NOT NULL DEFAULT 0,
    "paid_leave_units" DECIMAL(10,4) NOT NULL DEFAULT 0,
    "unpaid_leave_units" DECIMAL(10,4) NOT NULL DEFAULT 0,
    "partially_paid_leave_units" DECIMAL(10,4) NOT NULL DEFAULT 0,
    "extra_working_seconds" INTEGER NOT NULL DEFAULT 0,
    "approved_overtime_seconds" INTEGER NOT NULL DEFAULT 0,
    "is_late" BOOLEAN NOT NULL DEFAULT false,
    "is_early_exit" BOOLEAN NOT NULL DEFAULT false,
    "is_holiday" BOOLEAN NOT NULL DEFAULT false,
    "is_weekly_off" BOOLEAN NOT NULL DEFAULT false,
    "has_adjustment" BOOLEAN NOT NULL DEFAULT false,
    "has_unresolved_conflict" BOOLEAN NOT NULL DEFAULT false,
    "interval_breakdown" JSONB NOT NULL DEFAULT '[]',
    "source_revision_refs" JSONB NOT NULL DEFAULT '{}',
    "resolved_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "effective_attendance_days_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reconciliation_conflicts" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "branch_id" UUID,
    "duty_date" DATE NOT NULL,
    "conflict_type" "ReconciliationConflictType" NOT NULL,
    "status" "ReconciliationConflictStatus" NOT NULL DEFAULT 'OPEN',
    "description" TEXT NOT NULL,
    "metadata" JSONB,
    "resolved_by" UUID,
    "resolved_at" TIMESTAMPTZ(3),
    "resolution_note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reconciliation_conflicts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "in_app_notifications" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "recipient_user_id" UUID NOT NULL,
    "event_type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "entity_type" TEXT,
    "entity_id" TEXT,
    "is_read" BOOLEAN NOT NULL DEFAULT false,
    "read_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "in_app_notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_delivery_logs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "channel" "NotificationDeliveryChannel" NOT NULL,
    "event_type" TEXT NOT NULL,
    "recipient_ref" TEXT NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "state" "NotificationDeliveryState" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "sanitized_error" TEXT,
    "sent_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "notification_delivery_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "approval_workflows_org_type_status_idx" ON "approval_workflows"("organization_id", "request_type", "status");

-- CreateIndex
CREATE INDEX "approval_workflows_org_scope_idx" ON "approval_workflows"("organization_id", "branch_id", "department_id");

-- CreateIndex
CREATE INDEX "approval_workflow_versions_lookup_idx" ON "approval_workflow_versions"("workflow_id", "status", "effective_from");

-- CreateIndex
CREATE UNIQUE INDEX "approval_workflow_versions_wf_ver_key" ON "approval_workflow_versions"("workflow_id", "version_number");

-- CreateIndex
CREATE UNIQUE INDEX "approval_workflow_steps_ver_order_key" ON "approval_workflow_steps"("version_id", "step_order");

-- CreateIndex
CREATE INDEX "approval_requests_org_status_type_idx" ON "approval_requests"("organization_id", "status", "request_type");

-- CreateIndex
CREATE INDEX "approval_requests_entity_idx" ON "approval_requests"("organization_id", "entity_type", "entity_id");

-- CreateIndex
CREATE INDEX "approval_requests_requester_idx" ON "approval_requests"("requester_user_id", "status");

-- CreateIndex
CREATE INDEX "approval_request_steps_assigned_status_idx" ON "approval_request_steps"("assigned_user_id", "status");

-- CreateIndex
CREATE INDEX "approval_request_steps_escalation_idx" ON "approval_request_steps"("status", "escalate_at");

-- CreateIndex
CREATE UNIQUE INDEX "approval_request_steps_req_order_key" ON "approval_request_steps"("approval_request_id", "step_order");

-- CreateIndex
CREATE INDEX "approval_action_history_req_created_idx" ON "approval_action_history"("approval_request_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_regularization_requests_approval_request_id_key" ON "attendance_regularization_requests"("approval_request_id");

-- CreateIndex
CREATE INDEX "att_reg_org_emp_date_idx" ON "attendance_regularization_requests"("organization_id", "employee_profile_id", "duty_date");

-- CreateIndex
CREATE INDEX "att_reg_org_branch_status_idx" ON "attendance_regularization_requests"("organization_id", "branch_id", "status");

-- CreateIndex
CREATE INDEX "att_reg_org_status_idx" ON "attendance_regularization_requests"("organization_id", "status");

-- CreateIndex
CREATE INDEX "att_reg_items_req_idx" ON "attendance_regularization_items"("request_id");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_regularization_attachments_storage_key_key" ON "attendance_regularization_attachments"("storage_key");

-- CreateIndex
CREATE INDEX "att_reg_attachments_req_idx" ON "attendance_regularization_attachments"("request_id");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_adjustments_regularization_id_key" ON "attendance_adjustments"("regularization_id");

-- CreateIndex
CREATE INDEX "att_adjustments_day_rev_idx" ON "attendance_adjustments"("attendance_day_id", "revision_number");

-- CreateIndex
CREATE INDEX "att_adjustments_org_emp_date_idx" ON "attendance_adjustments"("organization_id", "employee_profile_id", "duty_date");

-- CreateIndex
CREATE UNIQUE INDEX "att_adj_versions_adj_ver_key" ON "attendance_adjustment_versions"("adjustment_id", "version_number");

-- CreateIndex
CREATE INDEX "att_reeval_org_status_idx" ON "attendance_reevaluation_records"("organization_id", "status");

-- CreateIndex
CREATE INDEX "att_reeval_day_idx" ON "attendance_reevaluation_records"("attendance_day_id");

-- CreateIndex
CREATE INDEX "ot_policies_org_branch_active_idx" ON "overtime_policies"("organization_id", "branch_id", "is_active");

-- CreateIndex
CREATE INDEX "ot_policy_versions_lookup_idx" ON "overtime_policy_versions"("policy_id", "status", "effective_from");

-- CreateIndex
CREATE UNIQUE INDEX "ot_policy_versions_pol_ver_key" ON "overtime_policy_versions"("policy_id", "version_number");

-- CreateIndex
CREATE INDEX "ot_eligibility_rules_policy_idx" ON "overtime_eligibility_rules"("policy_id");

-- CreateIndex
CREATE INDEX "ot_records_org_emp_date_idx" ON "overtime_records"("organization_id", "employee_profile_id", "duty_date");

-- CreateIndex
CREATE INDEX "ot_records_org_branch_status_idx" ON "overtime_records"("organization_id", "branch_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ot_records_day_category_key" ON "overtime_records"("attendance_day_id", "overtime_category");

-- CreateIndex
CREATE UNIQUE INDEX "overtime_requests_approval_request_id_key" ON "overtime_requests"("approval_request_id");

-- CreateIndex
CREATE INDEX "ot_requests_org_status_idx" ON "overtime_requests"("organization_id", "status");

-- CreateIndex
CREATE INDEX "ot_requests_emp_status_idx" ON "overtime_requests"("employee_profile_id", "status");

-- CreateIndex
CREATE INDEX "ot_approvals_record_idx" ON "overtime_approvals"("overtime_record_id");

-- CreateIndex
CREATE UNIQUE INDEX "overtime_settlement_allocations_overtime_record_id_key" ON "overtime_settlement_allocations"("overtime_record_id");

-- CreateIndex
CREATE UNIQUE INDEX "comp_off_credits_overtime_record_id_key" ON "comp_off_credits"("overtime_record_id");

-- CreateIndex
CREATE UNIQUE INDEX "comp_off_credits_approval_request_id_key" ON "comp_off_credits"("approval_request_id");

-- CreateIndex
CREATE INDEX "comp_off_credits_emp_status_exp_idx" ON "comp_off_credits"("organization_id", "employee_profile_id", "status", "expires_on");

-- CreateIndex
CREATE INDEX "comp_off_consumptions_credit_idx" ON "comp_off_consumptions"("comp_off_credit_id");

-- CreateIndex
CREATE INDEX "leave_types_org_state_idx" ON "leave_types"("organization_id", "deleted_at", "is_active");

-- CreateIndex
CREATE INDEX "leave_policies_org_type_idx" ON "leave_policies"("organization_id", "leave_type_id", "is_active");

-- CreateIndex
CREATE INDEX "leave_policy_versions_lookup_idx" ON "leave_policy_versions"("policy_id", "status", "effective_from");

-- CreateIndex
CREATE UNIQUE INDEX "leave_policy_versions_pol_ver_key" ON "leave_policy_versions"("policy_id", "version_number");

-- CreateIndex
CREATE INDEX "leave_balance_accounts_org_type_year_idx" ON "leave_balance_accounts"("organization_id", "leave_type_id", "leave_year_key");

-- CreateIndex
CREATE UNIQUE INDEX "leave_balance_accounts_emp_type_year_key" ON "leave_balance_accounts"("employee_profile_id", "leave_type_id", "leave_year_key");

-- CreateIndex
CREATE INDEX "leave_ledger_entries_acc_created_idx" ON "leave_ledger_entries"("account_id", "created_at");

-- CreateIndex
CREATE INDEX "leave_ledger_entries_org_emp_created_idx" ON "leave_ledger_entries"("organization_id", "employee_profile_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "leave_ledger_entries_org_idemp_key" ON "leave_ledger_entries"("organization_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "leave_credit_lots_acc_status_exp_idx" ON "leave_credit_lots"("account_id", "status", "expires_on");

-- CreateIndex
CREATE INDEX "leave_credit_lots_org_status_exp_idx" ON "leave_credit_lots"("organization_id", "status", "expires_on");

-- CreateIndex
CREATE INDEX "leave_reservations_acc_status_idx" ON "leave_reservations"("account_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "leave_reservations_source_key" ON "leave_reservations"("source_entity_type", "source_entity_id");

-- CreateIndex
CREATE INDEX "leave_settlement_allocations_req_idx" ON "leave_settlement_allocations"("leave_request_id");

-- CreateIndex
CREATE UNIQUE INDEX "leave_year_closures_org_year_key" ON "leave_year_closures"("organization_id", "leave_year_key");

-- CreateIndex
CREATE UNIQUE INDEX "leave_requests_approval_request_id_key" ON "leave_requests"("approval_request_id");

-- CreateIndex
CREATE INDEX "leave_requests_org_emp_dates_idx" ON "leave_requests"("organization_id", "employee_profile_id", "from_date", "to_date");

-- CreateIndex
CREATE INDEX "leave_requests_org_branch_status_idx" ON "leave_requests"("organization_id", "branch_id", "status");

-- CreateIndex
CREATE INDEX "leave_requests_org_status_idx" ON "leave_requests"("organization_id", "status");

-- CreateIndex
CREATE INDEX "leave_request_days_emp_date_active_idx" ON "leave_request_days"("employee_profile_id", "business_date", "is_active_block");

-- CreateIndex
CREATE UNIQUE INDEX "leave_request_days_req_date_dur_key" ON "leave_request_days"("leave_request_id", "business_date", "duration_type");

-- CreateIndex
CREATE UNIQUE INDEX "leave_request_attachments_storage_key_key" ON "leave_request_attachments"("storage_key");

-- CreateIndex
CREATE INDEX "leave_request_attachments_req_idx" ON "leave_request_attachments"("leave_request_id");

-- CreateIndex
CREATE UNIQUE INDEX "leave_cancellation_requests_approval_request_id_key" ON "leave_cancellation_requests"("approval_request_id");

-- CreateIndex
CREATE INDEX "leave_cancel_reqs_leave_idx" ON "leave_cancellation_requests"("leave_request_id");

-- CreateIndex
CREATE UNIQUE INDEX "leave_encashment_requests_approval_request_id_key" ON "leave_encashment_requests"("approval_request_id");

-- CreateIndex
CREATE INDEX "leave_encashment_org_emp_status_idx" ON "leave_encashment_requests"("organization_id", "employee_profile_id", "status");

-- CreateIndex
CREATE INDEX "holiday_calendars_org_year_idx" ON "holiday_calendars"("organization_id", "year");

-- CreateIndex
CREATE INDEX "holidays_org_dates_status_idx" ON "holidays"("organization_id", "start_date", "end_date", "status");

-- CreateIndex
CREATE INDEX "holidays_cal_status_idx" ON "holidays"("calendar_id", "status");

-- CreateIndex
CREATE INDEX "holiday_branches_branch_idx" ON "holiday_branches"("branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "holiday_branches_hol_branch_key" ON "holiday_branches"("holiday_id", "branch_id");

-- CreateIndex
CREATE INDEX "holiday_emp_elig_hol_idx" ON "holiday_employee_eligibilities"("holiday_id");

-- CreateIndex
CREATE INDEX "opt_holiday_sel_emp_cal_status_idx" ON "optional_holiday_selections"("employee_profile_id", "calendar_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "holiday_duty_assignments_approval_request_id_key" ON "holiday_duty_assignments"("approval_request_id");

-- CreateIndex
CREATE INDEX "holiday_duty_org_branch_date_idx" ON "holiday_duty_assignments"("organization_id", "branch_id", "duty_date");

-- CreateIndex
CREATE UNIQUE INDEX "holiday_duty_hol_emp_date_key" ON "holiday_duty_assignments"("holiday_id", "employee_profile_id", "duty_date");

-- CreateIndex
CREATE INDEX "holiday_revision_hol_rev_idx" ON "holiday_revision_history"("holiday_id", "revision_number");

-- CreateIndex
CREATE INDEX "holiday_import_batches_org_status_idx" ON "holiday_import_batches"("organization_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "effective_attendance_days_attendance_day_id_key" ON "effective_attendance_days"("attendance_day_id");

-- CreateIndex
CREATE INDEX "effective_att_days_org_branch_date_idx" ON "effective_attendance_days"("organization_id", "branch_id", "duty_date");

-- CreateIndex
CREATE UNIQUE INDEX "effective_att_days_emp_date_key" ON "effective_attendance_days"("employee_profile_id", "duty_date");

-- CreateIndex
CREATE INDEX "reconciliation_conflicts_org_status_idx" ON "reconciliation_conflicts"("organization_id", "status", "duty_date");

-- CreateIndex
CREATE INDEX "reconciliation_conflicts_emp_date_idx" ON "reconciliation_conflicts"("employee_profile_id", "duty_date");

-- CreateIndex
CREATE INDEX "in_app_notifications_user_read_idx" ON "in_app_notifications"("recipient_user_id", "is_read", "created_at");

-- CreateIndex
CREATE INDEX "in_app_notifications_org_event_idx" ON "in_app_notifications"("organization_id", "event_type");

-- CreateIndex
CREATE INDEX "notif_delivery_logs_state_idx" ON "notification_delivery_logs"("state", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "notif_delivery_logs_idemp_key" ON "notification_delivery_logs"("organization_id", "channel", "idempotency_key");

-- AddForeignKey
ALTER TABLE "approval_workflows" ADD CONSTRAINT "approval_workflows_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_workflows" ADD CONSTRAINT "approval_workflows_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_workflows" ADD CONSTRAINT "approval_workflows_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_workflow_versions" ADD CONSTRAINT "approval_workflow_versions_workflow_id_fkey" FOREIGN KEY ("workflow_id") REFERENCES "approval_workflows"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_workflow_steps" ADD CONSTRAINT "approval_workflow_steps_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "approval_workflow_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_workflow_id_fkey" FOREIGN KEY ("workflow_id") REFERENCES "approval_workflows"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_workflow_version_id_fkey" FOREIGN KEY ("workflow_version_id") REFERENCES "approval_workflow_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_requester_user_id_fkey" FOREIGN KEY ("requester_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_request_steps" ADD CONSTRAINT "approval_request_steps_approval_request_id_fkey" FOREIGN KEY ("approval_request_id") REFERENCES "approval_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_request_steps" ADD CONSTRAINT "approval_request_steps_assigned_user_id_fkey" FOREIGN KEY ("assigned_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_action_history" ADD CONSTRAINT "approval_action_history_approval_request_id_fkey" FOREIGN KEY ("approval_request_id") REFERENCES "approval_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_action_history" ADD CONSTRAINT "approval_action_history_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_regularization_requests" ADD CONSTRAINT "attendance_regularization_requests_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_regularization_requests" ADD CONSTRAINT "attendance_regularization_requests_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_regularization_requests" ADD CONSTRAINT "attendance_regularization_requests_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_regularization_requests" ADD CONSTRAINT "attendance_regularization_requests_attendance_day_id_fkey" FOREIGN KEY ("attendance_day_id") REFERENCES "attendance_days"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_regularization_requests" ADD CONSTRAINT "attendance_regularization_requests_attendance_session_id_fkey" FOREIGN KEY ("attendance_session_id") REFERENCES "attendance_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_regularization_requests" ADD CONSTRAINT "attendance_regularization_requests_roster_entry_id_fkey" FOREIGN KEY ("roster_entry_id") REFERENCES "duty_roster_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_regularization_items" ADD CONSTRAINT "attendance_regularization_items_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "attendance_regularization_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_regularization_attachments" ADD CONSTRAINT "attendance_regularization_attachments_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "attendance_regularization_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_adjustments" ADD CONSTRAINT "attendance_adjustments_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_adjustments" ADD CONSTRAINT "attendance_adjustments_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_adjustments" ADD CONSTRAINT "attendance_adjustments_attendance_day_id_fkey" FOREIGN KEY ("attendance_day_id") REFERENCES "attendance_days"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_adjustments" ADD CONSTRAINT "attendance_adjustments_regularization_id_fkey" FOREIGN KEY ("regularization_id") REFERENCES "attendance_regularization_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_adjustment_versions" ADD CONSTRAINT "attendance_adjustment_versions_adjustment_id_fkey" FOREIGN KEY ("adjustment_id") REFERENCES "attendance_adjustments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_reevaluation_records" ADD CONSTRAINT "attendance_reevaluation_records_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "overtime_policies" ADD CONSTRAINT "overtime_policies_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "overtime_policies" ADD CONSTRAINT "overtime_policies_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "overtime_policy_versions" ADD CONSTRAINT "overtime_policy_versions_policy_id_fkey" FOREIGN KEY ("policy_id") REFERENCES "overtime_policies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "overtime_eligibility_rules" ADD CONSTRAINT "overtime_eligibility_rules_policy_id_fkey" FOREIGN KEY ("policy_id") REFERENCES "overtime_policies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "overtime_records" ADD CONSTRAINT "overtime_records_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "overtime_records" ADD CONSTRAINT "overtime_records_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "overtime_records" ADD CONSTRAINT "overtime_records_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "overtime_records" ADD CONSTRAINT "overtime_records_attendance_day_id_fkey" FOREIGN KEY ("attendance_day_id") REFERENCES "attendance_days"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "overtime_records" ADD CONSTRAINT "overtime_records_policy_version_id_fkey" FOREIGN KEY ("policy_version_id") REFERENCES "overtime_policy_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "overtime_requests" ADD CONSTRAINT "overtime_requests_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "overtime_requests" ADD CONSTRAINT "overtime_requests_overtime_record_id_fkey" FOREIGN KEY ("overtime_record_id") REFERENCES "overtime_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "overtime_requests" ADD CONSTRAINT "overtime_requests_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "overtime_approvals" ADD CONSTRAINT "overtime_approvals_overtime_record_id_fkey" FOREIGN KEY ("overtime_record_id") REFERENCES "overtime_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "overtime_settlement_allocations" ADD CONSTRAINT "overtime_settlement_allocations_overtime_record_id_fkey" FOREIGN KEY ("overtime_record_id") REFERENCES "overtime_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comp_off_credits" ADD CONSTRAINT "comp_off_credits_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comp_off_credits" ADD CONSTRAINT "comp_off_credits_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comp_off_credits" ADD CONSTRAINT "comp_off_credits_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comp_off_credits" ADD CONSTRAINT "comp_off_credits_overtime_record_id_fkey" FOREIGN KEY ("overtime_record_id") REFERENCES "overtime_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comp_off_consumptions" ADD CONSTRAINT "comp_off_consumptions_comp_off_credit_id_fkey" FOREIGN KEY ("comp_off_credit_id") REFERENCES "comp_off_credits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_types" ADD CONSTRAINT "leave_types_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_policies" ADD CONSTRAINT "leave_policies_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_policies" ADD CONSTRAINT "leave_policies_leave_type_id_fkey" FOREIGN KEY ("leave_type_id") REFERENCES "leave_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_policy_versions" ADD CONSTRAINT "leave_policy_versions_policy_id_fkey" FOREIGN KEY ("policy_id") REFERENCES "leave_policies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_balance_accounts" ADD CONSTRAINT "leave_balance_accounts_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_balance_accounts" ADD CONSTRAINT "leave_balance_accounts_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_balance_accounts" ADD CONSTRAINT "leave_balance_accounts_leave_type_id_fkey" FOREIGN KEY ("leave_type_id") REFERENCES "leave_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_ledger_entries" ADD CONSTRAINT "leave_ledger_entries_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_ledger_entries" ADD CONSTRAINT "leave_ledger_entries_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "leave_balance_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_ledger_entries" ADD CONSTRAINT "leave_ledger_entries_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_credit_lots" ADD CONSTRAINT "leave_credit_lots_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_credit_lots" ADD CONSTRAINT "leave_credit_lots_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "leave_balance_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_credit_lots" ADD CONSTRAINT "leave_credit_lots_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_reservations" ADD CONSTRAINT "leave_reservations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_reservations" ADD CONSTRAINT "leave_reservations_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "leave_balance_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_settlement_allocations" ADD CONSTRAINT "leave_settlement_allocations_credit_lot_id_fkey" FOREIGN KEY ("credit_lot_id") REFERENCES "leave_credit_lots"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_year_closures" ADD CONSTRAINT "leave_year_closures_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_handover_employee_id_fkey" FOREIGN KEY ("handover_employee_id") REFERENCES "employee_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_leave_type_id_fkey" FOREIGN KEY ("leave_type_id") REFERENCES "leave_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_leave_policy_version_id_fkey" FOREIGN KEY ("leave_policy_version_id") REFERENCES "leave_policy_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_request_days" ADD CONSTRAINT "leave_request_days_leave_request_id_fkey" FOREIGN KEY ("leave_request_id") REFERENCES "leave_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_request_days" ADD CONSTRAINT "leave_request_days_roster_entry_id_fkey" FOREIGN KEY ("roster_entry_id") REFERENCES "duty_roster_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_request_attachments" ADD CONSTRAINT "leave_request_attachments_leave_request_id_fkey" FOREIGN KEY ("leave_request_id") REFERENCES "leave_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_cancellation_requests" ADD CONSTRAINT "leave_cancellation_requests_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_cancellation_requests" ADD CONSTRAINT "leave_cancellation_requests_leave_request_id_fkey" FOREIGN KEY ("leave_request_id") REFERENCES "leave_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_encashment_requests" ADD CONSTRAINT "leave_encashment_requests_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_encashment_requests" ADD CONSTRAINT "leave_encashment_requests_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_encashment_requests" ADD CONSTRAINT "leave_encashment_requests_leave_type_id_fkey" FOREIGN KEY ("leave_type_id") REFERENCES "leave_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holiday_calendars" ADD CONSTRAINT "holiday_calendars_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holidays" ADD CONSTRAINT "holidays_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holidays" ADD CONSTRAINT "holidays_calendar_id_fkey" FOREIGN KEY ("calendar_id") REFERENCES "holiday_calendars"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holiday_branches" ADD CONSTRAINT "holiday_branches_holiday_id_fkey" FOREIGN KEY ("holiday_id") REFERENCES "holidays"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holiday_branches" ADD CONSTRAINT "holiday_branches_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holiday_employee_eligibilities" ADD CONSTRAINT "holiday_employee_eligibilities_holiday_id_fkey" FOREIGN KEY ("holiday_id") REFERENCES "holidays"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "optional_holiday_selections" ADD CONSTRAINT "optional_holiday_selections_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "optional_holiday_selections" ADD CONSTRAINT "optional_holiday_selections_holiday_id_fkey" FOREIGN KEY ("holiday_id") REFERENCES "holidays"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "optional_holiday_selections" ADD CONSTRAINT "optional_holiday_selections_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holiday_duty_assignments" ADD CONSTRAINT "holiday_duty_assignments_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holiday_duty_assignments" ADD CONSTRAINT "holiday_duty_assignments_holiday_id_fkey" FOREIGN KEY ("holiday_id") REFERENCES "holidays"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holiday_duty_assignments" ADD CONSTRAINT "holiday_duty_assignments_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holiday_duty_assignments" ADD CONSTRAINT "holiday_duty_assignments_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holiday_duty_assignments" ADD CONSTRAINT "holiday_duty_assignments_roster_entry_id_fkey" FOREIGN KEY ("roster_entry_id") REFERENCES "duty_roster_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holiday_revision_history" ADD CONSTRAINT "holiday_revision_history_holiday_id_fkey" FOREIGN KEY ("holiday_id") REFERENCES "holidays"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holiday_import_batches" ADD CONSTRAINT "holiday_import_batches_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "effective_attendance_days" ADD CONSTRAINT "effective_attendance_days_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "effective_attendance_days" ADD CONSTRAINT "effective_attendance_days_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "effective_attendance_days" ADD CONSTRAINT "effective_attendance_days_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "effective_attendance_days" ADD CONSTRAINT "effective_attendance_days_attendance_day_id_fkey" FOREIGN KEY ("attendance_day_id") REFERENCES "attendance_days"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reconciliation_conflicts" ADD CONSTRAINT "reconciliation_conflicts_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reconciliation_conflicts" ADD CONSTRAINT "reconciliation_conflicts_employee_profile_id_fkey" FOREIGN KEY ("employee_profile_id") REFERENCES "employee_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "in_app_notifications" ADD CONSTRAINT "in_app_notifications_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "in_app_notifications" ADD CONSTRAINT "in_app_notifications_recipient_user_id_fkey" FOREIGN KEY ("recipient_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_delivery_logs" ADD CONSTRAINT "notification_delivery_logs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ==============================================================================
-- Phase 10 PostgreSQL Integrity Constraints, Exclusion Constraints & Triggers
-- ==============================================================================

-- 1. Leave Type case-insensitive uniqueness (soft-delete aware) & payment rules
CREATE UNIQUE INDEX "leave_types_org_code_active_unique_idx"
  ON "leave_types" ("organization_id", LOWER(BTRIM("leave_code")))
  WHERE "deleted_at" IS NULL;

CREATE UNIQUE INDEX "leave_types_org_name_active_unique_idx"
  ON "leave_types" ("organization_id", LOWER(BTRIM("leave_name")))
  WHERE "deleted_at" IS NULL;

ALTER TABLE "leave_types"
  ADD CONSTRAINT "leave_types_paid_pct_chk" CHECK (
    ("payment_type" <> 'PARTIALLY_PAID')
    OR ("paid_percentage" IS NOT NULL AND "paid_percentage" > 0 AND "paid_percentage" < 100)
  );

-- 2. Leave Policy Version date integrity & non-overlapping published versions
ALTER TABLE "leave_policy_versions"
  ADD CONSTRAINT "leave_policy_versions_dates_chk"
    CHECK ("effective_to" IS NULL OR "effective_to" >= "effective_from"),
  ADD CONSTRAINT "leave_policy_versions_nonneg_chk" CHECK (
    "annual_allocation" >= 0
    AND "monthly_accrual" >= 0
    AND "eligibility_after_joining_days" >= 0
    AND "min_advance_notice_days" >= 0
    AND "encashment_min_retained_balance" >= 0
    AND "max_negative_balance" >= 0
  ),
  ADD CONSTRAINT "leave_policy_versions_no_published_overlap_excl"
    EXCLUDE USING gist (
      "policy_id" WITH =,
      daterange("effective_from", COALESCE("effective_to", DATE '9999-12-31'), '[]') WITH &&
    )
    WHERE ("status" = 'PUBLISHED');

-- 3. Leave Balance Account & Credit Lot safety checks
ALTER TABLE "leave_balance_accounts"
  ADD CONSTRAINT "leave_balance_accounts_nonneg_chk" CHECK (
    "allocated_units" >= 0
    AND "carried_forward_units" >= 0
    AND "used_units" >= 0
    AND "reserved_units" >= 0
    AND "expired_units" >= 0
    AND "used_seconds" >= 0
    AND "reserved_seconds" >= 0
  );

ALTER TABLE "leave_credit_lots"
  ADD CONSTRAINT "leave_credit_lots_units_chk" CHECK (
    "original_units" >= 0
    AND "remaining_units" >= 0
    AND "remaining_units" <= "original_units"
  );

-- 4. Leave Request & Leave Request Day integrity
ALTER TABLE "leave_requests"
  ADD CONSTRAINT "leave_requests_dates_chk" CHECK ("to_date" >= "from_date"),
  ADD CONSTRAINT "leave_requests_units_nonneg_chk" CHECK (
    "total_leave_units" >= 0
    AND "paid_leave_units" >= 0
    AND "unpaid_leave_units" >= 0
    AND "total_leave_seconds" >= 0
  );

ALTER TABLE "leave_request_days"
  ADD CONSTRAINT "leave_request_days_nonneg_chk" CHECK ("deduction_units" >= 0);

-- Prevent duplicate active same-portion leave blocks per employee per business date
CREATE UNIQUE INDEX "leave_request_days_active_emp_date_dur_unique_idx"
  ON "leave_request_days" ("employee_profile_id", "business_date", "duration_type")
  WHERE "is_active_block" = true;

-- 5. Overtime Policy & Record safety checks
ALTER TABLE "overtime_policy_versions"
  ADD CONSTRAINT "ot_policy_versions_dates_chk"
    CHECK ("effective_to" IS NULL OR "effective_to" >= "effective_from"),
  ADD CONSTRAINT "ot_policy_versions_nonneg_chk" CHECK (
    "minimum_overtime_minutes" >= 0
    AND "rounding_interval_minutes" >= 1
  );

ALTER TABLE "overtime_records"
  ADD CONSTRAINT "ot_records_seconds_nonneg_chk" CHECK (
    "observed_extra_seconds" >= 0
    AND "eligible_overtime_seconds" >= 0
    AND "requested_overtime_seconds" >= 0
    AND "approved_overtime_seconds" >= 0
    AND "rejected_overtime_seconds" >= 0
  );

-- 6. Compensatory Off Credit bounds
ALTER TABLE "comp_off_credits"
  ADD CONSTRAINT "comp_off_credits_units_chk" CHECK (
    "credited_units" >= 0
    AND "remaining_units" >= 0
    AND "remaining_units" <= "credited_units"
  );

-- 7. Holiday date sanity & duplicate optional selection prevention
ALTER TABLE "holidays"
  ADD CONSTRAINT "holidays_dates_chk" CHECK ("end_date" >= "start_date");

CREATE UNIQUE INDEX "opt_holiday_sel_one_active_unique_idx"
  ON "optional_holiday_selections" ("holiday_id", "employee_profile_id")
  WHERE "status" IN ('PENDING_APPROVAL', 'SELECTED');

-- 8. Approval Workflow sanity
ALTER TABLE "approval_workflow_versions"
  ADD CONSTRAINT "approval_wf_versions_min_levels_chk" CHECK ("minimum_approval_levels" >= 1),
  ADD CONSTRAINT "approval_wf_versions_dates_chk" CHECK ("effective_to" IS NULL OR "effective_to" >= "effective_from");

ALTER TABLE "approval_workflow_steps"
  ADD CONSTRAINT "approval_wf_steps_order_chk" CHECK ("step_order" >= 1);

-- 9. Regularization request interval sanity
ALTER TABLE "attendance_regularization_requests"
  ADD CONSTRAINT "att_reg_req_interval_chk" CHECK (
    "requested_check_in_at" IS NULL
    OR "requested_check_out_at" IS NULL
    OR "requested_check_out_at" > "requested_check_in_at"
  );

-- 10. Append-only immutability triggers for audit-critical Phase 10 tables
CREATE OR REPLACE FUNCTION prevent_phase10_append_only_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION '% is append-only; % operations are forbidden', TG_TABLE_NAME, TG_OP
    USING ERRCODE = '55000';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "leave_ledger_entries_immutable_trg"
  BEFORE UPDATE OR DELETE ON "leave_ledger_entries"
  FOR EACH ROW
  EXECUTE FUNCTION prevent_phase10_append_only_mutation();

CREATE TRIGGER "attendance_adjustments_immutable_trg"
  BEFORE UPDATE OR DELETE ON "attendance_adjustments"
  FOR EACH ROW
  EXECUTE FUNCTION prevent_phase10_append_only_mutation();

CREATE TRIGGER "attendance_adjustment_versions_immutable_trg"
  BEFORE UPDATE OR DELETE ON "attendance_adjustment_versions"
  FOR EACH ROW
  EXECUTE FUNCTION prevent_phase10_append_only_mutation();

CREATE TRIGGER "approval_action_history_immutable_trg"
  BEFORE UPDATE OR DELETE ON "approval_action_history"
  FOR EACH ROW
  EXECUTE FUNCTION prevent_phase10_append_only_mutation();
