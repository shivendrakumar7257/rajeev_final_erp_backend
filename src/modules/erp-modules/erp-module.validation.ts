import { z } from 'zod';

const CONTROL_CHAR_REGEX = /\p{Cc}/u;

export const MODULE_NAME_MIN_LENGTH = 2;
export const MODULE_NAME_MAX_LENGTH = 100;

export function normalizeModuleName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

const moduleNameSchema = z
  .string({
    error: (issue) =>
      issue.input === undefined ? 'Module name is required' : 'Module name must be a string',
  })
  .superRefine((raw, ctx) => {
    if (CONTROL_CHAR_REGEX.test(raw)) {
      ctx.addIssue({
        code: 'custom',
        message: 'Module name contains invalid control characters',
      });
    }
  })
  .transform(normalizeModuleName)
  .superRefine((normalized, ctx) => {
    if (normalized.length === 0) {
      ctx.addIssue({
        code: 'custom',
        message: 'Module name cannot be empty',
      });
      return;
    }

    if (normalized.length < MODULE_NAME_MIN_LENGTH) {
      ctx.addIssue({
        code: 'custom',
        message: `Module name must be at least ${MODULE_NAME_MIN_LENGTH} characters long`,
      });
      return;
    }

    if (normalized.length > MODULE_NAME_MAX_LENGTH) {
      ctx.addIssue({
        code: 'custom',
        message: `Module name must not exceed ${MODULE_NAME_MAX_LENGTH} characters`,
      });
    }
  });

export const createErpModuleBodySchema = z
  .object({
    moduleName: moduleNameSchema,
  })
  .strict();

export const listErpModulesQuerySchema = z.object({
  search: z
    .string({ error: 'search query must be a string' })
    .transform(normalizeModuleName)
    .refine(
      (v) => v.length <= MODULE_NAME_MAX_LENGTH,
      `search query must not exceed ${MODULE_NAME_MAX_LENGTH} characters`,
    )
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
});
