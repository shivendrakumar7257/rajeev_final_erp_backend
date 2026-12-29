import { z } from 'zod';
import { env } from '../../../config/env.js';
import { isSafeWebsiteUrl, isValidHexColor } from '../hrms.constants.js';

const FRONT_FIELD_ALLOWLIST = [
  'organizationLogo',
  'organizationName',
  'employeePhoto',
  'fullName',
  'employeeCode',
  'designation',
  'department',
  'branch',
  'qrCode',
] as const;

const BACK_FIELD_ALLOWLIST = [
  'barcode',
  'bloodGroup',
  'emergencyContact',
  'organizationAddress',
  'officialContact',
  'issueDate',
  'validUntil',
  'authorizedSignature',
  'termsAndInstructions',
] as const;

export const idCardEmployeeIdParamsSchema = z
  .object({
    employeeId: z.uuid({ message: 'employeeId must be a valid UUID' }),
  })
  .strict();

export const idCardIdParamsSchema = z
  .object({
    cardId: z.uuid({ message: 'cardId must be a valid UUID' }),
  })
  .strict();

export const bulkJobIdParamsSchema = z
  .object({
    jobId: z.uuid({ message: 'jobId must be a valid UUID' }),
  })
  .strict();

export const publicVerifyTokenParamsSchema = z
  .object({
    token: z
      .string()
      .trim()
      .min(20, 'Invalid verification token')
      .max(200, 'Invalid verification token')
      .regex(/^[A-Za-z0-9_-]+$/, 'Invalid verification token format'),
  })
  .strict();

export const upsertIdCardSettingsBodySchema = z
  .object({
    organizationDisplayName: z.string().trim().min(2).max(150),
    companyAddress: z.string().trim().min(10).max(500),
    officialContactNumber: z.string().trim().min(6).max(30),
    officialWebsite: z
      .string()
      .trim()
      .refine((v) => v === '' || isSafeWebsiteUrl(v), 'officialWebsite must be a valid http(s) URL')
      .transform((v) => (v === '' ? null : v))
      .nullable()
      .optional(),
    primaryColor: z
      .string()
      .trim()
      .refine(isValidHexColor, 'primaryColor must be a valid hex color (#RRGGBB)')
      .default('#0F4C81'),
    secondaryColor: z
      .string()
      .trim()
      .refine(isValidHexColor, 'secondaryColor must be a valid hex color (#RRGGBB)')
      .default('#1E88E5'),
    validityMonths: z.number().int().min(1).max(120).default(24),
    frontDisplayFields: z
      .array(z.enum(FRONT_FIELD_ALLOWLIST))
      .min(1)
      .default([...FRONT_FIELD_ALLOWLIST]),
    backDisplayFields: z
      .array(z.enum(BACK_FIELD_ALLOWLIST))
      .min(1)
      .default([
        'barcode',
        'organizationAddress',
        'officialContact',
        'issueDate',
        'validUntil',
        'authorizedSignature',
        'termsAndInstructions',
      ]),
    showBloodGroup: z.boolean().default(false),
    showEmergencyContact: z.boolean().default(false),
    termsAndInstructions: z.string().trim().max(1000).nullable().optional(),
    autoGenerationEnabled: z.boolean().default(false),
    publicQrVerificationEnabled: z.boolean().default(false),
    publicShowEmployeeName: z.boolean().default(true),
    publicShowMaskedCode: z.boolean().default(true),
    publicShowDesignation: z.boolean().default(true),
  })
  .strict();

export const revokeIdCardBodySchema = z
  .object({
    reason: z.string().trim().min(5, 'Revocation reason must be at least 5 characters').max(500),
  })
  .strict();

export const bulkGenerateIdCardsBodySchema = z
  .object({
    employeeIds: z
      .array(z.uuid({ message: 'Each employeeId must be a valid UUID' }))
      .min(1, 'Provide at least one employeeId')
      .max(env.ID_CARD_BULK_MAX_EMPLOYEES, `Maximum ${env.ID_CARD_BULK_MAX_EMPLOYEES} employees per batch`),
    layout: z.enum(['CARD', 'A4']).default('A4'),
    regenerateExisting: z.boolean().default(false),
  })
  .strict();

export const downloadCardQuerySchema = z
  .object({
    layout: z.enum(['CARD', 'A4']).default('CARD'),
  })
  .strict();
