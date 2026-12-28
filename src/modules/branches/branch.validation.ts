import { z } from 'zod';
import { PAGINATION_DEFAULTS } from '../../config/security.js';
import { normalizeEmail } from '../../utils/normalize.js';

const INDIAN_TEN_DIGIT_REGEX = /^[6-9]\d{9}$/;
const INDIAN_E164_INPUT_REGEX = /^\+91[6-9]\d{9}$/;

/**
 * Validates and normalizes Indian mobile numbers accepting 10-digit and +91 formats
 * (with optional whitespace, hyphens, or parentheses) into strict E.164 (+91XXXXXXXXXX).
 */
export function normalizeIndianMobile(raw: string): string | null {
  const cleaned = raw.trim().replace(/[\s\-().]/g, '');
  if (INDIAN_TEN_DIGIT_REGEX.test(cleaned)) {
    return `+91${cleaned}`;
  }
  if (INDIAN_E164_INPUT_REGEX.test(cleaned)) {
    return cleaned;
  }
  return null;
}

export function normalizeBranchName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

export function normalizeBranchAddress(raw: string): string {
  return raw.replace(/\r\n/g, '\n').trim();
}

const branchNameSchema = z
  .string({ error: 'Branch name is required' })
  .transform(normalizeBranchName)
  .refine((v) => v.length > 0, 'Branch name cannot be empty')
  .refine((v) => v.length >= 2, 'Branch name must be at least 2 characters long')
  .refine((v) => v.length <= 150, 'Branch name must not exceed 150 characters');

const branchAddressSchema = z
  .string({ error: 'Branch address is required' })
  .transform(normalizeBranchAddress)
  .refine((v) => v.length > 0, 'Branch address cannot be empty')
  .refine((v) => v.length >= 10, 'Branch address must be at least 10 characters long')
  .refine((v) => v.length <= 1000, 'Branch address must not exceed 1000 characters');

const branchMobileSchema = z
  .string({ error: 'Branch mobile number is required' })
  .transform((val, ctx) => {
    const normalized = normalizeIndianMobile(val);
    if (!normalized) {
      ctx.addIssue({
        code: 'custom',
        message:
          'Branch mobile must be a valid Indian mobile number (10-digit or +91 format)',
      });
      return z.NEVER;
    }
    return normalized;
  });

const branchEmailSchema = z
  .string({ error: 'Branch email is required' })
  .transform(normalizeEmail)
  .pipe(
    z
      .email({ message: 'Branch email must be a valid email address' })
      .max(254, 'Branch email must not exceed 254 characters'),
  );

export const createBranchBodySchema = z
  .object({
    branchName: branchNameSchema,
    branchAddress: branchAddressSchema,
    branchMobile: branchMobileSchema,
    branchEmail: branchEmailSchema,
  })
  .strict();

export const updateBranchBodySchema = z
  .object({
    branchName: branchNameSchema.optional(),
    branchAddress: branchAddressSchema.optional(),
    branchMobile: branchMobileSchema.optional(),
    branchEmail: branchEmailSchema.optional(),
  })
  .strict();

export const updateBranchStatusSchema = z
  .object({
    isActive: z.boolean({ error: 'isActive must be a boolean' }),
  })
  .strict();

export const branchIdParamSchema = z.object({
  id: z.uuid({ message: 'Invalid branch ID format' }),
});

export const certificationParamsSchema = z.object({
  id: z.uuid({ message: 'Invalid branch ID format' }),
  certificationId: z.uuid({ message: 'Invalid certification ID format' }),
});

export const listBranchesQuerySchema = z.object({
  page: z.coerce
    .number()
    .int('page must be an integer')
    .min(1, 'page must be at least 1')
    .default(PAGINATION_DEFAULTS.DEFAULT_PAGE),
  limit: z.coerce
    .number()
    .int('limit must be an integer')
    .min(1, 'limit must be at least 1')
    .max(PAGINATION_DEFAULTS.MAX_LIMIT, `limit must not exceed ${PAGINATION_DEFAULTS.MAX_LIMIT}`)
    .default(PAGINATION_DEFAULTS.DEFAULT_LIMIT),
  search: z
    .string()
    .trim()
    .max(150, 'search query must not exceed 150 characters')
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  status: z.enum(['active', 'inactive', 'deleted', 'all']).optional(),
  sortBy: z
    .enum(['createdAt', 'updatedAt', 'branchName', 'branchCode', 'isActive'])
    .default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});
