import { z } from 'zod';
import { ISO_DATE_REGEX, UUID_REGEX } from '../hrms.constants.js';

const uuidSchema = z.string().regex(UUID_REGEX, 'Must be a valid UUID');
const dateSchema = z.string().regex(ISO_DATE_REGEX, 'Must be YYYY-MM-DD');
const moneySchema = z.union([z.string(), z.number()]).transform((v) => String(v).trim()).refine(
  (s) => /^\d+(\.\d{1,2})?$/.test(s),
  'Must be a non-negative decimal with up to 2 decimal places',
);
const rateSchema = z.union([z.string(), z.number()]).transform((v) => String(v).trim()).refine(
  (s) => /^\d+(\.\d{1,4})?$/.test(s),
  'Rate must be a non-negative decimal with up to 4 decimal places',
);

export const statIdParamSchema = z.object({ id: uuidSchema });
export const statEmployeeIdParamSchema = z.object({ employeeId: uuidSchema });

export const createStatutorySchemeBodySchema = z.object({
  schemeCode: z.string().trim().min(2).max(40).regex(/^[A-Z0-9_-]+$/i),
  schemeName: z.string().trim().min(2).max(160),
  schemeType: z.enum([
    'EPF',
    'EPS',
    'EDLI',
    'ESI',
    'TDS',
    'PROFESSIONAL_TAX',
    'LABOUR_WELFARE_FUND',
    'STATUTORY_BONUS',
    'GRATUITY',
  ]),
  description: z.string().trim().max(1000).optional().nullable(),
  isMandatory: z.boolean().default(true),
}).strict();

export const rateSlabInputSchema = z.object({
  slabOrder: z.number().int().min(1),
  minAmount: moneySchema,
  maxAmount: moneySchema.optional().nullable(),
  ratePercentage: rateSchema.optional().nullable(),
  employeeFixedAmount: moneySchema.optional().nullable(),
  employerFixedAmount: moneySchema.optional().nullable(),
  description: z.string().trim().max(300).optional().nullable(),
}).strict();

export const wageBaseRuleInputSchema = z.object({
  componentCode: z.string().trim().min(1).max(40),
  treatment: z.enum([
    'INCLUDED',
    'EXCLUDED',
    'LIMITED_EXCLUSION',
    'CONDITIONAL_INCLUSION',
    'EMPLOYER_ONLY',
    'TAXABLE_BENEFIT',
    'NON_CASH_BENEFIT',
  ]),
  exclusionLimit: moneySchema.optional().nullable(),
  exclusionPercent: rateSchema.optional().nullable(),
  notes: z.string().trim().max(300).optional().nullable(),
}).strict();

export const createStatutoryRuleBodySchema = z.object({
  schemeId: uuidSchema,
  jurisdiction: z.string().trim().min(2).max(40).default('INDIA'),
  stateCode: z.string().trim().max(20).optional().nullable(),
  taxYear: z.string().trim().regex(/^\d{4}-\d{2}$/, 'taxYear must be YYYY-YY').optional().nullable(),
  taxRegime: z.enum(['NEW_REGIME', 'OLD_REGIME']).optional().nullable(),
  effectiveFrom: dateSchema,
  effectiveTo: dateSchema.optional().nullable(),
  wageCeiling: moneySchema.optional().nullable(),
  employeeRate: rateSchema.optional().nullable(),
  employerRate: rateSchema.optional().nullable(),
  epsAllocationRate: rateSchema.optional().nullable(),
  epsWageCeiling: moneySchema.optional().nullable(),
  edliRate: rateSchema.optional().nullable(),
  adminChargeRate: rateSchema.optional().nullable(),
  minContribution: moneySchema.optional().nullable(),
  maxContribution: moneySchema.optional().nullable(),
  standardDeduction: moneySchema.optional().nullable(),
  rebateIncomeLimit: moneySchema.optional().nullable(),
  rebateMaxAmount: moneySchema.optional().nullable(),
  cessRate: rateSchema.optional().nullable(),
  frequency: z.enum(['MONTHLY', 'HALF_YEARLY', 'ANNUAL', 'EVENT_BASED']).default('MONTHLY'),
  specialDeductionMonth: z.number().int().min(1).max(12).optional().nullable(),
  dueDayOfMonth: z.number().int().min(1).max(31).optional().nullable(),
  roundingRule: z.string().trim().default('HALF_UP'),
  roundingScale: z.number().int().min(0).max(2).default(2),
  sourceTitle: z.string().trim().max(250).optional().nullable(),
  officialSourceUrl: z.string().trim().max(500).optional().nullable(),
  notificationRef: z.string().trim().max(160).optional().nullable(),
  verificationState: z.enum(['UNVERIFIED', 'VERIFIED', 'SYNTHETIC_TEST_ONLY']).default('UNVERIFIED'),
  isSyntheticTestRule: z.boolean().default(false),
  rateSlabs: z.array(rateSlabInputSchema).default([]),
  wageBaseRules: z.array(wageBaseRuleInputSchema).default([]),
  surchargeSlabsJson: z.array(
    z.object({
      minIncome: moneySchema,
      maxIncome: moneySchema.optional().nullable(),
      ratePercentage: rateSchema,
    }),
  ).default([]),
}).strict();

export const updateStatutoryRuleBodySchema = createStatutoryRuleBodySchema.partial().omit({ schemeId: true }).strict();

export const establishmentRegistrationBodySchema = z.object({
  branchId: uuidSchema.optional().nullable(),
  legalName: z.string().trim().min(2).max(200),
  jurisdiction: z.string().trim().default('INDIA'),
  stateCode: z.string().trim().min(2).max(20),
  epfoEstablishmentRef: z.string().trim().max(80).optional().nullable(),
  esicEmployerRef: z.string().trim().max(80).optional().nullable(),
  tan: z.string().trim().max(20).optional().nullable(),
  pan: z.string().trim().max(20).optional().nullable(),
  ptRegistrationRef: z.string().trim().max(80).optional().nullable(),
  lwfRegistrationRef: z.string().trim().max(80).optional().nullable(),
  registrationDate: dateSchema.optional().nullable(),
  coverageStatus: z.record(z.string(), z.unknown()).default({}),
}).strict();

export const employeeStatutoryProfileBodySchema = z.object({
  pan: z.string().trim().max(20).optional().nullable(),
  uan: z.string().trim().max(20).optional().nullable(),
  esicNumber: z.string().trim().max(25).optional().nullable(),
  jurisdictionStateCode: z.string().trim().max(20).optional().nullable(),
  defaultTaxRegime: z.enum(['NEW_REGIME', 'OLD_REGIME']).default('NEW_REGIME'),
  isExistingEpfMember: z.boolean().default(false),
  isPensionEligible: z.boolean().default(false),
  isEsiContinuedInPeriod: z.boolean().default(false),
  esiContributionPeriodRef: z.string().trim().max(40).optional().nullable(),
  voluntaryPfRate: rateSchema.optional().nullable(),
}).strict();

export const createTaxDeclarationBodySchema = z.object({
  taxYear: z.string().trim().regex(/^\d{4}-\d{2}$/, 'taxYear must be YYYY-YY'),
  taxRegime: z.enum(['NEW_REGIME', 'OLD_REGIME']).default('NEW_REGIME'),
  items: z.array(
    z.object({
      categoryCode: z.string().trim().min(2).max(40),
      categoryName: z.string().trim().min(2).max(160),
      declaredAmount: moneySchema,
      maxEligibleCap: moneySchema.optional().nullable(),
    }).strict(),
  ).min(1),
}).strict();

export const updateTaxDeclarationBodySchema = z.object({
  taxRegime: z.enum(['NEW_REGIME', 'OLD_REGIME']).optional(),
  items: z.array(
    z.object({
      categoryCode: z.string().trim().min(2).max(40),
      categoryName: z.string().trim().min(2).max(160),
      declaredAmount: moneySchema,
      maxEligibleCap: moneySchema.optional().nullable(),
    }).strict(),
  ).optional(),
}).strict();

export const approveTaxDeclarationBodySchema = z.object({
  remarks: z.string().trim().max(1000).optional().nullable(),
  itemDecisions: z.array(
    z.object({
      itemId: uuidSchema,
      approvedAmount: moneySchema,
      reviewerRemarks: z.string().trim().max(500).optional().nullable(),
    }).strict(),
  ).optional(),
}).strict();

export const taxReasonBodySchema = z.object({
  reason: z.string().trim().min(3).max(1000),
}).strict();

export const statutoryCalcBodySchema = z.object({
  employeeProfileId: uuidSchema,
  payrollPeriodId: uuidSchema.optional().nullable(),
  periodStart: dateSchema,
  periodEnd: dateSchema,
  allowSyntheticRules: z.boolean().default(false),
  persistExternalInputs: z.boolean().default(false),
}).strict();

export const complianceObligationPaymentBodySchema = z.object({
  amount: moneySchema,
  paymentDate: dateSchema,
  paymentReference: z.string().trim().min(2).max(120),
  challanReference: z.string().trim().max(120).optional().nullable(),
  idempotencyKey: z.string().trim().min(4).max(120),
  remarks: z.string().trim().max(1000).optional().nullable(),
}).strict();

export const complianceFilingRecordBodySchema = z.object({
  filingAcknowledgment: z.string().trim().min(2).max(120),
  filingDate: dateSchema,
}).strict();

export const complianceReportQuerySchema = z.object({
  reportType: z.string().trim().optional(),
  stateCode: z.string().trim().optional(),
  format: z.enum(['csv', 'xlsx', 'pdf']).optional(),
});
