import { z } from 'zod';
import { passwordSchema } from './auth.validation.js';
import { normalizeEmail, normalizeMobile, isValidMobileInput } from '../../utils/normalize.js';

const mobileSchema = z
  .string()
  .trim()
  .refine(isValidMobileInput, 'Must be a valid mobile/phone number (10-15 digits)')
  .transform(normalizeMobile);

const optionalTrimmedString = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null));

const validTimezoneSchema = z
  .string()
  .trim()
  .default('Asia/Kolkata')
  .refine((tz) => {
    try {
      Intl.DateTimeFormat(undefined, { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, 'Invalid IANA timezone identifier (e.g. Asia/Kolkata)');

const gstRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export const superAdminBootstrapSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, 'Full name must be at least 2 characters long')
      .max(120, 'Full name must not exceed 120 characters'),
    email: z.email('Must be a valid email address').max(254).transform(normalizeEmail),
    mobile: mobileSchema,
    password: passwordSchema,
    confirmPassword: z.string().min(1, 'Password confirmation is required'),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.password !== data.confirmPassword) {
      ctx.addIssue({
        code: 'custom',
        path: ['confirmPassword'],
        message: 'Password confirmation does not match password',
      });
    }
  });

export const organizationBootstrapSchema = z
  .object({
    name: z.string().trim().min(2, 'Organization name is required').max(200),
    legalName: optionalTrimmedString(200),
    email: z.email('Must be a valid organization email').max(254).transform(normalizeEmail),
    phone: mobileSchema,
    address: z.string().trim().min(5, 'Complete address is required').max(500),
    city: z.string().trim().min(2, 'City is required').max(100),
    state: z.string().trim().min(2, 'State is required').max(100),
    country: z.string().trim().min(2, 'Country is required').max(100),
    postalCode: z
      .string()
      .trim()
      .min(3, 'Postal code is required')
      .max(20)
      .regex(/^[a-zA-Z0-9\s-]+$/, 'Postal code contains invalid characters'),
    gstNumber: z
      .string()
      .trim()
      .optional()
      .transform((v) => (v && v.length > 0 ? v.toUpperCase() : null))
      .refine((v) => v === null || gstRegex.test(v), 'Invalid Indian GST number format'),
    timezone: validTimezoneSchema,
  })
  .strict();

export type SuperAdminBootstrapInput = z.infer<typeof superAdminBootstrapSchema>;
export type OrganizationBootstrapInput = z.infer<typeof organizationBootstrapSchema>;
