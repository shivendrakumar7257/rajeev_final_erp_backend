import { z } from 'zod';
import { ISO_DATE_REGEX, UUID_REGEX } from '../hrms.constants.js';

const uuid = z.string().regex(UUID_REGEX, 'Must be a valid UUID');
const isoDate = z.string().regex(ISO_DATE_REGEX, 'Must be YYYY-MM-DD');
const moneyStr = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((v) => /^\d+(\.\d{1,2})?$/.test(v), 'Must be a valid non-negative monetary amount');

export const idParamSchema = z.object({ id: uuid });

export const createJobOpeningSchema = z.object({
  title: z.string().trim().min(2).max(160),
  departmentId: uuid,
  designationId: uuid,
  branchIds: z.array(uuid).min(1).max(50).optional(),
  branches: z
    .array(z.object({ branchId: uuid, vacancies: z.number().int().min(1).max(500) }))
    .min(1)
    .max(50)
    .optional(),
  vacancies: z.number().int().min(1).max(500),
  employmentType: z.enum(['FULL_TIME', 'PART_TIME', 'CONTRACT', 'CONSULTANT', 'INTERN']),
  requiredQualifications: z.string().trim().max(2000).optional(),
  requiredExperience: z.string().trim().max(200).optional(),
  minSalary: moneyStr.optional(),
  maxSalary: moneyStr.optional(),
  salaryVisible: z.boolean().optional().default(false),
  description: z.string().trim().min(10).max(10000),
  responsibilities: z.string().trim().max(10000).optional(),
  requiredSkills: z.array(z.string().trim().min(1).max(80)).max(50).optional().default([]),
  openingDate: isoDate,
  closingDate: isoDate.optional(),
  hiringManagerId: uuid.optional(),
  hrOwnerId: uuid.optional(),
  visibility: z.enum(['INTERNAL', 'PUBLIC']).optional().default('INTERNAL'),
  websiteSources: z.array(z.string().trim().min(1).max(100)).max(20).optional().default([]),
});

export const updateJobOpeningSchema = z.object({
  title: z.string().trim().min(2).max(160).optional(),
  vacancies: z.number().int().min(1).max(500).optional(),
  requiredQualifications: z.string().trim().max(2000).optional(),
  requiredExperience: z.string().trim().max(200).optional(),
  minSalary: moneyStr.optional(),
  maxSalary: moneyStr.optional(),
  salaryVisible: z.boolean().optional(),
  description: z.string().trim().min(10).max(10000).optional(),
  responsibilities: z.string().trim().max(10000).optional(),
  requiredSkills: z.array(z.string().trim().min(1).max(80)).max(50).optional(),
  openingDate: isoDate.optional(),
  closingDate: isoDate.optional(),
  hiringManagerId: uuid.optional(),
  hrOwnerId: uuid.optional(),
  visibility: z.enum(['INTERNAL', 'PUBLIC']).optional(),
  websiteSources: z.array(z.string().trim().min(1).max(100)).max(20).optional(),
});

export const jobActionReasonSchema = z.object({
  reason: z.string().trim().max(1000).optional(),
});

export const listJobsQuerySchema = z.object({
  status: z
    .enum(['DRAFT', 'PENDING_APPROVAL', 'OPEN', 'ON_HOLD', 'CLOSED', 'CANCELLED', 'FILLED'])
    .optional(),
  visibility: z.enum(['INTERNAL', 'PUBLIC']).optional(),
  departmentId: uuid.optional(),
  branchId: uuid.optional(),
  search: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const publicJobsQuerySchema = z.object({
  branchId: uuid.optional(),
  departmentId: uuid.optional(),
  websiteSource: z.string().trim().max(100).optional(),
  search: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const createCandidateSchema = z.object({
  jobOpeningId: uuid,
  fullName: z.string().trim().min(2).max(150),
  email: z.string().trim().email().max(180),
  mobile: z.string().trim().min(7).max(20),
  currentAddress: z.string().trim().max(1000).optional(),
  currentCity: z.string().trim().max(100).optional(),
  educationalQualification: z.string().trim().max(300).optional(),
  totalExperienceYears: z.coerce.number().min(0).max(60).optional(),
  currentEmployer: z.string().trim().max(160).optional(),
  currentDesignation: z.string().trim().max(160).optional(),
  expectedSalary: moneyStr.optional(),
  noticePeriodDays: z.coerce.number().int().min(0).max(365).optional(),
  preferredLocation: z.string().trim().max(160).optional(),
  preferredBranchId: uuid.optional(),
  source: z
    .enum([
      'PUBLIC_CAREER_PAGE',
      'INTERNAL_APPLICATION',
      'EMPLOYEE_REFERRAL',
      'MANUAL_HR_ENTRY',
      'RECRUITMENT_AGENCY',
      'OTHER',
    ])
    .optional()
    .default('MANUAL_HR_ENTRY'),
  websiteSource: z.string().trim().max(100).optional(),
  referralEmployeeId: uuid.optional(),
  referralNotes: z.string().trim().max(1000).optional(),
  agencyName: z.string().trim().max(160).optional(),
  coverNote: z.string().trim().max(4000).optional(),
  internalNotes: z.string().trim().max(4000).optional(),
  privacyAcknowledged: z
    .union([z.boolean(), z.string()])
    .transform((v) => v === true || v === 'true' || v === '1')
    .default(false),
});

export const publicApplySchema = createCandidateSchema.omit({
  jobOpeningId: true,
  source: true,
  internalNotes: true,
});

export const updateCandidateSchema = z.object({
  fullName: z.string().trim().min(2).max(150).optional(),
  mobile: z.string().trim().min(7).max(20).optional(),
  currentAddress: z.string().trim().max(1000).optional(),
  currentCity: z.string().trim().max(100).optional(),
  educationalQualification: z.string().trim().max(300).optional(),
  totalExperienceYears: z.coerce.number().min(0).max(60).optional(),
  currentEmployer: z.string().trim().max(160).optional(),
  currentDesignation: z.string().trim().max(160).optional(),
  expectedSalary: moneyStr.optional(),
  noticePeriodDays: z.coerce.number().int().min(0).max(365).optional(),
  preferredLocation: z.string().trim().max(160).optional(),
  internalNotes: z.string().trim().max(4000).optional(),
});

export const updateCandidateStageSchema = z.object({
  stage: z.enum([
    'APPLIED',
    'SCREENING',
    'SHORTLISTED',
    'INTERVIEW_SCHEDULED',
    'INTERVIEW_COMPLETED',
    'SELECTED',
    'OFFER_PENDING',
    'OFFER_ISSUED',
    'OFFER_ACCEPTED',
    'OFFER_REJECTED',
    'REJECTED',
    'WITHDRAWN',
    'JOINED',
  ]),
  remarks: z.string().trim().max(2000).optional(),
});

export const listCandidatesQuerySchema = z.object({
  jobOpeningId: uuid.optional(),
  stage: z
    .enum([
      'APPLIED',
      'SCREENING',
      'SHORTLISTED',
      'INTERVIEW_SCHEDULED',
      'INTERVIEW_COMPLETED',
      'SELECTED',
      'OFFER_PENDING',
      'OFFER_ISSUED',
      'OFFER_ACCEPTED',
      'OFFER_REJECTED',
      'REJECTED',
      'WITHDRAWN',
      'JOINED',
    ])
    .optional(),
  source: z
    .enum([
      'PUBLIC_CAREER_PAGE',
      'INTERNAL_APPLICATION',
      'EMPLOYEE_REFERRAL',
      'MANUAL_HR_ENTRY',
      'RECRUITMENT_AGENCY',
      'OTHER',
    ])
    .optional(),
  search: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const scheduleInterviewSchema = z.object({
  applicationId: uuid,
  roundNumber: z.number().int().min(1).max(20).optional().default(1),
  roundName: z.string().trim().min(2).max(120),
  interviewType: z.enum(['HR', 'TECHNICAL', 'FINAL', 'CUSTOM']).default('HR'),
  mode: z.enum(['ONLINE', 'OFFLINE', 'PHONE']).default('OFFLINE'),
  meetingUrl: z.string().trim().url().max(500).optional(),
  location: z.string().trim().max(500).optional(),
  branchId: uuid.optional(),
  scheduledStartAt: z.string().datetime(),
  scheduledEndAt: z.string().datetime(),
  panelMembers: z
    .array(z.object({ interviewerId: uuid, roleLabel: z.string().trim().max(80).optional() }))
    .min(1)
    .max(15),
});

export const rescheduleInterviewSchema = z.object({
  scheduledStartAt: z.string().datetime(),
  scheduledEndAt: z.string().datetime(),
  meetingUrl: z.string().trim().url().max(500).optional(),
  location: z.string().trim().max(500).optional(),
  reason: z.string().trim().max(1000).optional(),
});

export const cancelInterviewSchema = z.object({
  reason: z.string().trim().min(3).max(1000),
});

export const interviewFeedbackSchema = z.object({
  criteriaScores: z.record(z.string(), z.number().min(0).max(10)).optional().default({}),
  overallRating: z.number().min(0).max(10).optional(),
  recommendation: z.enum(['STRONG_HIRE', 'HIRE', 'HOLD', 'NO_HIRE', 'STRONG_NO_HIRE']),
  strengths: z.string().trim().max(2000).optional(),
  concerns: z.string().trim().max(2000).optional(),
  remarks: z.string().trim().max(2000).optional(),
  attendanceStatus: z.enum(['ATTENDED', 'ABSENT', 'RESCHEDULED']).optional(),
});

export const listInterviewsQuerySchema = z.object({
  applicationId: uuid.optional(),
  status: z.enum(['SCHEDULED', 'RESCHEDULED', 'COMPLETED', 'CANCELLED', 'NO_SHOW']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const createOfferSchema = z.object({
  offeredDesignation: z.string().trim().min(2).max(160),
  offeredBranchId: uuid,
  offeredDepartmentId: uuid,
  offeredAnnualCtc: moneyStr,
  salaryBreakdown: z.record(z.string(), z.union([z.string(), z.number()])).optional().default({}),
  proposedJoiningDate: isoDate,
  validUntil: z.string().datetime(),
  termsNotes: z.string().trim().max(4000).optional(),
});

export const publicOfferResponseSchema = z.object({
  token: z.string().trim().min(20).max(200),
  remarks: z.string().trim().max(1000).optional(),
});

export const convertCandidateSchema = z.object({
  branchId: uuid,
  departmentId: uuid,
  designationId: uuid,
  moduleAssignments: z
    .array(
      z.object({
        branchId: uuid,
        moduleId: uuid,
        assignmentRole: z.enum(['EMPLOYEE', 'HEAD']).optional().default('EMPLOYEE'),
      }),
    )
    .optional()
    .default([]),
  gender: z.enum(['MALE', 'FEMALE', 'OTHER']),
  dateOfBirth: isoDate,
  address: z.string().trim().min(5).max(1000),
  aadhaarNumber: z.string().trim().regex(/^\d{12}$/, 'Aadhaar number must be exactly 12 digits'),
  joiningDate: isoDate,
  employmentType: z.enum(['FULL_TIME', 'PART_TIME', 'CONTRACT', 'CONSULTANT', 'INTERN']),
  reportingManagerId: uuid.optional(),
  bloodGroup: z.string().trim().max(10).optional(),
  secondaryMobile: z.string().trim().max(20).optional(),
  emergencyContactName: z.string().trim().max(150).optional(),
  emergencyContactMobile: z.string().trim().max(20).optional(),
  startProbation: z.boolean().optional().default(true),
  probationDays: z.number().int().min(30).max(365).optional().default(90),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
});
