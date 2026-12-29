import { z } from 'zod';
import { PAGINATION_DEFAULTS } from '../../config/security.js';
import { validateAadhaarNumber } from '../../utils/aadhaar.js';
import {
  normalizeEmail,
  normalizeFullName,
  normalizeIndianMobile,
} from '../../utils/normalize.js';

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const BLOOD_GROUPS = new Set(['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']);

function isValidIsoCalendarDate(value: string, minYear = 1900, maxYear = 2100): boolean {
  if (!ISO_DATE_REGEX.test(value)) return false;
  const [yStr, mStr, dStr] = value.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < minYear || year > maxYear || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function getTodayIsoDateUtc(): string {
  return new Date().toISOString().slice(0, 10);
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
  z.string({ error: `${label} is required` }).transform((val, ctx) => {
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

const optionalIndianMobileSchema = (label: string) =>
  z
    .string()
    .trim()
    .transform((val, ctx) => {
      if (val === '') return undefined;
      const normalized = normalizeIndianMobile(val);
      if (!normalized) {
        ctx.addIssue({
          code: 'custom',
          message: `${label} must be a valid Indian mobile number`,
        });
        return z.NEVER;
      }
      return normalized;
    })
    .optional();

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
      ctx.addIssue({
        code: 'custom',
        message: 'Aadhaar number must be a valid 12-digit number',
      });
      return z.NEVER;
    }
    return cleaned;
  });

const dateOfBirthSchema = z
  .string({ error: 'Date of birth is required' })
  .trim()
  .refine((v) => isValidIsoCalendarDate(v, 1900, 2100), 'Date of birth must be a valid date in YYYY-MM-DD format')
  .refine((v) => v <= getTodayIsoDateUtc(), 'Date of birth must not be a future date');

const joiningDateSchema = z
  .string({ error: 'Joining date is required' })
  .trim()
  .refine((v) => isValidIsoCalendarDate(v, 1950, 2100), 'Joining date must be a valid date in YYYY-MM-DD format');

const designationSchema = z
  .string({ error: 'Designation is required' })
  .trim()
  .min(2, 'Designation must be at least 2 characters long')
  .max(120, 'Designation must not exceed 120 characters');

const genderSchema = z.enum(['MALE', 'FEMALE', 'OTHER', 'PREFER_NOT_TO_SAY'], {
  error: 'Gender must be one of MALE, FEMALE, OTHER, PREFER_NOT_TO_SAY',
});

const employmentTypeSchema = z.enum(
  ['FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERN', 'CONSULTANT', 'PROBATION'],
  { error: 'Invalid employmentType value' },
);

const bloodGroupSchema = z
  .string()
  .trim()
  .toUpperCase()
  .refine((v) => v === '' || BLOOD_GROUPS.has(v), 'Blood group must be one of A+, A-, B+, B-, AB+, AB-, O+, O-')
  .transform((v) => (v === '' ? undefined : v));

export const employeeAssignmentItemSchema = z
  .object({
    branchId: z.uuid({ message: 'branchId must be a valid UUID' }),
    moduleId: z.uuid({ message: 'moduleId must be a valid UUID' }),
    assignmentRole: z.enum(['HEAD', 'EMPLOYEE'], {
      error: 'assignmentRole must be HEAD or EMPLOYEE',
    }),
    canRead: z.boolean({ error: 'canRead must be a boolean' }),
    canWrite: z.boolean({ error: 'canWrite must be a boolean' }),
  })
  .strict()
  .superRefine((item, ctx) => {
    if (item.canWrite && !item.canRead) {
      ctx.addIssue({
        code: 'custom',
        path: ['canRead'],
        message: 'canWrite requires canRead to be true',
      });
    }
  });

const assignmentsArraySchema = z
  .array(employeeAssignmentItemSchema, { error: 'assignments must be an array' })
  .min(1, 'At least one branch/module assignment is required')
  .superRefine((items, ctx) => {
    const seen = new Set<string>();
    items.forEach((item, index) => {
      const key = `${item.branchId.toLowerCase()}:${item.moduleId.toLowerCase()}`;
      if (seen.has(key)) {
        ctx.addIssue({
          code: 'custom',
          path: [index],
          message: 'Duplicate branch and module assignment entry is not allowed',
        });
      } else {
        seen.add(key);
      }
    });
  });

const multipartAssignmentsSchema = z
  .union([z.string(), z.array(z.unknown())])
  .transform((raw, ctx) => {
    let parsed: unknown = raw;
    if (typeof raw === 'string') {
      const trimmed = raw.trim();
      if (!trimmed) {
        ctx.addIssue({
          code: 'custom',
          message: 'assignments JSON array is required',
        });
        return z.NEVER;
      }
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        ctx.addIssue({
          code: 'custom',
          message: 'assignments must be a valid JSON array string',
        });
        return z.NEVER;
      }
    }

    const result = assignmentsArraySchema.safeParse(parsed);
    if (!result.success) {
      for (const issue of result.error.issues) {
        ctx.addIssue({
          code: 'custom',
          path: issue.path,
          message: issue.message,
        });
      }
      return z.NEVER;
    }
    return result.data;
  });

const employeeDeptAssignmentItemSchema = z
  .object({
    branchId: z.uuid({ message: 'branchId must be a valid UUID' }),
    departmentId: z.uuid({ message: 'departmentId must be a valid UUID' }),
    designationId: z.uuid({ message: 'designationId must be a valid UUID' }),
    isPrimary: z.boolean().optional(),
    effectiveFrom: z
      .string()
      .trim()
      .refine((v) => isValidIsoCalendarDate(v, 1950, 2200), 'effectiveFrom must be YYYY-MM-DD')
      .optional(),
    effectiveTo: z
      .string()
      .trim()
      .refine((v) => isValidIsoCalendarDate(v, 1950, 2200), 'effectiveTo must be YYYY-MM-DD')
      .nullable()
      .optional(),
  })
  .strict();

const optionalMultipartDepartmentAssignmentsSchema = z
  .union([z.string(), z.array(z.unknown())])
  .transform((raw, ctx) => {
    let parsed: unknown = raw;
    if (typeof raw === 'string') {
      const trimmed = raw.trim();
      if (!trimmed) return undefined;
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        ctx.addIssue({
          code: 'custom',
          message: 'departmentAssignments must be a valid JSON array string',
        });
        return z.NEVER;
      }
    }
    const result = z.array(employeeDeptAssignmentItemSchema).safeParse(parsed);
    if (!result.success) {
      for (const issue of result.error.issues) {
        ctx.addIssue({
          code: 'custom',
          path: issue.path,
          message: issue.message,
        });
      }
      return z.NEVER;
    }
    return result.data;
  })
  .optional();

export const createEmployeeBodySchema = z
  .object({
    fullName: fullNameSchema,
    email: emailSchema,
    mobile: indianMobileSchema('Mobile number'),
    gender: genderSchema,
    dateOfBirth: dateOfBirthSchema,
    aadhaarNumber: aadhaarNumberSchema,
    address: addressSchema,
    designation: designationSchema,
    joiningDate: joiningDateSchema,
    assignments: multipartAssignmentsSchema,
    departmentAssignments: optionalMultipartDepartmentAssignmentsSchema,
    secondaryMobile: optionalIndianMobileSchema('Secondary mobile number'),
    emergencyContactName: z
      .string()
      .trim()
      .min(2, 'Emergency contact name must be at least 2 characters')
      .max(150, 'Emergency contact name must not exceed 150 characters')
      .optional(),
    emergencyContactMobile: optionalIndianMobileSchema('Emergency contact mobile'),
    bloodGroup: bloodGroupSchema.optional(),
    employmentType: employmentTypeSchema.optional(),
    reportingManagerId: z.uuid({ message: 'reportingManagerId must be a valid UUID' }).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.dateOfBirth >= data.joiningDate) {
      ctx.addIssue({
        code: 'custom',
        path: ['dateOfBirth'],
        message: 'Date of birth must precede joining date',
      });
    }
    if (data.secondaryMobile && data.secondaryMobile === data.mobile) {
      ctx.addIssue({
        code: 'custom',
        path: ['secondaryMobile'],
        message: 'Secondary mobile number must differ from primary mobile number',
      });
    }
  });

export const updateEmployeeBodySchema = z
  .object({
    fullName: fullNameSchema.optional(),
    gender: genderSchema.optional(),
    dateOfBirth: dateOfBirthSchema.optional(),
    address: addressSchema.optional(),
    designation: designationSchema.optional(),
    joiningDate: joiningDateSchema.optional(),
    secondaryMobile: optionalIndianMobileSchema('Secondary mobile number').nullable(),
    emergencyContactName: z.string().trim().min(2).max(150).nullable().optional(),
    emergencyContactMobile: optionalIndianMobileSchema('Emergency contact mobile').nullable(),
    bloodGroup: bloodGroupSchema.nullable().optional(),
    employmentType: employmentTypeSchema.nullable().optional(),
    reportingManagerId: z.uuid({ message: 'reportingManagerId must be a valid UUID' }).nullable().optional(),
  })
  .strict();

export const updateEmployeeStatusBodySchema = z
  .object({
    isActive: z.boolean({ error: 'isActive must be a boolean' }),
  })
  .strict();

export const addEmployeeAssignmentBodySchema = employeeAssignmentItemSchema;

export const updateEmployeeAssignmentBodySchema = z
  .object({
    assignmentRole: z.enum(['HEAD', 'EMPLOYEE']).optional(),
    canRead: z.boolean().optional(),
    canWrite: z.boolean().optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (
      data.assignmentRole === undefined &&
      data.canRead === undefined &&
      data.canWrite === undefined
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'At least one field (assignmentRole, canRead, canWrite) must be provided',
      });
    }
    if (data.canWrite === true && data.canRead === false) {
      ctx.addIssue({
        code: 'custom',
        path: ['canRead'],
        message: 'canWrite requires canRead to be true',
      });
    }
  });

export const employeeIdParamsSchema = z
  .object({
    id: z.uuid({ message: 'Employee ID must be a valid UUID' }),
  })
  .strict();

export const employeeAssignmentParamsSchema = z
  .object({
    id: z.uuid({ message: 'Employee ID must be a valid UUID' }),
    assignmentId: z.uuid({ message: 'Assignment ID must be a valid UUID' }),
  })
  .strict();

export const employeeDocumentParamsSchema = z
  .object({
    id: z.uuid({ message: 'Employee ID must be a valid UUID' }),
    documentId: z.uuid({ message: 'Document ID must be a valid UUID' }),
  })
  .strict();

export const branchModuleEmployeesParamsSchema = z
  .object({
    branchId: z.uuid({ message: 'Branch ID must be a valid UUID' }),
    moduleId: z.uuid({ message: 'Module ID must be a valid UUID' }),
  })
  .strict();

export const listEmployeesQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(PAGINATION_DEFAULTS.DEFAULT_PAGE),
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
    branchId: z.uuid({ message: 'branchId must be a valid UUID' }).optional(),
    moduleId: z.uuid({ message: 'moduleId must be a valid UUID' }).optional(),
    assignmentRole: z.enum(['HEAD', 'EMPLOYEE']).optional(),
    status: z.enum(['all', 'active', 'inactive']).default('all'),
    onboardingStatus: z.enum(['all', 'PENDING', 'COMPLETED']).default('all'),
    sortBy: z
      .enum(['createdAt', 'updatedAt', 'fullName', 'employeeCode', 'joiningDate', 'isActive'])
      .default('createdAt'),
    sortOrder: z.enum(['asc', 'desc']).default('desc'),
  })
  .strict();
