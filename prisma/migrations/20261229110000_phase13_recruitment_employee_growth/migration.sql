-- CreateEnum
CREATE TYPE "JobOpeningStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'OPEN', 'ON_HOLD', 'CLOSED', 'CANCELLED', 'FILLED');

-- CreateEnum
CREATE TYPE "JobVisibility" AS ENUM ('INTERNAL', 'PUBLIC');

-- CreateEnum
CREATE TYPE "CandidateSource" AS ENUM ('PUBLIC_CAREER_PAGE', 'INTERNAL_APPLICATION', 'EMPLOYEE_REFERRAL', 'MANUAL_HR_ENTRY', 'RECRUITMENT_AGENCY', 'OTHER');

-- CreateEnum
CREATE TYPE "CandidateStage" AS ENUM ('APPLIED', 'SCREENING', 'SHORTLISTED', 'INTERVIEW_SCHEDULED', 'INTERVIEW_COMPLETED', 'SELECTED', 'OFFER_PENDING', 'OFFER_ISSUED', 'OFFER_ACCEPTED', 'OFFER_REJECTED', 'REJECTED', 'WITHDRAWN', 'JOINED');

-- CreateEnum
CREATE TYPE "InterviewMode" AS ENUM ('ONLINE', 'OFFLINE', 'PHONE');

-- CreateEnum
CREATE TYPE "InterviewStatus" AS ENUM ('SCHEDULED', 'RESCHEDULED', 'COMPLETED', 'CANCELLED', 'NO_SHOW');

-- CreateEnum
CREATE TYPE "InterviewRecommendation" AS ENUM ('STRONG_HIRE', 'HIRE', 'HOLD', 'NO_HIRE', 'STRONG_NO_HIRE');

-- CreateEnum
CREATE TYPE "RecruitmentOfferStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'ISSUED', 'ACCEPTED', 'REJECTED', 'REVISED', 'WITHDRAWN', 'EXPIRED');

-- CreateEnum
CREATE TYPE "ProbationStatus" AS ENUM ('ACTIVE', 'REVIEW_DUE', 'EXTENSION_REQUESTED', 'EXTENDED', 'CONFIRMATION_PENDING', 'CONFIRMED', 'NOT_CONFIRMED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ProbationRecommendation" AS ENUM ('CONFIRM', 'EXTEND', 'NOT_CONFIRM');

-- CreateEnum
CREATE TYPE "PerformanceCycleType" AS ENUM ('MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'ANNUAL', 'CUSTOM');

-- CreateEnum
CREATE TYPE "PerformanceCycleStatus" AS ENUM ('DRAFT', 'ACTIVE', 'SELF_REVIEW_OPEN', 'MANAGER_REVIEW_OPEN', 'HR_REVIEW_OPEN', 'COMPLETED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "PerformanceReviewStatus" AS ENUM ('DRAFT', 'SELF_REVIEW_SUBMITTED', 'MANAGER_REVIEW_SUBMITTED', 'HR_REVIEW_SUBMITTED', 'FINALIZED', 'ACKNOWLEDGED');

-- CreateEnum
CREATE TYPE "PipStatus" AS ENUM ('ACTIVE', 'UNDER_REVIEW', 'COMPLETED_SUCCESSFULLY', 'EXTENDED', 'CLOSED_UNSATISFACTORY', 'CANCELLED');

-- CreateEnum
CREATE TYPE "GrowthRequestStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'SCHEDULED', 'APPLIED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "IncrementType" AS ENUM ('PERCENTAGE', 'FIXED_AMOUNT');

-- CreateEnum
CREATE TYPE "TransferType" AS ENUM ('TEMPORARY', 'PERMANENT');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'JOB_OPENING_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'JOB_OPENING_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'JOB_OPENING_SUBMITTED';
ALTER TYPE "AuditAction" ADD VALUE 'JOB_OPENING_APPROVED';
ALTER TYPE "AuditAction" ADD VALUE 'JOB_OPENING_PUBLISHED';
ALTER TYPE "AuditAction" ADD VALUE 'JOB_OPENING_HELD';
ALTER TYPE "AuditAction" ADD VALUE 'JOB_OPENING_CLOSED';
ALTER TYPE "AuditAction" ADD VALUE 'CANDIDATE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'CANDIDATE_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'CANDIDATE_STAGE_CHANGED';
ALTER TYPE "AuditAction" ADD VALUE 'CANDIDATE_DOCUMENT_UPLOADED';
ALTER TYPE "AuditAction" ADD VALUE 'CANDIDATE_RESUME_VIEWED';
ALTER TYPE "AuditAction" ADD VALUE 'INTERVIEW_SCHEDULED';
ALTER TYPE "AuditAction" ADD VALUE 'INTERVIEW_RESCHEDULED';
ALTER TYPE "AuditAction" ADD VALUE 'INTERVIEW_CANCELLED';
ALTER TYPE "AuditAction" ADD VALUE 'INTERVIEW_FEEDBACK_SUBMITTED';
ALTER TYPE "AuditAction" ADD VALUE 'OFFER_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'OFFER_APPROVED';
ALTER TYPE "AuditAction" ADD VALUE 'OFFER_ISSUED';
ALTER TYPE "AuditAction" ADD VALUE 'OFFER_ACCEPTED';
ALTER TYPE "AuditAction" ADD VALUE 'OFFER_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE 'OFFER_WITHDRAWN';
ALTER TYPE "AuditAction" ADD VALUE 'CANDIDATE_CONVERTED_TO_EMPLOYEE';
ALTER TYPE "AuditAction" ADD VALUE 'PROBATION_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'PROBATION_REVIEWED';
ALTER TYPE "AuditAction" ADD VALUE 'PROBATION_EXTENDED';
ALTER TYPE "AuditAction" ADD VALUE 'PROBATION_CONFIRMED';
ALTER TYPE "AuditAction" ADD VALUE 'PROBATION_NOT_CONFIRMED';
ALTER TYPE "AuditAction" ADD VALUE 'PERFORMANCE_CYCLE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'PERFORMANCE_CYCLE_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'PERFORMANCE_TEMPLATE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'EMPLOYEE_GOAL_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'PERFORMANCE_REVIEW_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'PERFORMANCE_SELF_REVIEW_SUBMITTED';
ALTER TYPE "AuditAction" ADD VALUE 'PERFORMANCE_MANAGER_REVIEW_SUBMITTED';
ALTER TYPE "AuditAction" ADD VALUE 'PERFORMANCE_HR_REVIEW_SUBMITTED';
ALTER TYPE "AuditAction" ADD VALUE 'PERFORMANCE_REVIEW_FINALIZED';
ALTER TYPE "AuditAction" ADD VALUE 'PERFORMANCE_REVIEW_ACKNOWLEDGED';
ALTER TYPE "AuditAction" ADD VALUE 'PIP_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'PROMOTION_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'PROMOTION_APPROVED';
ALTER TYPE "AuditAction" ADD VALUE 'PROMOTION_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE 'INCREMENT_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'INCREMENT_APPROVED';
ALTER TYPE "AuditAction" ADD VALUE 'INCREMENT_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE 'TRANSFER_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'TRANSFER_APPROVED';
ALTER TYPE "AuditAction" ADD VALUE 'TRANSFER_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE 'TRANSFER_CANCELLED';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "HrmsCapability" ADD VALUE 'HR_RECRUITMENT';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_JOB_OPENINGS';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_CANDIDATES';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_CANDIDATE_DOCUMENTS';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_INTERVIEWS';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_OFFER_MANAGEMENT';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_PROBATION';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_CONFIRMATION_APPROVAL';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_PERFORMANCE';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_APPRAISAL';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_PROMOTION';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_INCREMENT';
ALTER TYPE "HrmsCapability" ADD VALUE 'HR_TRANSFER';

-- DropIndex
DROP INDEX "payroll_ext_input_src_rev_idx";

-- CreateTable
CREATE TABLE "job_code_counters" (
    "organization_id" UUID NOT NULL,
    "last_number" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "job_code_counters_pkey" PRIMARY KEY ("organization_id")
);

-- CreateTable
CREATE TABLE "job_openings" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "job_code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "department_id" UUID NOT NULL,
    "designation_id" UUID NOT NULL,
    "vacancies" INTEGER NOT NULL,
    "filled_count" INTEGER NOT NULL DEFAULT 0,
    "employment_type" "EmploymentType" NOT NULL,
    "required_qualifications" TEXT,
    "required_experience" TEXT,
    "min_salary" DECIMAL(14,2),
    "max_salary" DECIMAL(14,2),
    "salary_visible" BOOLEAN NOT NULL DEFAULT false,
    "description" TEXT NOT NULL,
    "responsibilities" TEXT,
    "required_skills" JSONB NOT NULL DEFAULT '[]',
    "opening_date" DATE NOT NULL,
    "closing_date" DATE,
    "hiring_manager_id" UUID,
    "hr_owner_id" UUID,
    "visibility" "JobVisibility" NOT NULL DEFAULT 'INTERNAL',
    "website_sources" JSONB NOT NULL DEFAULT '[]',
    "status" "JobOpeningStatus" NOT NULL DEFAULT 'DRAFT',
    "submitted_at" TIMESTAMPTZ(3),
    "approved_by" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "published_at" TIMESTAMPTZ(3),
    "closed_at" TIMESTAMPTZ(3),
    "status_reason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "job_openings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_opening_branches" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "job_opening_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "vacancies" INTEGER NOT NULL DEFAULT 1,
    "filled_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "job_opening_branches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "candidate_profiles" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "full_name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "normalized_email" TEXT NOT NULL,
    "mobile" TEXT NOT NULL,
    "normalized_mobile" TEXT NOT NULL,
    "current_address" TEXT,
    "current_city" TEXT,
    "educational_qualification" TEXT,
    "total_experience_years" DECIMAL(5,2),
    "current_employer" TEXT,
    "current_designation" TEXT,
    "expected_salary" DECIMAL(14,2),
    "notice_period_days" INTEGER,
    "preferred_location" TEXT,
    "privacy_acknowledged" BOOLEAN NOT NULL DEFAULT false,
    "privacy_acknowledged_at" TIMESTAMPTZ(3),
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "candidate_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_applications" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "job_opening_id" UUID NOT NULL,
    "candidate_id" UUID NOT NULL,
    "preferred_branch_id" UUID,
    "source" "CandidateSource" NOT NULL DEFAULT 'MANUAL_HR_ENTRY',
    "website_source" TEXT,
    "referral_employee_id" UUID,
    "referral_notes" TEXT,
    "agency_name" TEXT,
    "stage" "CandidateStage" NOT NULL DEFAULT 'APPLIED',
    "cover_note" TEXT,
    "internal_notes" TEXT,
    "resume_document_id" UUID,
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "job_applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "candidate_documents" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "candidate_id" UUID NOT NULL,
    "application_id" UUID,
    "document_type" TEXT NOT NULL,
    "original_file_name" TEXT NOT NULL,
    "storage_key" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "file_size" INTEGER NOT NULL,
    "is_encrypted" BOOLEAN NOT NULL DEFAULT true,
    "uploaded_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "candidate_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "candidate_stage_history" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "from_stage" "CandidateStage",
    "to_stage" "CandidateStage" NOT NULL,
    "remarks" TEXT,
    "changed_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "candidate_stage_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "interviews" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "round_number" INTEGER NOT NULL DEFAULT 1,
    "round_name" TEXT NOT NULL,
    "interview_type" TEXT NOT NULL,
    "mode" "InterviewMode" NOT NULL DEFAULT 'OFFLINE',
    "meeting_url" TEXT,
    "location" TEXT,
    "branch_id" UUID,
    "scheduled_start_at" TIMESTAMPTZ(3) NOT NULL,
    "scheduled_end_at" TIMESTAMPTZ(3) NOT NULL,
    "status" "InterviewStatus" NOT NULL DEFAULT 'SCHEDULED',
    "attendance_status" TEXT,
    "overall_outcome" TEXT,
    "cancel_reason" TEXT,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "interviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "interview_panel_members" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "interview_id" UUID NOT NULL,
    "interviewer_id" UUID NOT NULL,
    "role_label" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "interview_panel_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "interview_feedbacks" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "interview_id" UUID NOT NULL,
    "interviewer_id" UUID NOT NULL,
    "criteria_scores" JSONB NOT NULL DEFAULT '{}',
    "overall_rating" DECIMAL(4,2),
    "recommendation" "InterviewRecommendation" NOT NULL,
    "strengths" TEXT,
    "concerns" TEXT,
    "remarks" TEXT,
    "submitted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "interview_feedbacks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recruitment_offers" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "offer_number" TEXT NOT NULL,
    "revision_number" INTEGER NOT NULL DEFAULT 1,
    "offered_designation" TEXT NOT NULL,
    "offered_branch_id" UUID NOT NULL,
    "offered_department_id" UUID NOT NULL,
    "offered_annual_ctc" DECIMAL(14,2) NOT NULL,
    "salary_breakdown" JSONB NOT NULL DEFAULT '{}',
    "proposed_joining_date" DATE NOT NULL,
    "valid_until" TIMESTAMPTZ(3) NOT NULL,
    "status" "RecruitmentOfferStatus" NOT NULL DEFAULT 'DRAFT',
    "response_token_hash" TEXT,
    "token_used_at" TIMESTAMPTZ(3),
    "letter_storage_key" TEXT,
    "terms_notes" TEXT,
    "approved_by" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "issued_by" UUID,
    "issued_at" TIMESTAMPTZ(3),
    "responded_at" TIMESTAMPTZ(3),
    "response_remarks" TEXT,
    "withdrawn_reason" TEXT,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "recruitment_offers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "candidate_conversions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "offer_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "employee_code" TEXT NOT NULL,
    "probation_id" UUID,
    "idempotency_key" TEXT NOT NULL,
    "converted_by" UUID NOT NULL,
    "converted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "candidate_conversions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_probations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "department_id" UUID,
    "reporting_manager_id" UUID,
    "joining_date" DATE NOT NULL,
    "start_date" DATE NOT NULL,
    "original_end_date" DATE NOT NULL,
    "current_end_date" DATE NOT NULL,
    "duration_days" INTEGER NOT NULL,
    "status" "ProbationStatus" NOT NULL DEFAULT 'ACTIVE',
    "extension_count" INTEGER NOT NULL DEFAULT 0,
    "confirmation_date" DATE,
    "decision_remarks" TEXT,
    "supporting_doc_key" TEXT,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "employee_probations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "probation_reviews" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "probation_id" UUID NOT NULL,
    "reviewer_id" UUID NOT NULL,
    "reviewer_role" TEXT NOT NULL,
    "review_date" DATE NOT NULL,
    "recommendation" "ProbationRecommendation" NOT NULL,
    "feedback" TEXT NOT NULL,
    "rating" DECIMAL(4,2),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "probation_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "probation_extensions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "probation_id" UUID NOT NULL,
    "previous_end_date" DATE NOT NULL,
    "new_end_date" DATE NOT NULL,
    "extension_days" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "approved_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "probation_extensions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_confirmations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "probation_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "confirmation_date" DATE NOT NULL,
    "letter_number" TEXT NOT NULL,
    "letter_storage_key" TEXT,
    "approved_by" UUID NOT NULL,
    "remarks" TEXT,
    "acknowledged_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_confirmations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "performance_cycles" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "cycle_code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "cycle_type" "PerformanceCycleType" NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "self_review_due" DATE,
    "manager_review_due" DATE,
    "hr_review_due" DATE,
    "status" "PerformanceCycleStatus" NOT NULL DEFAULT 'DRAFT',
    "description" TEXT,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "performance_cycles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "performance_templates" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "template_code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "department_id" UUID,
    "designation_id" UUID,
    "description" TEXT,
    "total_weight" DECIMAL(6,2) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "performance_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "performance_criteria" (
    "id" UUID NOT NULL,
    "template_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "weight" DECIMAL(6,2) NOT NULL,
    "min_score" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "max_score" DECIMAL(6,2) NOT NULL DEFAULT 10,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "performance_criteria_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_goals" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "cycle_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "employee_goals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_kpis" (
    "id" UUID NOT NULL,
    "goal_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "target_value" DECIMAL(14,2) NOT NULL,
    "measurement_unit" TEXT NOT NULL,
    "actual_achievement" DECIMAL(14,2),
    "weight" DECIMAL(6,2) NOT NULL,
    "min_score" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "max_score" DECIMAL(6,2) NOT NULL DEFAULT 10,
    "evidence_key" TEXT,
    "reviewer_remarks" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "employee_kpis_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "performance_reviews" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "cycle_id" UUID NOT NULL,
    "template_id" UUID,
    "employee_profile_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "department_id" UUID,
    "reviewer_id" UUID,
    "hr_reviewer_id" UUID,
    "status" "PerformanceReviewStatus" NOT NULL DEFAULT 'DRAFT',
    "self_score" DECIMAL(6,2),
    "manager_score" DECIMAL(6,2),
    "hr_score" DECIMAL(6,2),
    "final_score" DECIMAL(6,2),
    "self_comments" TEXT,
    "manager_comments" TEXT,
    "hr_comments" TEXT,
    "finalized_by" UUID,
    "finalized_at" TIMESTAMPTZ(3),
    "acknowledged_at" TIMESTAMPTZ(3),
    "acknowledge_note" TEXT,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "performance_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "performance_review_responses" (
    "id" UUID NOT NULL,
    "review_id" UUID NOT NULL,
    "stage" TEXT NOT NULL,
    "criteria_id" UUID,
    "kpi_id" UUID,
    "label" TEXT NOT NULL,
    "weight" DECIMAL(6,2) NOT NULL,
    "score" DECIMAL(6,2) NOT NULL,
    "max_score" DECIMAL(6,2) NOT NULL,
    "remarks" TEXT,
    "submitted_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "performance_review_responses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "performance_ratings" (
    "id" UUID NOT NULL,
    "review_id" UUID NOT NULL,
    "rating_code" TEXT NOT NULL,
    "rating_label" TEXT NOT NULL,
    "weighted_score" DECIMAL(6,2) NOT NULL,
    "assigned_by" UUID NOT NULL,
    "assigned_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "performance_ratings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "performance_improvement_plans" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "review_id" UUID,
    "manager_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "objectives" TEXT NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "status" "PipStatus" NOT NULL DEFAULT 'ACTIVE',
    "outcome_notes" TEXT,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "performance_improvement_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appraisal_recommendations" (
    "id" UUID NOT NULL,
    "review_id" UUID NOT NULL,
    "recommendation_type" TEXT NOT NULL,
    "details" TEXT NOT NULL,
    "recommended_amount" DECIMAL(14,2),
    "recommended_pct" DECIMAL(6,2),
    "recommended_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "appraisal_recommendations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_promotions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "from_branch_id" UUID NOT NULL,
    "from_department_id" UUID,
    "from_designation_id" UUID,
    "from_designation_name" TEXT NOT NULL,
    "to_branch_id" UUID NOT NULL,
    "to_department_id" UUID NOT NULL,
    "to_designation_id" UUID NOT NULL,
    "to_designation_name" TEXT NOT NULL,
    "effective_date" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "GrowthRequestStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
    "letter_number" TEXT,
    "letter_storage_key" TEXT,
    "id_card_regen_required" BOOLEAN NOT NULL DEFAULT true,
    "approved_by" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "rejected_by" UUID,
    "rejected_at" TIMESTAMPTZ(3),
    "decision_remarks" TEXT,
    "applied_at" TIMESTAMPTZ(3),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "employee_promotions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_increments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "increment_type" "IncrementType" NOT NULL,
    "increment_value" DECIMAL(14,2) NOT NULL,
    "previous_monthly_gross" DECIMAL(14,2) NOT NULL,
    "increment_monthly_amount" DECIMAL(14,2) NOT NULL,
    "new_monthly_gross" DECIMAL(14,2) NOT NULL,
    "effective_date" DATE NOT NULL,
    "is_retroactive" BOOLEAN NOT NULL DEFAULT false,
    "arrears_required" BOOLEAN NOT NULL DEFAULT false,
    "reason" TEXT NOT NULL,
    "status" "GrowthRequestStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
    "salary_revision_id" UUID,
    "letter_number" TEXT,
    "letter_storage_key" TEXT,
    "approved_by" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "rejected_by" UUID,
    "rejected_at" TIMESTAMPTZ(3),
    "decision_remarks" TEXT,
    "applied_at" TIMESTAMPTZ(3),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "employee_increments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_transfers" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "transfer_type" "TransferType" NOT NULL,
    "from_branch_id" UUID NOT NULL,
    "from_department_id" UUID,
    "from_designation_id" UUID,
    "from_manager_id" UUID,
    "to_branch_id" UUID NOT NULL,
    "to_department_id" UUID NOT NULL,
    "to_designation_id" UUID NOT NULL,
    "to_manager_id" UUID,
    "effective_date" DATE NOT NULL,
    "end_date" DATE,
    "reason" TEXT NOT NULL,
    "status" "GrowthRequestStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
    "letter_number" TEXT,
    "letter_storage_key" TEXT,
    "id_card_regen_required" BOOLEAN NOT NULL DEFAULT true,
    "approved_by" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "rejected_by" UUID,
    "rejected_at" TIMESTAMPTZ(3),
    "cancelled_by" UUID,
    "cancelled_at" TIMESTAMPTZ(3),
    "decision_remarks" TEXT,
    "applied_at" TIMESTAMPTZ(3),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "employee_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_employment_history" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_profile_id" UUID NOT NULL,
    "event_type" TEXT NOT NULL,
    "effective_date" DATE NOT NULL,
    "branch_id" UUID,
    "department_id" UUID,
    "designation_id" UUID,
    "reference_type" TEXT,
    "reference_id" UUID,
    "summary" TEXT NOT NULL,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "recorded_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_employment_history_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "job_openings_org_status_vis_idx" ON "job_openings"("organization_id", "status", "visibility");

-- CreateIndex
CREATE INDEX "job_openings_org_dept_idx" ON "job_openings"("organization_id", "department_id");

-- CreateIndex
CREATE UNIQUE INDEX "job_openings_org_code_key" ON "job_openings"("organization_id", "job_code");

-- CreateIndex
CREATE INDEX "job_opening_branches_org_branch_idx" ON "job_opening_branches"("organization_id", "branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "job_opening_branches_job_branch_key" ON "job_opening_branches"("job_opening_id", "branch_id");

-- CreateIndex
CREATE INDEX "candidate_profiles_org_mobile_idx" ON "candidate_profiles"("organization_id", "normalized_mobile");

-- CreateIndex
CREATE UNIQUE INDEX "candidate_profiles_org_email_key" ON "candidate_profiles"("organization_id", "normalized_email");

-- CreateIndex
CREATE INDEX "job_applications_org_stage_idx" ON "job_applications"("organization_id", "stage");

-- CreateIndex
CREATE INDEX "job_applications_candidate_idx" ON "job_applications"("candidate_id");

-- CreateIndex
CREATE UNIQUE INDEX "job_applications_job_candidate_key" ON "job_applications"("job_opening_id", "candidate_id");

-- CreateIndex
CREATE UNIQUE INDEX "candidate_documents_storage_key_key" ON "candidate_documents"("storage_key");

-- CreateIndex
CREATE INDEX "candidate_docs_org_cand_idx" ON "candidate_documents"("organization_id", "candidate_id");

-- CreateIndex
CREATE INDEX "cand_stage_hist_app_idx" ON "candidate_stage_history"("application_id", "created_at");

-- CreateIndex
CREATE INDEX "interviews_org_start_idx" ON "interviews"("organization_id", "scheduled_start_at");

-- CreateIndex
CREATE INDEX "interviews_app_idx" ON "interviews"("application_id");

-- CreateIndex
CREATE INDEX "interview_panel_org_user_idx" ON "interview_panel_members"("organization_id", "interviewer_id");

-- CreateIndex
CREATE UNIQUE INDEX "interview_panel_int_user_key" ON "interview_panel_members"("interview_id", "interviewer_id");

-- CreateIndex
CREATE INDEX "interview_feedback_org_idx" ON "interview_feedbacks"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "interview_feedback_int_user_key" ON "interview_feedbacks"("interview_id", "interviewer_id");

-- CreateIndex
CREATE UNIQUE INDEX "recruitment_offers_response_token_hash_key" ON "recruitment_offers"("response_token_hash");

-- CreateIndex
CREATE INDEX "recruitment_offers_app_status_idx" ON "recruitment_offers"("application_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "recruitment_offers_org_num_key" ON "recruitment_offers"("organization_id", "offer_number");

-- CreateIndex
CREATE UNIQUE INDEX "candidate_conversions_application_id_key" ON "candidate_conversions"("application_id");

-- CreateIndex
CREATE UNIQUE INDEX "candidate_conversions_employee_profile_id_key" ON "candidate_conversions"("employee_profile_id");

-- CreateIndex
CREATE UNIQUE INDEX "candidate_conversions_idempotency_key_key" ON "candidate_conversions"("idempotency_key");

-- CreateIndex
CREATE INDEX "candidate_conversions_org_idx" ON "candidate_conversions"("organization_id");

-- CreateIndex
CREATE INDEX "employee_probations_org_status_end_idx" ON "employee_probations"("organization_id", "status", "current_end_date");

-- CreateIndex
CREATE INDEX "employee_probations_emp_idx" ON "employee_probations"("employee_profile_id");

-- CreateIndex
CREATE INDEX "probation_reviews_prob_idx" ON "probation_reviews"("probation_id");

-- CreateIndex
CREATE INDEX "probation_extensions_prob_idx" ON "probation_extensions"("probation_id");

-- CreateIndex
CREATE UNIQUE INDEX "employee_confirmations_probation_id_key" ON "employee_confirmations"("probation_id");

-- CreateIndex
CREATE INDEX "employee_confirmations_emp_idx" ON "employee_confirmations"("employee_profile_id");

-- CreateIndex
CREATE UNIQUE INDEX "employee_confirmations_org_letter_key" ON "employee_confirmations"("organization_id", "letter_number");

-- CreateIndex
CREATE INDEX "perf_cycles_org_status_idx" ON "performance_cycles"("organization_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "perf_cycles_org_code_key" ON "performance_cycles"("organization_id", "cycle_code");

-- CreateIndex
CREATE UNIQUE INDEX "perf_templates_org_code_key" ON "performance_templates"("organization_id", "template_code");

-- CreateIndex
CREATE INDEX "perf_criteria_tmpl_idx" ON "performance_criteria"("template_id");

-- CreateIndex
CREATE INDEX "emp_goals_org_emp_cycle_idx" ON "employee_goals"("organization_id", "employee_profile_id", "cycle_id");

-- CreateIndex
CREATE INDEX "emp_kpis_goal_idx" ON "employee_kpis"("goal_id");

-- CreateIndex
CREATE INDEX "perf_reviews_org_branch_status_idx" ON "performance_reviews"("organization_id", "branch_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "perf_reviews_cycle_emp_key" ON "performance_reviews"("cycle_id", "employee_profile_id");

-- CreateIndex
CREATE INDEX "perf_review_resp_rev_stage_idx" ON "performance_review_responses"("review_id", "stage");

-- CreateIndex
CREATE UNIQUE INDEX "performance_ratings_review_id_key" ON "performance_ratings"("review_id");

-- CreateIndex
CREATE INDEX "pips_org_emp_status_idx" ON "performance_improvement_plans"("organization_id", "employee_profile_id", "status");

-- CreateIndex
CREATE INDEX "appraisal_recs_rev_idx" ON "appraisal_recommendations"("review_id");

-- CreateIndex
CREATE INDEX "emp_promotions_org_emp_status_idx" ON "employee_promotions"("organization_id", "employee_profile_id", "status");

-- CreateIndex
CREATE INDEX "emp_increments_org_emp_status_idx" ON "employee_increments"("organization_id", "employee_profile_id", "status");

-- CreateIndex
CREATE INDEX "emp_transfers_org_emp_status_idx" ON "employee_transfers"("organization_id", "employee_profile_id", "status");

-- CreateIndex
CREATE INDEX "emp_hist_org_emp_date_idx" ON "employee_employment_history"("organization_id", "employee_profile_id", "effective_date");

-- AddForeignKey
ALTER TABLE "job_code_counters" ADD CONSTRAINT "job_code_counters_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_openings" ADD CONSTRAINT "job_openings_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_opening_branches" ADD CONSTRAINT "job_opening_branches_job_opening_id_fkey" FOREIGN KEY ("job_opening_id") REFERENCES "job_openings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidate_profiles" ADD CONSTRAINT "candidate_profiles_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_applications" ADD CONSTRAINT "job_applications_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_applications" ADD CONSTRAINT "job_applications_job_opening_id_fkey" FOREIGN KEY ("job_opening_id") REFERENCES "job_openings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_applications" ADD CONSTRAINT "job_applications_candidate_id_fkey" FOREIGN KEY ("candidate_id") REFERENCES "candidate_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidate_documents" ADD CONSTRAINT "candidate_documents_candidate_id_fkey" FOREIGN KEY ("candidate_id") REFERENCES "candidate_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidate_stage_history" ADD CONSTRAINT "candidate_stage_history_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "job_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "interviews" ADD CONSTRAINT "interviews_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "interviews" ADD CONSTRAINT "interviews_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "job_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "interview_panel_members" ADD CONSTRAINT "interview_panel_members_interview_id_fkey" FOREIGN KEY ("interview_id") REFERENCES "interviews"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "interview_feedbacks" ADD CONSTRAINT "interview_feedbacks_interview_id_fkey" FOREIGN KEY ("interview_id") REFERENCES "interviews"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recruitment_offers" ADD CONSTRAINT "recruitment_offers_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recruitment_offers" ADD CONSTRAINT "recruitment_offers_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "job_applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidate_conversions" ADD CONSTRAINT "candidate_conversions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidate_conversions" ADD CONSTRAINT "candidate_conversions_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "job_applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_probations" ADD CONSTRAINT "employee_probations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "probation_reviews" ADD CONSTRAINT "probation_reviews_probation_id_fkey" FOREIGN KEY ("probation_id") REFERENCES "employee_probations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "probation_extensions" ADD CONSTRAINT "probation_extensions_probation_id_fkey" FOREIGN KEY ("probation_id") REFERENCES "employee_probations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_confirmations" ADD CONSTRAINT "employee_confirmations_probation_id_fkey" FOREIGN KEY ("probation_id") REFERENCES "employee_probations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_cycles" ADD CONSTRAINT "performance_cycles_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_templates" ADD CONSTRAINT "performance_templates_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_criteria" ADD CONSTRAINT "performance_criteria_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "performance_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_goals" ADD CONSTRAINT "employee_goals_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_goals" ADD CONSTRAINT "employee_goals_cycle_id_fkey" FOREIGN KEY ("cycle_id") REFERENCES "performance_cycles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_kpis" ADD CONSTRAINT "employee_kpis_goal_id_fkey" FOREIGN KEY ("goal_id") REFERENCES "employee_goals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_reviews" ADD CONSTRAINT "performance_reviews_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_reviews" ADD CONSTRAINT "performance_reviews_cycle_id_fkey" FOREIGN KEY ("cycle_id") REFERENCES "performance_cycles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_reviews" ADD CONSTRAINT "performance_reviews_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "performance_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_review_responses" ADD CONSTRAINT "performance_review_responses_review_id_fkey" FOREIGN KEY ("review_id") REFERENCES "performance_reviews"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_ratings" ADD CONSTRAINT "performance_ratings_review_id_fkey" FOREIGN KEY ("review_id") REFERENCES "performance_reviews"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_improvement_plans" ADD CONSTRAINT "performance_improvement_plans_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appraisal_recommendations" ADD CONSTRAINT "appraisal_recommendations_review_id_fkey" FOREIGN KEY ("review_id") REFERENCES "performance_reviews"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_promotions" ADD CONSTRAINT "employee_promotions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_increments" ADD CONSTRAINT "employee_increments_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_transfers" ADD CONSTRAINT "employee_transfers_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_employment_history" ADD CONSTRAINT "employee_employment_history_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

