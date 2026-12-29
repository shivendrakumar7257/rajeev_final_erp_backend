import { z } from 'zod';
import { env } from '../../../config/env.js';
import { PAGINATION_DEFAULTS } from '../../../config/security.js';
import { isValidIsoCalendarDate } from '../hrms.constants.js';

const ALLOWED_MIMES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

const employmentTypeEnum = z.enum([
  'FULL_TIME',
  'PART_TIME',
  'CONTRACT',
  'INTERN',
  'CONSULTANT',
  'PROBATION',
]);

export const idParamsSchema = z
  .object({
    id: z.uuid({ message: 'id must be a valid UUID' }),
  })
  .strict();

export const docEmployeeIdParamsSchema = z
  .object({
    employeeId: z.uuid({ message: 'employeeId must be a valid UUID' }),
  })
  .strict();

export const documentIdParamsSchema = z
  .object({
    documentId: z.uuid({ message: 'documentId must be a valid UUID' }),
  })
  .strict();

export const documentVersionParamsSchema = z
  .object({
    documentId: z.uuid({ message: 'documentId must be a valid UUID' }),
    versionId: z.uuid({ message: 'versionId must be a valid UUID' }),
  })
  .strict();

export const createDocumentCategoryBodySchema = z
  .object({
    categoryCode: z
      .string()
      .trim()
      .min(2)
      .max(50)
      .regex(/^[A-Za-z0-9_-]+$/, 'categoryCode may contain letters, digits, underscores, and hyphens')
      .transform((v) => v.toUpperCase()),
    categoryName: z.string().trim().min(2).max(120),
    description: z.string().trim().max(1000).nullable().optional(),
    isRequired: z.boolean().default(false),
    allowMultiple: z.boolean().default(false),
    requiresVerification: z.boolean().default(true),
    requiresExpiryDate: z.boolean().default(false),
    isSensitive: z.boolean().default(false),
    employeeCanUpload: z.boolean().default(true),
    employeeCanDownload: z.boolean().default(true),
    allowedFileTypes: z
      .array(z.enum(ALLOWED_MIMES))
      .min(1)
      .default([...ALLOWED_MIMES]),
    maximumFileSizeMB: z
      .number()
      .int()
      .min(1)
      .max(env.HRMS_DOCUMENT_MAX_SIZE_MB)
      .default(env.HRMS_DOCUMENT_MAX_SIZE_MB),
    applicableBranchIds: z.array(z.uuid()).default([]),
    applicableDepartmentIds: z.array(z.uuid()).default([]),
    applicableDesignationIds: z.array(z.uuid()).default([]),
    applicableEmploymentTypes: z.array(employmentTypeEnum).default([]),
  })
  .strict();

export const updateDocumentCategoryBodySchema = z
  .object({
    categoryName: z.string().trim().min(2).max(120).optional(),
    description: z.string().trim().max(1000).nullable().optional(),
    isRequired: z.boolean().optional(),
    allowMultiple: z.boolean().optional(),
    requiresVerification: z.boolean().optional(),
    requiresExpiryDate: z.boolean().optional(),
    isSensitive: z.boolean().optional(),
    employeeCanUpload: z.boolean().optional(),
    employeeCanDownload: z.boolean().optional(),
    allowedFileTypes: z.array(z.enum(ALLOWED_MIMES)).min(1).optional(),
    maximumFileSizeMB: z.number().int().min(1).max(env.HRMS_DOCUMENT_MAX_SIZE_MB).optional(),
    applicableBranchIds: z.array(z.uuid()).optional(),
    applicableDepartmentIds: z.array(z.uuid()).optional(),
    applicableDesignationIds: z.array(z.uuid()).optional(),
    applicableEmploymentTypes: z.array(employmentTypeEnum).optional(),
  })
  .strict();

export const categoryStatusBodySchema = z
  .object({
    isActive: z.boolean(),
  })
  .strict();

export const listDocumentCategoriesQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(PAGINATION_DEFAULTS.DEFAULT_PAGE),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(PAGINATION_DEFAULTS.MAX_LIMIT)
      .default(PAGINATION_DEFAULTS.DEFAULT_LIMIT),
    search: z.string().trim().max(150).optional(),
    includeDeleted: z
      .union([z.boolean(), z.enum(['true', 'false'])])
      .transform((v) => v === true || v === 'true')
      .default(false),
    isActive: z
      .union([z.boolean(), z.enum(['true', 'false'])])
      .transform((v) => (v === undefined ? undefined : v === true || v === 'true'))
      .optional(),
  })
  .strict();

export const uploadDocumentBodySchema = z
  .object({
    categoryId: z.uuid({ message: 'categoryId must be a valid UUID' }),
    title: z.string().trim().min(2).max(150),
    description: z.string().trim().max(1000).optional(),
    issueDate: z
      .string()
      .trim()
      .refine((v) => v === '' || isValidIsoCalendarDate(v, 1950, 2100), 'Invalid issueDate')
      .transform((v) => (v === '' ? undefined : v))
      .optional(),
    expiryDate: z
      .string()
      .trim()
      .refine((v) => v === '' || isValidIsoCalendarDate(v, 1950, 2200), 'Invalid expiryDate')
      .transform((v) => (v === '' ? undefined : v))
      .optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.issueDate && data.expiryDate && data.expiryDate < data.issueDate) {
      ctx.addIssue({
        code: 'custom',
        path: ['expiryDate'],
        message: 'expiryDate must be on or after issueDate',
      });
    }
  });

export const uploadDocumentVersionBodySchema = z
  .object({
    issueDate: z
      .string()
      .trim()
      .refine((v) => v === '' || isValidIsoCalendarDate(v, 1950, 2100), 'Invalid issueDate')
      .transform((v) => (v === '' ? undefined : v))
      .optional(),
    expiryDate: z
      .string()
      .trim()
      .refine((v) => v === '' || isValidIsoCalendarDate(v, 1950, 2200), 'Invalid expiryDate')
      .transform((v) => (v === '' ? undefined : v))
      .optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.issueDate && data.expiryDate && data.expiryDate < data.issueDate) {
      ctx.addIssue({
        code: 'custom',
        path: ['expiryDate'],
        message: 'expiryDate must be on or after issueDate',
      });
    }
  });

export const listDocumentsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(PAGINATION_DEFAULTS.DEFAULT_PAGE),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(PAGINATION_DEFAULTS.MAX_LIMIT)
      .default(PAGINATION_DEFAULTS.DEFAULT_LIMIT),
    search: z.string().trim().max(150).optional(),
    categoryId: z.uuid().optional(),
    verificationStatus: z.enum(['PENDING', 'VERIFIED', 'REJECTED', 'REUPLOAD_REQUIRED']).optional(),
    includeDeleted: z
      .union([z.boolean(), z.enum(['true', 'false'])])
      .transform((v) => v === true || v === 'true')
      .default(false),
  })
  .strict();

export const verifyDocumentVersionBodySchema = z
  .object({
    expectedRowVersion: z.number().int().min(1).optional(),
  })
  .strict();

export const rejectDocumentVersionBodySchema = z
  .object({
    reason: z.string().trim().min(5, 'Rejection reason must be at least 5 characters').max(1000),
    expectedRowVersion: z.number().int().min(1).optional(),
  })
  .strict();

export const expiringDocumentsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(PAGINATION_DEFAULTS.DEFAULT_PAGE),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(PAGINATION_DEFAULTS.MAX_LIMIT)
      .default(PAGINATION_DEFAULTS.DEFAULT_LIMIT),
    withinDays: z.coerce.number().int().min(0).max(365).default(30),
    branchId: z.uuid().optional(),
  })
  .strict();
