import { z } from 'zod';
import { PAGINATION_DEFAULTS } from '../../../config/security.js';

const taskTypeEnum = z.enum([
  'PROFILE_COMPLETION',
  'DOCUMENT_UPLOAD',
  'DOCUMENT_VERIFICATION',
  'POLICY_ACKNOWLEDGMENT',
  'DEPARTMENT_ASSIGNMENT',
  'DESIGNATION_ASSIGNMENT',
  'REPORTING_MANAGER',
  'APPOINTMENT_LETTER',
  'ID_CARD_ISSUANCE',
  'MANUAL_TASK',
]);

const responsiblePartyEnum = z.enum(['EMPLOYEE', 'HR', 'REPORTING_MANAGER']);
const employmentTypeEnum = z.enum([
  'FULL_TIME',
  'PART_TIME',
  'CONTRACT',
  'INTERN',
  'CONSULTANT',
  'PROBATION',
]);

export const onboardingIdParamsSchema = z.object({ id: z.uuid() }).strict();
export const onboardingEmployeeIdParamsSchema = z.object({ employeeId: z.uuid() }).strict();
export const onboardingTaskParamsSchema = z
  .object({ id: z.uuid(), taskId: z.uuid() })
  .strict();
export const policyVersionIdParamsSchema = z.object({ versionId: z.uuid() }).strict();

export const onboardingTemplateItemSchema = z
  .object({
    itemName: z.string().trim().min(2).max(150),
    description: z.string().trim().max(1000).nullable().optional(),
    itemType: taskTypeEnum,
    responsibleParty: responsiblePartyEnum,
    isMandatory: z.boolean().default(true),
    displayOrder: z.number().int().min(0).default(0),
    requiredDocumentCategoryId: z.uuid().nullable().optional(),
    policyVersionId: z.uuid().nullable().optional(),
    dueAfterDays: z.number().int().min(0).max(365).nullable().optional(),
    requiresApproval: z.boolean().default(false),
  })
  .strict()
  .superRefine((item, ctx) => {
    if (
      (item.itemType === 'DOCUMENT_UPLOAD' || item.itemType === 'DOCUMENT_VERIFICATION') &&
      !item.requiredDocumentCategoryId
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['requiredDocumentCategoryId'],
        message: 'requiredDocumentCategoryId is required for document tasks',
      });
    }
    if (item.itemType === 'POLICY_ACKNOWLEDGMENT' && !item.policyVersionId) {
      ctx.addIssue({
        code: 'custom',
        path: ['policyVersionId'],
        message: 'policyVersionId is required for policy acknowledgment tasks',
      });
    }
  });

export const createOnboardingTemplateBodySchema = z
  .object({
    templateName: z.string().trim().min(2).max(150),
    description: z.string().trim().max(1000).nullable().optional(),
    isDefault: z.boolean().default(false),
    applicableBranchIds: z.array(z.uuid()).default([]),
    applicableDepartmentIds: z.array(z.uuid()).default([]),
    applicableDesignationIds: z.array(z.uuid()).default([]),
    applicableEmploymentTypes: z.array(employmentTypeEnum).default([]),
    isActive: z.boolean().default(false),
    items: z.array(onboardingTemplateItemSchema).default([]),
  })
  .strict();

export const updateOnboardingTemplateBodySchema = z
  .object({
    templateName: z.string().trim().min(2).max(150).optional(),
    description: z.string().trim().max(1000).nullable().optional(),
    isDefault: z.boolean().optional(),
    applicableBranchIds: z.array(z.uuid()).optional(),
    applicableDepartmentIds: z.array(z.uuid()).optional(),
    applicableDesignationIds: z.array(z.uuid()).optional(),
    applicableEmploymentTypes: z.array(employmentTypeEnum).optional(),
    items: z.array(onboardingTemplateItemSchema).optional(),
  })
  .strict();

export const templateStatusBodySchema = z.object({ isActive: z.boolean() }).strict();

export const startOnboardingBodySchema = z
  .object({
    templateId: z.uuid().optional(),
  })
  .strict();

export const listOnboardingsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(PAGINATION_DEFAULTS.DEFAULT_PAGE),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(PAGINATION_DEFAULTS.MAX_LIMIT)
      .default(PAGINATION_DEFAULTS.DEFAULT_LIMIT),
    status: z
      .enum([
        'NOT_STARTED',
        'IN_PROGRESS',
        'SUBMITTED',
        'CHANGES_REQUESTED',
        'APPROVED',
        'COMPLETED',
        'CANCELLED',
      ])
      .optional(),
    branchId: z.uuid().optional(),
  })
  .strict();

export const completeTaskBodySchema = z
  .object({
    notes: z.string().trim().max(1000).optional(),
  })
  .strict();

export const reviewTaskBodySchema = z
  .object({
    decision: z.enum(['APPROVE', 'REJECT']),
    reason: z.string().trim().min(3).max(1000).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.decision === 'REJECT' && !data.reason) {
      ctx.addIssue({
        code: 'custom',
        path: ['reason'],
        message: 'A reason is required when rejecting a task',
      });
    }
  });

export const approveOnboardingBodySchema = z
  .object({
    expectedRowVersion: z.number().int().min(1).optional(),
  })
  .strict();

export const requestChangesBodySchema = z
  .object({
    reason: z.string().trim().min(5, 'Reason must be at least 5 characters').max(1000),
    expectedRowVersion: z.number().int().min(1).optional(),
  })
  .strict();
