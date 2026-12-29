import { z } from 'zod';

const modulePermissionInputSchema = z
  .object({
    moduleId: z.uuid({ message: 'moduleId must be a valid UUID' }),
    canRead: z.boolean({ error: 'canRead must be a boolean' }),
    canWrite: z.boolean({ error: 'canWrite must be a boolean' }),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.canWrite && !data.canRead) {
      ctx.addIssue({
        code: 'custom',
        path: ['canRead'],
        message: 'canWrite requires canRead to be true',
      });
    }
  });

const branchAccessInputSchema = z
  .object({
    branchId: z.uuid({ message: 'branchId must be a valid UUID' }),
    modules: z
      .array(modulePermissionInputSchema, { error: 'modules must be an array' })
      .min(1, 'Each branch assignment must include at least one module permission')
      .superRefine((modules, ctx) => {
        const seen = new Set<string>();
        modules.forEach((mod, index) => {
          const key = mod.moduleId.toLowerCase();
          if (seen.has(key)) {
            ctx.addIssue({
              code: 'custom',
              path: [index, 'moduleId'],
              message: `Duplicate moduleId in branch assignment: ${mod.moduleId}`,
            });
          } else {
            seen.add(key);
          }
        });
      }),
  })
  .strict();

export const replaceAdminAccessBodySchema = z
  .object({
    expectedVersion: z
      .number()
      .int('expectedVersion must be an integer')
      .min(1, 'expectedVersion must be at least 1')
      .optional(),
    branches: z
      .array(branchAccessInputSchema, { error: 'branches must be an array' })
      .superRefine((branches, ctx) => {
        const seen = new Set<string>();
        branches.forEach((branch, index) => {
          const key = branch.branchId.toLowerCase();
          if (seen.has(key)) {
            ctx.addIssue({
              code: 'custom',
              path: [index, 'branchId'],
              message: `Duplicate branchId in access payload: ${branch.branchId}`,
            });
          } else {
            seen.add(key);
          }
        });
      }),
  })
  .strict();

export const adminAccessParamsSchema = z
  .object({
    id: z.uuid({ message: 'Admin ID must be a valid UUID' }),
  })
  .strict();

export const adminBranchAccessParamsSchema = z
  .object({
    id: z.uuid({ message: 'Admin ID must be a valid UUID' }),
    branchId: z.uuid({ message: 'Branch ID must be a valid UUID' }),
  })
  .strict();

export const adminModuleAccessParamsSchema = z
  .object({
    id: z.uuid({ message: 'Admin ID must be a valid UUID' }),
    branchId: z.uuid({ message: 'Branch ID must be a valid UUID' }),
    moduleId: z.uuid({ message: 'Module ID must be a valid UUID' }),
  })
  .strict();
