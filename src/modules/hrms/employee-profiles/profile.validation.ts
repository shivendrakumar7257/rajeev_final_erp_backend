import { z } from 'zod';
import { normalizeEmail, normalizeIndianMobile } from '../../../utils/normalize.js';
import { isValidIsoCalendarDate } from '../hrms.constants.js';

const BLOOD_GROUPS = new Set(['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']);

const mobileField = (label: string) =>
  z.string({ error: `${label} is required` }).transform((val, ctx) => {
    const normalized = normalizeIndianMobile(val);
    if (!normalized) {
      ctx.addIssue({
        code: 'custom',
        message: `${label} must be a valid Indian mobile number`,
      });
      return z.NEVER;
    }
    return normalized;
  });

const optionalMobileField = (label: string) =>
  z
    .string()
    .trim()
    .transform((val, ctx) => {
      if (val === '') return null;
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
    .nullable()
    .optional();

const isoDateField = (label: string, minYear = 1900, maxYear = 2200) =>
  z
    .string({ error: `${label} is required` })
    .trim()
    .refine(
      (v) => isValidIsoCalendarDate(v, minYear, maxYear),
      `${label} must be a valid calendar date in YYYY-MM-DD format`,
    );

export const profileEmployeeIdParamsSchema = z
  .object({
    employeeId: z.uuid({ message: 'employeeId must be a valid UUID' }),
  })
  .strict();

export const profileItemParamsSchema = z
  .object({
    employeeId: z.uuid({ message: 'employeeId must be a valid UUID' }),
    itemId: z.uuid({ message: 'itemId must be a valid UUID' }),
  })
  .strict();

export const selfItemParamsSchema = z
  .object({
    itemId: z.uuid({ message: 'itemId must be a valid UUID' }),
  })
  .strict();

const baseProfileUpdateFields = {
  secondaryMobile: optionalMobileField('Secondary mobile'),
  bloodGroup: z
    .string()
    .trim()
    .toUpperCase()
    .refine((v) => v === '' || BLOOD_GROUPS.has(v), 'Invalid blood group')
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional(),
  maritalStatus: z
    .enum(['SINGLE', 'MARRIED', 'DIVORCED', 'WIDOWED', 'SEPARATED', 'PREFER_NOT_TO_SAY'])
    .nullable()
    .optional(),
  nationality: z.string().trim().min(2).max(80).nullable().optional(),
  currentAddress: z.string().trim().min(10).max(1000).nullable().optional(),
  permanentAddress: z.string().trim().min(10).max(1000).nullable().optional(),
  sameAsCurrentAddress: z.boolean().optional(),
  personalEmail: z
    .string()
    .trim()
    .transform((val, ctx) => {
      if (val === '') return null;
      const norm = normalizeEmail(val);
      if (!z.email().safeParse(norm).success) {
        ctx.addIssue({ code: 'custom', message: 'personalEmail must be a valid email address' });
        return z.NEVER;
      }
      return norm;
    })
    .nullable()
    .optional(),
  professionalSummary: z.string().trim().max(2000).nullable().optional(),
};

export const selfUpdateProfileBodySchema = z
  .object({
    ...baseProfileUpdateFields,
  })
  .strict()
  .superRefine((data, ctx) => {
    if (
      data.sameAsCurrentAddress === false &&
      data.permanentAddress !== undefined &&
      (data.permanentAddress === null || data.permanentAddress.trim().length < 10)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['permanentAddress'],
        message: 'permanentAddress is required when sameAsCurrentAddress is false',
      });
    }
  });

export const hrUpdateProfileBodySchema = z
  .object({
    ...baseProfileUpdateFields,
    workLocation: z.string().trim().min(2).max(150).nullable().optional(),
    gender: z.enum(['MALE', 'FEMALE', 'OTHER', 'PREFER_NOT_TO_SAY']).optional(),
    employmentType: z
      .enum(['FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERN', 'CONSULTANT', 'PROBATION'])
      .nullable()
      .optional(),
    reportingManagerId: z.uuid({ message: 'reportingManagerId must be a valid UUID' }).nullable().optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (
      data.sameAsCurrentAddress === false &&
      data.permanentAddress !== undefined &&
      (data.permanentAddress === null || data.permanentAddress.trim().length < 10)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['permanentAddress'],
        message: 'permanentAddress is required when sameAsCurrentAddress is false',
      });
    }
  });

// Emergency Contacts
export const createEmergencyContactBodySchema = z
  .object({
    fullName: z.string().trim().min(2).max(150),
    relationship: z.string().trim().min(2).max(80),
    mobile: mobileField('Emergency contact mobile'),
    alternateMobile: optionalMobileField('Alternate mobile'),
    address: z.string().trim().min(5).max(1000).nullable().optional(),
    isPrimary: z.boolean().default(false),
  })
  .strict();

export const updateEmergencyContactBodySchema = z
  .object({
    fullName: z.string().trim().min(2).max(150).optional(),
    relationship: z.string().trim().min(2).max(80).optional(),
    mobile: mobileField('Emergency contact mobile').optional(),
    alternateMobile: optionalMobileField('Alternate mobile'),
    address: z.string().trim().min(5).max(1000).nullable().optional(),
    isPrimary: z.boolean().optional(),
  })
  .strict();

// Dependents
export const createDependentBodySchema = z
  .object({
    fullName: z.string().trim().min(2).max(150),
    relationship: z.string().trim().min(2).max(80),
    dateOfBirth: isoDateField('dateOfBirth', 1900, 2100).nullable().optional(),
    gender: z.enum(['MALE', 'FEMALE', 'OTHER', 'PREFER_NOT_TO_SAY']).nullable().optional(),
    contactNumber: optionalMobileField('Contact number'),
    isEmergencyContact: z.boolean().default(false),
  })
  .strict();

export const updateDependentBodySchema = createDependentBodySchema.partial().strict();

// Qualifications
function validateQualificationResult(
  data: {
    startYear?: number | null;
    passingYear?: number | null;
    resultType?: string | null;
    resultValue?: string | null;
  },
  ctx: z.RefinementCtx,
) {
  const currentYear = new Date().getUTCFullYear() + 5;
  if (data.startYear !== undefined && data.startYear !== null) {
    if (data.startYear < 1940 || data.startYear > currentYear) {
      ctx.addIssue({
        code: 'custom',
        path: ['startYear'],
        message: `startYear must be between 1940 and ${currentYear}`,
      });
    }
  }
  if (data.passingYear !== undefined && data.passingYear !== null) {
    if (data.passingYear < 1940 || data.passingYear > currentYear) {
      ctx.addIssue({
        code: 'custom',
        path: ['passingYear'],
        message: `passingYear must be between 1940 and ${currentYear}`,
      });
    }
  }
  if (
    data.startYear !== undefined &&
    data.startYear !== null &&
    data.passingYear !== undefined &&
    data.passingYear !== null &&
    data.passingYear < data.startYear
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['passingYear'],
      message: 'passingYear must be greater than or equal to startYear',
    });
  }

  if (data.resultType === 'PERCENTAGE' && data.resultValue !== undefined && data.resultValue !== null) {
    const num = Number(data.resultValue);
    if (!Number.isFinite(num) || num < 0 || num > 100) {
      ctx.addIssue({
        code: 'custom',
        path: ['resultValue'],
        message: 'Percentage resultValue must be between 0 and 100',
      });
    }
  } else if (data.resultType === 'CGPA' && data.resultValue !== undefined && data.resultValue !== null) {
    const num = Number(data.resultValue);
    if (!Number.isFinite(num) || num < 0 || num > 10) {
      ctx.addIssue({
        code: 'custom',
        path: ['resultValue'],
        message: 'CGPA resultValue must be between 0 and 10',
      });
    }
  } else if (data.resultType === 'GPA' && data.resultValue !== undefined && data.resultValue !== null) {
    const num = Number(data.resultValue);
    if (!Number.isFinite(num) || num < 0 || num > 5) {
      ctx.addIssue({
        code: 'custom',
        path: ['resultValue'],
        message: 'GPA resultValue must be between 0 and 5',
      });
    }
  }
}

export const createQualificationBodySchema = z
  .object({
    qualificationName: z.string().trim().min(2).max(150),
    institutionName: z.string().trim().min(2).max(200),
    universityOrBoard: z.string().trim().min(2).max(200),
    specialization: z.string().trim().min(1).max(150).nullable().optional(),
    startYear: z.number().int().nullable().optional(),
    passingYear: z.number().int().nullable().optional(),
    resultType: z
      .enum(['PERCENTAGE', 'CGPA', 'GPA', 'GRADE', 'DIVISION', 'PASS_FAIL'])
      .nullable()
      .optional(),
    resultValue: z.string().trim().min(1).max(40).nullable().optional(),
    documentId: z.uuid({ message: 'documentId must be a valid UUID' }).nullable().optional(),
  })
  .strict()
  .superRefine(validateQualificationResult);

export const updateQualificationBodySchema = z
  .object({
    qualificationName: z.string().trim().min(2).max(150).optional(),
    institutionName: z.string().trim().min(2).max(200).optional(),
    universityOrBoard: z.string().trim().min(2).max(200).optional(),
    specialization: z.string().trim().min(1).max(150).nullable().optional(),
    startYear: z.number().int().nullable().optional(),
    passingYear: z.number().int().nullable().optional(),
    resultType: z
      .enum(['PERCENTAGE', 'CGPA', 'GPA', 'GRADE', 'DIVISION', 'PASS_FAIL'])
      .nullable()
      .optional(),
    resultValue: z.string().trim().min(1).max(40).nullable().optional(),
    documentId: z.uuid({ message: 'documentId must be a valid UUID' }).nullable().optional(),
  })
  .strict()
  .superRefine(validateQualificationResult);

// Work Experience
export const createWorkExperienceBodySchema = z
  .object({
    companyName: z.string().trim().min(2).max(200),
    designation: z.string().trim().min(2).max(150),
    department: z.string().trim().min(1).max(150).nullable().optional(),
    joiningDate: isoDateField('joiningDate', 1950, 2100),
    relievingDate: isoDateField('relievingDate', 1950, 2100).nullable().optional(),
    isCurrentEmployment: z.boolean().default(false),
    workLocation: z.string().trim().max(150).nullable().optional(),
    reasonForLeaving: z.string().trim().max(1000).nullable().optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    experienceDocumentId: z
      .uuid({ message: 'experienceDocumentId must be a valid UUID' })
      .nullable()
      .optional(),
    relievingDocumentId: z
      .uuid({ message: 'relievingDocumentId must be a valid UUID' })
      .nullable()
      .optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.relievingDate && data.relievingDate < data.joiningDate) {
      ctx.addIssue({
        code: 'custom',
        path: ['relievingDate'],
        message: 'relievingDate must be on or after joiningDate',
      });
    }
    if (data.isCurrentEmployment && data.relievingDate) {
      ctx.addIssue({
        code: 'custom',
        path: ['relievingDate'],
        message: 'Current employment cannot have a relievingDate',
      });
    }
  });

export const updateWorkExperienceBodySchema = z
  .object({
    companyName: z.string().trim().min(2).max(200).optional(),
    designation: z.string().trim().min(2).max(150).optional(),
    department: z.string().trim().min(1).max(150).nullable().optional(),
    joiningDate: isoDateField('joiningDate', 1950, 2100).optional(),
    relievingDate: isoDateField('relievingDate', 1950, 2100).nullable().optional(),
    isCurrentEmployment: z.boolean().optional(),
    workLocation: z.string().trim().max(150).nullable().optional(),
    reasonForLeaving: z.string().trim().max(1000).nullable().optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    experienceDocumentId: z
      .uuid({ message: 'experienceDocumentId must be a valid UUID' })
      .nullable()
      .optional(),
    relievingDocumentId: z
      .uuid({ message: 'relievingDocumentId must be a valid UUID' })
      .nullable()
      .optional(),
  })
  .strict();

// Professional Registrations
export const createProfessionalRegistrationBodySchema = z
  .object({
    registrationType: z.string().trim().min(2).max(120),
    registrationNumber: z.string().trim().min(2).max(120),
    issuingAuthority: z.string().trim().min(2).max(200),
    registrationCouncil: z.string().trim().min(2).max(200).nullable().optional(),
    specialization: z.string().trim().min(2).max(150).nullable().optional(),
    issueDate: isoDateField('issueDate', 1950, 2100),
    expiryDate: isoDateField('expiryDate', 1950, 2200).nullable().optional(),
    documentId: z.uuid({ message: 'documentId must be a valid UUID' }).nullable().optional(),
    previousRegistrationId: z
      .uuid({ message: 'previousRegistrationId must be a valid UUID' })
      .nullable()
      .optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.expiryDate && data.expiryDate < data.issueDate) {
      ctx.addIssue({
        code: 'custom',
        path: ['expiryDate'],
        message: 'expiryDate must be on or after issueDate',
      });
    }
  });

export const updateProfessionalRegistrationBodySchema = z
  .object({
    registrationType: z.string().trim().min(2).max(120).optional(),
    registrationNumber: z.string().trim().min(2).max(120).optional(),
    issuingAuthority: z.string().trim().min(2).max(200).optional(),
    registrationCouncil: z.string().trim().min(2).max(200).nullable().optional(),
    specialization: z.string().trim().min(2).max(150).nullable().optional(),
    issueDate: isoDateField('issueDate', 1950, 2100).optional(),
    expiryDate: isoDateField('expiryDate', 1950, 2200).nullable().optional(),
    documentId: z.uuid({ message: 'documentId must be a valid UUID' }).nullable().optional(),
  })
  .strict();

export const verifyProfessionalRegistrationBodySchema = z
  .object({
    status: z.enum(['VERIFIED', 'REJECTED']),
  })
  .strict();
