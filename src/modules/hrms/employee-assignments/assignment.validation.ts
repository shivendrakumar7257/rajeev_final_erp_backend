import { z } from 'zod';
import { isValidIsoCalendarDate } from '../hrms.constants.js';

const isoDateField = (label: string) =>
  z
    .string({ error: `${label} is required` })
    .trim()
    .refine(
      (v) => isValidIsoCalendarDate(v, 1950, 2200),
      `${label} must be a valid YYYY-MM-DD date`,
    );

export const employeeAssignmentEmployeeParamsSchema = z
  .object({
    employeeId: z.uuid({ message: 'employeeId must be a valid UUID' }),
  })
  .strict();

export const employeeDeptAssignmentParamsSchema = z
  .object({
    employeeId: z.uuid({ message: 'employeeId must be a valid UUID' }),
    assignmentId: z.uuid({ message: 'assignmentId must be a valid UUID' }),
  })
  .strict();

export const createEmployeeDepartmentAssignmentBodySchema = z
  .object({
    branchId: z.uuid({ message: 'branchId must be a valid UUID' }),
    departmentId: z.uuid({ message: 'departmentId must be a valid UUID' }),
    designationId: z.uuid({ message: 'designationId must be a valid UUID' }),
    isPrimary: z.boolean().default(false),
    effectiveFrom: isoDateField('effectiveFrom'),
    effectiveTo: isoDateField('effectiveTo').nullable().optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.effectiveTo && data.effectiveTo < data.effectiveFrom) {
      ctx.addIssue({
        code: 'custom',
        path: ['effectiveTo'],
        message: 'effectiveTo must be on or after effectiveFrom',
      });
    }
  });

export const updateEmployeeDepartmentAssignmentBodySchema = z
  .object({
    designationId: z.uuid({ message: 'designationId must be a valid UUID' }).optional(),
    isPrimary: z.boolean().optional(),
    effectiveTo: isoDateField('effectiveTo').nullable().optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (
      data.designationId === undefined &&
      data.isPrimary === undefined &&
      data.effectiveTo === undefined
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'At least one field (designationId, isPrimary, effectiveTo) must be provided',
      });
    }
  });

export const endEmployeeDepartmentAssignmentBodySchema = z
  .object({
    effectiveTo: isoDateField('effectiveTo').optional(),
  })
  .strict();

export const listEmployeeDeptAssignmentsQuerySchema = z
  .object({
    includeHistory: z
      .union([z.boolean(), z.enum(['true', 'false'])])
      .transform((v) => v === true || v === 'true')
      .default(true),
  })
  .strict();
