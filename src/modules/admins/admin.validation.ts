import { z } from 'zod';
import { PAGINATION_DEFAULTS } from '../../config/security.js';
import { validateAadhaarNumber } from '../../utils/aadhaar.js';
import {
  normalizeEmail,
  normalizeFullName,
  normalizeIndianMobile,
} from '../../utils/normalize.js';

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function isValidIsoCalendarDate(value: string): boolean {
  if (!ISO_DATE_REGEX.test(value)) return false;
  const [yearStr, monthStr, dayStr] = value.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  if (year < 1950 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

const fullNameSchema = z
  .string({ error: 'Full name is required' })
  .transform(normalizeFullName)
  .refine((val) => val.length >= 2, 'Full name must be at least 2 characters long')
  .refine((val) => val.length <= 150, 'Full name must not exceed 150 characters');

const emailSchema = z
  .string({ error: 'Email is required' })
  .transform(normalizeEmail)
  .refine((val) => val.length > 0 && val.length <= 254, 'Email address is invalid')
  .refine((val) => z.email().safeParse(val).success, 'Please provide a valid email address');

const indianMobileSchema = (label: string) =>
  z
    .string({ error: `${label} is required` })
    .transform((val, ctx) => {
      const normalized = normalizeIndianMobile(val);
      if (!normalized) {
        ctx.addIssue({
          code: 'custom',
          message: `${label} must be a valid Indian mobile number (10-digit or +91 format)`,
        });
        return z.NEVER;
      }
      return normalized;
    });

const addressSchema = z
  .string({ error: 'Address is required' })
  .transform((val) => val.replace(/\r\n/g, '\n').trim())
  .refine((val) => val.length >= 10, 'Address must be at least 10 characters long')
  .refine((val) => val.length <= 1000, 'Address must not exceed 1000 characters');

const aadhaarNumberSchema = z
  .string({ error: 'Aadhaar number is required' })
  .transform((val, ctx) => {
    const cleaned = validateAadhaarNumber(val);
    if (!cleaned) {
      // Never echo the submitted Aadhaar number inside validation errors
      ctx.addIssue({
        code: 'custom',
        message: 'Aadhaar number must be a valid 12-digit number',
      });
      return z.NEVER;
    }
    return cleaned;
  });

const joiningDateSchema = z
  .string({ error: 'Joining date is required' })
  .trim()
  .refine(
    isValidIsoCalendarDate,
    'Joining date must be a valid calendar date in YYYY-MM-DD format',
  );

export const createAdminBodySchema = z
  .object({
    fullName: fullNameSchema,
    email: emailSchema,
    mobile: indianMobileSchema('Mobile number'),
    secondaryMobile: indianMobileSchema('Secondary mobile number'),
    address: addressSchema,
    aadhaarNumber: aadhaarNumberSchema,
    joiningDate: joiningDateSchema,
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.mobile === data.secondaryMobile) {
      ctx.addIssue({
        code: 'custom',
        path: ['secondaryMobile'],
        message: 'Secondary mobile number must be different from primary mobile number',
      });
    }
  });

export const updateAdminBodySchema = z
  .object({
    fullName: fullNameSchema.optional(),
    secondaryMobile: indianMobileSchema('Secondary mobile number').optional(),
    address: addressSchema.optional(),
    aadhaarNumber: aadhaarNumberSchema.optional(),
    joiningDate: joiningDateSchema.optional(),
  })
  .strict();

export const updateAdminStatusBodySchema = z
  .object({
    isActive: z.boolean({ error: 'isActive must be a boolean' }),
  })
  .strict();

export const adminIdParamsSchema = z
  .object({
    id: z.uuid({ message: 'Admin ID must be a valid UUID' }),
  })
  .strict();

export const listAdminsQuerySchema = z
  .object({
    page: z.coerce
      .number()
      .int()
      .min(1)
      .default(PAGINATION_DEFAULTS.DEFAULT_PAGE),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(PAGINATION_DEFAULTS.MAX_LIMIT)
      .default(PAGINATION_DEFAULTS.DEFAULT_LIMIT),
    search: z
      .string()
      .trim()
      .max(150)
      .transform((v) => (v.length === 0 ? undefined : v))
      .optional(),
    status: z.enum(['all', 'active', 'inactive']).default('all'),
    onboardingStatus: z.enum(['all', 'PENDING', 'COMPLETED']).default('all'),
    emailDeliveryStatus: z.enum(['all', 'PENDING', 'ACCEPTED', 'FAILED']).default('all'),
    sortBy: z
      .enum([
        'createdAt',
        'updatedAt',
        'fullName',
        'adminCode',
        'joiningDate',
        'lastLoginAt',
        'isActive',
      ])
      .default('createdAt'),
    sortOrder: z.enum(['asc', 'desc']).default('desc'),
  })
  .strict();
