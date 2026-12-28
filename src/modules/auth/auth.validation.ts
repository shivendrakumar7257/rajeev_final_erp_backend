import { z } from 'zod';
import { PASSWORD_POLICY, PAGINATION_DEFAULTS } from '../../config/security.js';
import { validatePasswordStrength } from '../../utils/password.js';
import { isLikelyEmail, isValidMobileInput } from '../../utils/normalize.js';

export const passwordSchema = z
  .string()
  .min(PASSWORD_POLICY.MIN_LENGTH, `Password must be at least ${PASSWORD_POLICY.MIN_LENGTH} characters long`)
  .max(PASSWORD_POLICY.MAX_LENGTH, `Password must not exceed ${PASSWORD_POLICY.MAX_LENGTH} characters`)
  .superRefine((password, ctx) => {
    const issue = validatePasswordStrength(password);
    if (issue) {
      ctx.addIssue({
        code: 'custom',
        message: issue,
      });
    }
  });

export const identifierSchema = z
  .string()
  .trim()
  .min(3, 'Identifier is required')
  .max(254, 'Identifier is too long')
  .refine((val) => {
    if (isLikelyEmail(val)) {
      return z.email().safeParse(val).success;
    }
    return isValidMobileInput(val);
  }, 'Identifier must be a valid email address or mobile number');

export const loginSchema = z
  .object({
    identifier: identifierSchema,
    password: z
      .string()
      .min(1, 'Password is required')
      .max(PASSWORD_POLICY.MAX_LENGTH, 'Invalid password length'),
  })
  .strict();

export const changePasswordSchema = z
  .object({
    currentPassword: z
      .string()
      .min(1, 'Current password is required')
      .max(PASSWORD_POLICY.MAX_LENGTH, 'Invalid password length'),
    newPassword: passwordSchema,
    confirmPassword: z.string().min(1, 'Password confirmation is required'),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.newPassword !== data.confirmPassword) {
      ctx.addIssue({
        code: 'custom',
        path: ['confirmPassword'],
        message: 'Password confirmation does not match new password',
      });
    }
    if (data.newPassword === data.currentPassword) {
      ctx.addIssue({
        code: 'custom',
        path: ['newPassword'],
        message: 'New password must be different from current password',
      });
    }
  });

export const loginHistoryQuerySchema = z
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
    status: z.enum(['SUCCESS', 'FAILED', 'LOCKED', 'DISABLED']).optional(),
    dateFrom: z.iso.datetime({ offset: true }).optional(),
    dateTo: z.iso.datetime({ offset: true }).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.dateFrom && data.dateTo && new Date(data.dateFrom) > new Date(data.dateTo)) {
      ctx.addIssue({
        code: 'custom',
        path: ['dateFrom'],
        message: 'dateFrom must not be later than dateTo',
      });
    }
  });

export const firstLoginChangePasswordSchema = z
  .object({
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

export type LoginInput = z.infer<typeof loginSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type FirstLoginChangePasswordInput = z.infer<typeof firstLoginChangePasswordSchema>;
export type LoginHistoryQuery = z.infer<typeof loginHistoryQuerySchema>;
