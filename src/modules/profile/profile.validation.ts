import { z } from 'zod';

/**
 * Only fullName may be updated directly via PATCH /auth/me.
 * Unknown/privileged fields (isSuperAdmin, isActive, organizationId, passwordHash,
 * password, email, mobile, security counters) are strictly rejected.
 */
export const updateProfileSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, 'Full name must be at least 2 characters long')
      .max(120, 'Full name must not exceed 120 characters')
      .regex(/^[\p{L}\p{M}\s.'-]+$/u, 'Full name contains invalid characters'),
  })
  .strict();

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
