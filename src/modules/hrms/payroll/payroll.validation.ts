import { z } from 'zod';
import { isValidBankAccountNumber, isValidIfsc, normalizeIfsc } from '../../../utils/bank-security.js';
import { isValidIsoCalendarDate, UUID_REGEX } from '../hrms.constants.js';

const uuidSchema = z.string().trim().regex(UUID_REGEX, 'Must be a valid UUID');

const isoDateSchema = z
  .string()
  .trim()
  .refine((v) => isValidIsoCalendarDate(v), 'Must be a valid YYYY-MM-DD calendar date');

const decimalStringSchema = z
  .union([z.string().trim(), z.number()])
  .transform((v) => (typeof v === 'number' ? String(v) : v))
  .refine((v) => /^\d+(\.\d{1,4})?$/.test(v), 'Must be a valid non-negative decimal with up to 4 decimal places');

const signedDecimalStringSchema = z
  .union([z.string().trim(), z.number()])
  .transform((v) => (typeof v === 'number' ? String(v) : v))
  .refine((v) => /^-?\d+(\.\d{1,4})?$/.test(v), 'Must be a valid decimal with up to 4 decimal places');

const positiveDecimalStringSchema = z
  .union([z.string().trim(), z.number()])
  .transform((v) => (typeof v === 'number' ? String(v) : v))
  .refine((v) => /^\d+(\.\d{1,2})?$/.test(v) && /[1-9]/.test(v), 'Must be a positive decimal amount with up to 2 decimal places');

const currencySchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, 'Currency must be a 3-letter ISO code')
  .default('INR');

export const idParamSchema = z.object({ id: uuidSchema });
export const employeeIdParamSchema = z.object({ employeeId: uuidSchema });
export const structureVersionParamSchema = z.object({ id: uuidSchema, versionId: uuidSchema });
export const payrollRunEmployeeParamSchema = z.object({ id: uuidSchema, employeeId: uuidSchema });

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(20),
  search: z.string().trim().max(120).optional(),
});

// ============================================================================
// Salary Component Schemas
// ============================================================================

export const salaryComponentTypeEnum = z.enum([
  'EARNING',
  'DEDUCTION',
  'EMPLOYER_COST',
  'INFORMATIONAL',
]);

export const salaryCalculationTypeEnum = z.enum([
  'FIXED_AMOUNT',
  'PERCENTAGE_OF_COMPONENT',
  'PERCENTAGE_OF_DEFINED_BASE',
  'PERCENTAGE_OF_TARGET_GROSS',
  'PER_DAY_RATE',
  'PER_HOUR_RATE',
  'OVERTIME_RATE',
  'APPROVED_VARIABLE_AMOUNT',
]);

export const createSalaryComponentBodySchema = z
  .object({
    componentCode: z
      .string()
      .trim()
      .min(2)
      .max(40)
      .regex(/^[A-Z0-9_-]+$/i, 'componentCode must contain only letters, numbers, underscores, or hyphens')
      .optional(),
    componentName: z.string().trim().min(2).max(100),
    componentType: salaryComponentTypeEnum,
    calculationType: salaryCalculationTypeEnum,
    description: z.string().trim().max(500).optional().nullable(),
    isRecurring: z.boolean().default(true),
    isProratable: z.boolean().default(true),
    includeInGross: z.boolean().optional(),
    includeInCTC: z.boolean().optional(),
    affectsNetPay: z.boolean().optional(),
    isTaxableMetadata: z.boolean().default(false),
    isStatutoryComponent: z.boolean().default(false),
    displayOrder: z.coerce.number().int().min(0).max(10000).default(0),
  })
  .strict();

export const updateSalaryComponentBodySchema = z
  .object({
    componentName: z.string().trim().min(2).max(100).optional(),
    description: z.string().trim().max(500).optional().nullable(),
    isRecurring: z.boolean().optional(),
    isProratable: z.boolean().optional(),
    includeInGross: z.boolean().optional(),
    includeInCTC: z.boolean().optional(),
    affectsNetPay: z.boolean().optional(),
    isTaxableMetadata: z.boolean().optional(),
    isStatutoryComponent: z.boolean().optional(),
    displayOrder: z.coerce.number().int().min(0).max(10000).optional(),
  })
  .strict();

export const componentStatusBodySchema = z
  .object({
    isActive: z.boolean(),
  })
  .strict();

export const listSalaryComponentsQuerySchema = paginationQuerySchema.extend({
  componentType: salaryComponentTypeEnum.optional(),
  calculationType: salaryCalculationTypeEnum.optional(),
  isActive: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  includeDeleted: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

// ============================================================================
// Salary Structure Schemas
// ============================================================================

export const salaryBasisEnum = z.enum(['MONTHLY', 'DAILY', 'HOURLY']);

export const structureComponentItemSchema = z
  .object({
    salaryComponentId: uuidSchema,
    calculationType: salaryCalculationTypeEnum,
    fixedAmount: decimalStringSchema.optional().nullable(),
    percentageValue: decimalStringSchema.optional().nullable(),
    baseComponentId: uuidSchema.optional().nullable(),
    baseComponentIds: z.array(uuidSchema).max(30).optional().nullable(),
    perDayRate: decimalStringSchema.optional().nullable(),
    perHourRate: decimalStringSchema.optional().nullable(),
    overtimeMultiplier: decimalStringSchema.optional().nullable(),
    minAmount: decimalStringSchema.optional().nullable(),
    maxAmount: decimalStringSchema.optional().nullable(),
    isProratableOverride: z.boolean().optional().nullable(),
    isMandatory: z.boolean().default(false),
    displayOrder: z.coerce.number().int().min(0).max(10000).optional(),
  })
  .strict();

export const structureApplicabilityItemSchema = z
  .object({
    applicabilityType: z.enum([
      'ORGANIZATION',
      'BRANCH',
      'DEPARTMENT',
      'DESIGNATION',
      'EMPLOYMENT_TYPE',
      'EMPLOYEE',
    ]),
    branchId: uuidSchema.optional().nullable(),
    departmentId: uuidSchema.optional().nullable(),
    designationId: uuidSchema.optional().nullable(),
    employmentType: z
      .enum(['FULL_TIME', 'PART_TIME', 'CONTRACT', 'CONSULTANT', 'INTERN', 'PROBATION'])
      .optional()
      .nullable(),
    employeeProfileId: uuidSchema.optional().nullable(),
  })
  .strict();

export const createSalaryStructureBodySchema = z
  .object({
    structureCode: z
      .string()
      .trim()
      .min(2)
      .max(40)
      .regex(/^[A-Z0-9_-]+$/i)
      .optional(),
    structureName: z.string().trim().min(2).max(120),
    description: z.string().trim().max(500).optional().nullable(),
    currency: currencySchema,
    paymentFrequency: z.enum(['MONTHLY']).default('MONTHLY'),
    salaryBasis: salaryBasisEnum.default('MONTHLY'),
    effectiveFrom: isoDateSchema.optional(),
    effectiveTo: isoDateSchema.optional().nullable(),
    components: z.array(structureComponentItemSchema).min(1).max(100),
    applicabilities: z.array(structureApplicabilityItemSchema).max(100).optional(),
  })
  .strict();

export const updateSalaryStructureBodySchema = z
  .object({
    structureName: z.string().trim().min(2).max(120).optional(),
    description: z.string().trim().max(500).optional().nullable(),
    components: z.array(structureComponentItemSchema).min(1).max(100).optional(),
    applicabilities: z.array(structureApplicabilityItemSchema).max(100).optional(),
  })
  .strict();

export const createStructureVersionBodySchema = z
  .object({
    effectiveFrom: isoDateSchema,
    effectiveTo: isoDateSchema.optional().nullable(),
    salaryBasis: salaryBasisEnum.optional(),
    currency: currencySchema.optional(),
    changeNotes: z.string().trim().max(500).optional().nullable(),
    components: z.array(structureComponentItemSchema).min(1).max(100),
  })
  .strict();

export const previewStructureBodySchema = z
  .object({
    versionId: uuidSchema.optional(),
    targetGrossInput: decimalStringSchema.optional().nullable(),
    workingDaysQuantity: decimalStringSchema.optional().nullable(),
    workingHoursQuantity: decimalStringSchema.optional().nullable(),
    overtimeHoursQuantity: decimalStringSchema.optional().nullable(),
    overtimeHourlyRate: decimalStringSchema.optional().nullable(),
    variableAmountsByComponentId: z.record(z.string(), decimalStringSchema).optional(),
    roundingMethod: z
      .enum(['HALF_UP', 'HALF_EVEN', 'ROUND_UP', 'ROUND_DOWN', 'NEAREST_RUPEE', 'NEAREST_5', 'NEAREST_10'])
      .default('HALF_UP'),
  })
  .strict();

export const duplicateStructureBodySchema = z
  .object({
    structureName: z.string().trim().min(2).max(120),
    structureCode: z.string().trim().min(2).max(40).optional(),
    description: z.string().trim().max(500).optional().nullable(),
    effectiveFrom: isoDateSchema.optional(),
  })
  .strict();

export const structureStatusBodySchema = z
  .object({
    status: z.enum(['ACTIVE', 'INACTIVE', 'ARCHIVED']),
  })
  .strict();

export const listSalaryStructuresQuerySchema = paginationQuerySchema.extend({
  status: z.enum(['ACTIVE', 'INACTIVE', 'ARCHIVED']).optional(),
  salaryBasis: salaryBasisEnum.optional(),
  branchId: uuidSchema.optional(),
});

// ============================================================================
// Employee Salary Assignment & Revision Schemas
// ============================================================================

export const componentOverrideItemSchema = z
  .object({
    salaryComponentId: uuidSchema,
    calculationType: salaryCalculationTypeEnum.optional(),
    fixedAmount: decimalStringSchema.optional().nullable(),
    percentageValue: decimalStringSchema.optional().nullable(),
    perDayRate: decimalStringSchema.optional().nullable(),
    perHourRate: decimalStringSchema.optional().nullable(),
    overtimeMultiplier: decimalStringSchema.optional().nullable(),
    reason: z.string().trim().max(300).optional().nullable(),
  })
  .strict();

export const assignEmployeeSalaryBodySchema = z
  .object({
    payrollBranchId: uuidSchema,
    salaryStructureVersionId: uuidSchema,
    currency: currencySchema,
    salaryBasis: salaryBasisEnum.default('MONTHLY'),
    targetGrossInput: decimalStringSchema.optional().nullable(),
    dailyRate: decimalStringSchema.optional().nullable(),
    hourlyRate: decimalStringSchema.optional().nullable(),
    paymentMode: z.enum(['BANK_TRANSFER', 'CASH', 'CHEQUE']).default('BANK_TRANSFER'),
    effectiveFrom: isoDateSchema,
    effectiveTo: isoDateSchema.optional().nullable(),
    revisionReason: z.string().trim().max(500).optional().nullable(),
    overrides: z.array(componentOverrideItemSchema).max(50).optional(),
  })
  .strict();

export const createSalaryRevisionBodySchema = z
  .object({
    payrollBranchId: uuidSchema.optional(),
    salaryStructureVersionId: uuidSchema,
    revisionType: z
      .enum(['NEW_ASSIGNMENT', 'INCREASE', 'DECREASE', 'COMPONENT_REVISION', 'STRUCTURE_CHANGE'])
      .default('INCREASE'),
    effectiveFrom: isoDateSchema,
    currency: currencySchema.optional(),
    salaryBasis: salaryBasisEnum.optional(),
    targetGrossInput: decimalStringSchema.optional().nullable(),
    dailyRate: decimalStringSchema.optional().nullable(),
    hourlyRate: decimalStringSchema.optional().nullable(),
    paymentMode: z.enum(['BANK_TRANSFER', 'CASH', 'CHEQUE']).optional(),
    reason: z.string().trim().min(3).max(500),
    overrides: z.array(componentOverrideItemSchema).max(50).optional(),
  })
  .strict();

export const rejectWithReasonBodySchema = z
  .object({
    reason: z.string().trim().min(3).max(500),
  })
  .strict();

export const bulkSalaryAssignBodySchema = z
  .object({
    items: z
      .array(
        assignEmployeeSalaryBodySchema.extend({
          employeeProfileId: uuidSchema,
        }),
      )
      .min(1)
      .max(200),
  })
  .strict();

// ============================================================================
// Employee Bank Account Schemas
// ============================================================================

export const submitBankAccountBodySchema = z
  .object({
    accountHolderName: z.string().trim().min(2).max(120),
    bankName: z.string().trim().min(2).max(120),
    accountNumber: z
      .string()
      .trim()
      .refine((v) => isValidBankAccountNumber(v), 'Account number must be 6 to 20 digits (leading zeros preserved)'),
    confirmAccountNumber: z.string().trim(),
    ifscCode: z
      .string()
      .trim()
      .transform((v) => normalizeIfsc(v))
      .refine((v) => isValidIfsc(v), 'IFSC must follow standard 11-character format (e.g. SBIN0001234)'),
    branchName: z.string().trim().min(2).max(120),
    accountType: z.enum(['SAVINGS', 'CURRENT', 'SALARY', 'OTHER']),
    isPrimary: z
      .union([z.boolean(), z.enum(['true', 'false'])])
      .transform((v) => v === true || v === 'true')
      .optional(),
    remarks: z.string().trim().max(500).optional().nullable(),
  })
  .strict()
  .refine((data) => data.accountNumber === data.confirmAccountNumber, {
    path: ['confirmAccountNumber'],
    message: 'Account number and confirmation do not match',
  });

export const verifyBankAccountBodySchema = z
  .object({
    setAsPrimary: z.boolean().optional(),
    sharedAccountNote: z.string().trim().max(500).optional().nullable(),
    remarks: z.string().trim().max(500).optional().nullable(),
  })
  .strict();

export const deactivateBankAccountBodySchema = z
  .object({
    reason: z.string().trim().min(3).max(500),
  })
  .strict();

export const listBankAccountsQuerySchema = paginationQuerySchema.extend({
  branchId: uuidSchema.optional(),
  verificationStatus: z
    .enum(['PENDING_VERIFICATION', 'VERIFIED', 'REJECTED', 'INACTIVE', 'SUPERSEDED'])
    .optional(),
  sharedAccountFlagged: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

// ============================================================================
// Payroll Policy & Period Schemas
// ============================================================================

export const prorationBasisEnum = z.enum([
  'ACTUAL_CALENDAR_DAYS',
  'SCHEDULED_WORKING_DAYS',
  'CONFIGURED_FIXED_DIVISOR',
  'SCHEDULED_WORKING_SECONDS',
]);

export const roundingMethodEnum = z.enum([
  'HALF_UP',
  'HALF_EVEN',
  'ROUND_UP',
  'ROUND_DOWN',
  'NEAREST_RUPEE',
  'NEAREST_5',
  'NEAREST_10',
]);

export const payrollPolicyVersionFieldsSchema = z.object({
  effectiveFrom: isoDateSchema,
  effectiveTo: isoDateSchema.optional().nullable(),
  currency: currencySchema,
  payrollFrequency: z.enum(['MONTHLY']).default('MONTHLY'),
  salaryPeriodStartDay: z.coerce.number().int().min(1).max(28).default(1),
  salaryPeriodEndDay: z.coerce.number().int().min(1).max(31).optional().nullable(),
  attendanceCutoffDay: z.coerce.number().int().min(1).max(31).optional().nullable(),
  paymentDay: z.coerce.number().int().min(1).max(31).optional().nullable(),
  prorationBasis: prorationBasisEnum,
  configuredFixedDivisor: decimalStringSchema.optional().nullable(),
  roundingMethod: roundingMethodEnum.default('HALF_UP'),
  roundingScale: z.coerce.number().int().min(0).max(2).default(2),
  unpaidLeaveRepresentation: z
    .enum(['FULL_SALARY_WITH_DEDUCTION', 'DIRECT_PRORATION'])
    .default('FULL_SALARY_WITH_DEDUCTION'),
  overtimeCalculationBase: z
    .enum(['CONFIGURED_HOURLY_RATE', 'SALARY_DERIVED_HOURLY_RATE', 'BASIC_DERIVED_HOURLY_RATE'])
    .default('CONFIGURED_HOURLY_RATE'),
  defaultOvertimeHourlyRate: decimalStringSchema.optional().nullable(),
  defaultOvertimeMultiplier: decimalStringSchema.optional().nullable(),
  partialPaidLeaveRatio: decimalStringSchema.optional().nullable(),
  variableInputCutoffDaysBefore: z.coerce.number().int().min(0).max(20).optional().nullable(),
  requireApprovalWorkflow: z.boolean().default(true),
  requireMakerChecker: z.boolean().default(true),
  requireVerifiedBankForExport: z.boolean().default(true),
  requireVerifiedBankForPayment: z.boolean().default(true),
  requireStatutoryInputsVerified: z.boolean().default(false),
  allowLockWithPendingReview: z.boolean().default(false),
  autoLockAfterApproval: z.boolean().default(false),
  notes: z.string().trim().max(500).optional().nullable(),
});

export const createPayrollPolicyBodySchema = payrollPolicyVersionFieldsSchema
  .extend({
    branchId: uuidSchema.optional().nullable(),
    policyName: z.string().trim().min(2).max(120),
    description: z.string().trim().max(500).optional().nullable(),
    isDefault: z.boolean().default(false),
  })
  .strict();

export const updatePayrollPolicyBodySchema = z
  .object({
    policyName: z.string().trim().min(2).max(120).optional(),
    description: z.string().trim().max(500).optional().nullable(),
    isDefault: z.boolean().optional(),
  })
  .strict();

export const createPayrollPeriodBodySchema = z
  .object({
    year: z.coerce.number().int().min(2000).max(2100),
    month: z.coerce.number().int().min(1).max(12),
    periodStart: isoDateSchema.optional(),
    periodEnd: isoDateSchema.optional(),
    attendanceCutoff: isoDateSchema.optional(),
    paymentDate: isoDateSchema.optional(),
    currency: currencySchema,
  })
  .strict();

// ============================================================================
// Payroll Run, Adjustment, Hold, Payment, Export Schemas
// ============================================================================

export const createPayrollRunBodySchema = z
  .object({
    payrollPeriodId: uuidSchema,
    branchId: uuidSchema.optional().nullable(),
    payrollPolicyVersionId: uuidSchema.optional().nullable(),
    runType: z.enum(['REGULAR', 'CORRECTION', 'OFF_CYCLE', 'ARREARS']).default('REGULAR'),
    employeeProfileIds: z.array(uuidSchema).max(1000).optional(),
    notes: z.string().trim().max(500).optional().nullable(),
  })
  .strict();

export const payrollActionCommentSchema = z
  .object({
    comments: z.string().trim().max(500).optional().nullable(),
    reason: z.string().trim().max(500).optional().nullable(),
  })
  .strict();

export const createPayrollCorrectionBodySchema = z
  .object({
    reason: z.string().trim().min(3).max(500),
    employeeProfileIds: z.array(uuidSchema).max(1000).optional(),
  })
  .strict();

export const createPayrollAdjustmentBodySchema = z
  .object({
    employeeProfileId: uuidSchema,
    payrollPeriodId: uuidSchema,
    adjustmentType: z.enum([
      'ADDITIONAL_EARNING',
      'AUTHORIZED_DEDUCTION',
      'ARREARS',
      'CORRECTION',
      'PREVIOUS_PERIOD_ADJUSTMENT',
      'ROUNDING_ADJUSTMENT',
    ]),
    amount: positiveDecimalStringSchema,
    currency: currencySchema,
    referenceCode: z.string().trim().min(2).max(80),
    reason: z.string().trim().min(3).max(500),
    supportingEvidence: z.string().trim().max(500).optional().nullable(),
    externalSourceType: z.string().trim().max(60).optional().nullable(),
    externalSourceId: z.string().trim().max(120).optional().nullable(),
  })
  .strict();

export const holdSalaryBodySchema = z
  .object({
    reason: z.string().trim().min(3).max(500),
    remarks: z.string().trim().max(500).optional().nullable(),
    supportingDocRef: z.string().trim().max(255).optional().nullable(),
    heldAmount: positiveDecimalStringSchema.optional(),
  })
  .strict();

export const releaseSalaryBodySchema = z
  .object({
    remarks: z.string().trim().min(2).max(500),
  })
  .strict();

export const recordPaymentBodySchema = z
  .object({
    payrollRunEmployeeId: uuidSchema,
    amount: positiveDecimalStringSchema,
    paymentDate: isoDateSchema,
    paymentMode: z.enum(['BANK_TRANSFER', 'CASH', 'CHEQUE']),
    transactionReference: z.string().trim().min(2).max(120).optional().nullable(),
    batchReference: z.string().trim().min(2).max(120).optional().nullable(),
    idempotencyKey: z.string().trim().min(4).max(120),
    status: z.enum(['PAID', 'PAYMENT_PENDING', 'FAILED']).default('PAID'),
    remarks: z.string().trim().max(500).optional().nullable(),
  })
  .strict();

export const reversePaymentBodySchema = z
  .object({
    amount: positiveDecimalStringSchema.optional(),
    reason: z.string().trim().min(3).max(500),
    idempotencyKey: z.string().trim().min(4).max(120).optional(),
  })
  .strict();

export const paymentImportRowSchema = z
  .object({
    payrollRunEmployeeId: uuidSchema,
    amount: positiveDecimalStringSchema,
    paymentDate: isoDateSchema,
    paymentMode: z.enum(['BANK_TRANSFER', 'CASH', 'CHEQUE']).default('BANK_TRANSFER'),
    transactionReference: z.string().trim().min(2).max(120).optional().nullable(),
    status: z.enum(['PAID', 'FAILED']).default('PAID'),
    remarks: z.string().trim().max(500).optional().nullable(),
  })
  .strict();

export const paymentImportBodySchema = z
  .object({
    batchReference: z.string().trim().min(2).max(120),
    idempotencyKey: z.string().trim().min(4).max(120).optional(),
    rows: z.array(paymentImportRowSchema).min(1).max(1000),
  })
  .strict();

export const bankExportBodySchema = z
  .object({
    format: z.enum(['CSV', 'XLSX']).default('XLSX'),
    confirmExport: z.boolean().default(false),
    narration: z.string().trim().max(120).optional(),
    employeeProfileIds: z.array(uuidSchema).max(1000).optional(),
  })
  .strict();

// ============================================================================
// Payslip Schemas
// ============================================================================

export const reissuePayslipBodySchema = z
  .object({
    reason: z.string().trim().min(3).max(500),
    publishImmediately: z.boolean().default(false),
  })
  .strict();

export const revokePayslipBodySchema = z
  .object({
    reason: z.string().trim().min(3).max(500),
  })
  .strict();

export const bulkPayslipGenerateBodySchema = z
  .object({
    employeeProfileIds: z.array(uuidSchema).max(1000).optional(),
    publishImmediately: z.boolean().default(false),
  })
  .strict();

export const reportFilterQuerySchema = paginationQuerySchema.extend({
  branchId: uuidSchema.optional(),
  departmentId: uuidSchema.optional(),
  designationId: uuidSchema.optional(),
  employeeId: uuidSchema.optional(),
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  month: z.coerce.number().int().min(1).max(12).optional(),
  payrollRunId: uuidSchema.optional(),
  paymentStatus: z
    .enum(['UNPAID', 'PAYMENT_PENDING', 'PARTIALLY_PAID', 'PAID', 'FAILED', 'HELD', 'REVERSED'])
    .optional(),
  payrollStatus: z
    .enum([
      'DRAFT',
      'VALIDATING',
      'CALCULATING',
      'CALCULATED',
      'UNDER_REVIEW',
      'CHANGES_REQUESTED',
      'APPROVED',
      'LOCKED',
      'PARTIALLY_PAID',
      'PAID',
      'CANCELLED',
      'SUPERSEDED',
    ])
    .optional(),
  format: z.enum(['json', 'csv', 'xlsx', 'pdf']).default('json'),
});

export { signedDecimalStringSchema };
