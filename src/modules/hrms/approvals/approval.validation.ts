import { z } from 'zod';
import { ALL_HRMS_CAPABILITIES, isValidIsoCalendarDate, UUID_REGEX } from '../hrms.constants.js';

const uuidSchema = z.string().regex(UUID_REGEX, 'Must be a valid UUID');
const isoDateSchema = z.string().refine((v) => isValidIsoCalendarDate(v), 'Must be a valid YYYY-MM-DD date');

export const approvalRequestTypeSchema = z.enum([
  'ATTENDANCE_REGULARIZATION',
  'OVERTIME',
  'LEAVE',
  'LEAVE_CANCELLATION',
  'LEAVE_ENCASHMENT',
  'COMPENSATORY_OFF',
  'HOLIDAY_DUTY',
]);

export const approvalApproverTypeSchema = z.enum([
  'REPORTING_MANAGER',
  'DEPARTMENT_HEAD',
  'AUTHORIZED_HR',
  'AUTHORIZED_ADMIN',
  'SUPER_ADMIN',
  'SPECIFIC_AUTHORIZED_USER',
]);

export const approvalWorkflowStatusSchema = z.enum(['ACTIVE', 'INACTIVE', 'ARCHIVED']);

export const workflowStepInputSchema = z.object({
  stepOrder: z.number().int().min(1).max(20),
  stepName: z.string().trim().min(2).max(120),
  approverType: approvalApproverTypeSchema,
  specificUserId: uuidSchema.nullable().optional(),
  requiredCapability: z.enum(ALL_HRMS_CAPABILITIES as [string, ...string[]]).nullable().optional(),
  slaHours: z.number().int().min(1).max(720).nullable().optional(),
  escalateAfterHours: z.number().int().min(1).max(720).nullable().optional(),
  escalateToType: approvalApproverTypeSchema.nullable().optional(),
  escalateToUserId: uuidSchema.nullable().optional(),
  allowReassignment: z.boolean().optional().default(true),
  requireCommentOnApprove: z.boolean().optional().default(false),
});

export const createWorkflowBodySchema = z.object({
  requestType: approvalRequestTypeSchema,
  workflowName: z.string().trim().min(2).max(150),
  description: z.string().trim().max(1000).nullable().optional(),
  branchId: uuidSchema.nullable().optional(),
  departmentId: uuidSchema.nullable().optional(),
  isDefault: z.boolean().optional().default(false),
  effectiveFrom: isoDateSchema.optional(),
  effectiveTo: isoDateSchema.nullable().optional(),
  minimumApprovalLevels: z.number().int().min(1).max(20).optional().default(1),
  escalationFallbackType: approvalApproverTypeSchema.nullable().optional(),
  escalationFallbackUserId: uuidSchema.nullable().optional(),
  steps: z.array(workflowStepInputSchema).min(1).max(20).optional(),
});

export const updateWorkflowBodySchema = z.object({
  workflowName: z.string().trim().min(2).max(150).optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  isDefault: z.boolean().optional(),
});

export const updateWorkflowStatusBodySchema = z.object({
  status: approvalWorkflowStatusSchema,
});

export const createWorkflowVersionBodySchema = z.object({
  effectiveFrom: isoDateSchema,
  effectiveTo: isoDateSchema.nullable().optional(),
  minimumApprovalLevels: z.number().int().min(1).max(20).optional().default(1),
  escalationFallbackType: approvalApproverTypeSchema.nullable().optional(),
  escalationFallbackUserId: uuidSchema.nullable().optional(),
  steps: z.array(workflowStepInputSchema).min(1).max(20),
});

export const approveActionBodySchema = z.object({
  comment: z.string().trim().max(1000).optional(),
});

export const rejectActionBodySchema = z.object({
  reason: z.string().trim().min(3, 'Rejection reason is required').max(1000),
});

export const requestChangesBodySchema = z.object({
  comment: z.string().trim().min(3, 'Change request comment is required').max(1000),
});

export const reassignActionBodySchema = z.object({
  targetUserId: uuidSchema,
  reason: z.string().trim().min(3).max(1000),
});

export const escalateActionBodySchema = z.object({
  targetUserId: uuidSchema.optional(),
  reason: z.string().trim().min(3).max(1000),
});

export const workflowIdParamsSchema = z.object({ id: uuidSchema });
export const workflowVersionParamsSchema = z.object({ id: uuidSchema, versionId: uuidSchema });
export const approvalIdParamsSchema = z.object({ id: uuidSchema });

export const approvalInboxQuerySchema = z.object({
  requestType: approvalRequestTypeSchema.optional(),
  status: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const listWorkflowsQuerySchema = z.object({
  requestType: approvalRequestTypeSchema.optional(),
  branchId: uuidSchema.optional(),
  departmentId: uuidSchema.optional(),
  status: approvalWorkflowStatusSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
