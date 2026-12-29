import { z } from 'zod';
import { validateLetterTemplatePlaceholders } from './letter.pdf.js';

export const letterIdParamsSchema = z.object({ id: z.uuid() }).strict();
export const letterEmployeeIdParamsSchema = z.object({ employeeId: z.uuid() }).strict();

const templateTextRefinement = (label: string) =>
  z.string().trim().min(5).max(12000).superRefine((val, ctx) => {
    const check = validateLetterTemplatePlaceholders(val);
    if (!check.valid) {
      ctx.addIssue({
        code: 'custom',
        message: `${label} contains disallowed or unsupported placeholder(s): ${check.invalidTokens.join(', ')}. Salary placeholders are not permitted.`,
      });
    }
    if (/<script\b/i.test(val)) {
      ctx.addIssue({
        code: 'custom',
        message: `${label} must not contain script tags`,
      });
    }
  });

export const createLetterTemplateBodySchema = z
  .object({
    letterType: z.enum(['OFFER_LETTER', 'APPOINTMENT_LETTER']),
    templateName: z.string().trim().min(2).max(150),
    subject: templateTextRefinement('subject'),
    bodyContent: templateTextRefinement('bodyContent'),
    isActive: z.boolean().default(true),
  })
  .strict();

export const updateLetterTemplateBodySchema = z
  .object({
    templateName: z.string().trim().min(2).max(150).optional(),
    subject: templateTextRefinement('subject').optional(),
    bodyContent: templateTextRefinement('bodyContent').optional(),
    isActive: z.boolean().optional(),
  })
  .strict();

export const previewOrIssueLetterBodySchema = z
  .object({
    templateId: z.uuid({ message: 'templateId must be a valid UUID' }),
    probationPeriod: z.string().trim().max(80).optional(),
    noticePeriod: z.string().trim().max(80).optional(),
    authorizedSignatory: z.string().trim().max(150).optional(),
  })
  .strict();

export const revokeLetterBodySchema = z
  .object({
    reason: z.string().trim().min(5).max(500),
  })
  .strict();
