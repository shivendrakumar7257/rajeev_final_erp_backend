import { z } from 'zod';
import { ISO_DATE_REGEX, UUID_REGEX } from '../hrms.constants.js';

const uuidSchema = z.string().regex(UUID_REGEX, 'Must be a valid UUID');
const dateSchema = z.string().regex(ISO_DATE_REGEX, 'Must be YYYY-MM-DD');
const moneySchema = z.union([z.string(), z.number()]).transform((v) => String(v).trim()).refine(
  (s) => /^\d+(\.\d{1,2})?$/.test(s),
  'Must be a non-negative decimal with up to 2 decimal places',
);
const positiveMoneySchema = moneySchema.refine((s) => Number(s) > 0, 'Amount must be greater than zero');
const rateSchema = z.union([z.string(), z.number()]).transform((v) => String(v).trim()).refine(
  (s) => /^\d+(\.\d{1,4})?$/.test(s),
  'Rate must be a non-negative decimal with up to 4 decimal places',
);

export const loanIdParamSchema = z.object({ id: uuidSchema });
export const loanPolicyVersionParamSchema = z.object({ id: uuidSchema, versionId: uuidSchema });
export const loanRepaymentParamSchema = z.object({ id: uuidSchema, paymentId: uuidSchema });

export const createLoanTypeBodySchema = z.object({
  loanTypeCode: z.string().trim().min(2).max(40).regex(/^[A-Z0-9_-]+$/i).optional(),
  loanTypeName: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1000).optional().nullable(),
  category: z.enum(['EMPLOYEE_LOAN', 'SALARY_ADVANCE']).default('EMPLOYEE_LOAN'),
}).strict();

export const updateLoanTypeBodySchema = z.object({
  loanTypeName: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(1000).optional().nullable(),
  category: z.enum(['EMPLOYEE_LOAN', 'SALARY_ADVANCE']).optional(),
}).strict();

export const loanStatusToggleSchema = z.object({
  isActive: z.boolean(),
}).strict();

export const loanPolicyVersionFieldsSchema = z.object({
  applicableBranchIds: z.array(uuidSchema).default([]),
  applicableDepartmentIds: z.array(uuidSchema).default([]),
  applicableEmploymentTypes: z.array(z.string().trim().min(1)).default([]),
  minServiceMonths: z.number().int().min(0).max(600).default(0),
  allowDuringProbation: z.boolean().default(false),
  minLoanAmount: positiveMoneySchema,
  maxLoanAmount: positiveMoneySchema,
  maxSalaryMultiple: rateSchema.optional().nullable(),
  minRepaymentMonths: z.number().int().min(1).max(360).default(1),
  maxRepaymentMonths: z.number().int().min(1).max(360).default(12),
  interestMethod: z.enum(['ZERO_INTEREST', 'FLAT_INTEREST', 'REDUCING_BALANCE']).default('ZERO_INTEREST'),
  annualInterestRate: rateSchema.default('0'),
  allowInterestFree: z.boolean().default(true),
  maxConcurrentLoans: z.number().int().min(1).max(20).default(1),
  maxSalaryRecoveryPercent: rateSchema.default('50'),
  minRemainingSalary: moneySchema.default('0'),
  requiredDocuments: z.array(z.string().trim().min(1)).default([]),
  allowEarlyRepayment: z.boolean().default(true),
  approvalWorkflowId: uuidSchema.optional().nullable(),
  repaymentStartRule: z.enum(['NEXT_PAYROLL_CYCLE', 'DISBURSEMENT_MONTH', 'CUSTOM_DATE']).default('NEXT_PAYROLL_CYCLE'),
  effectiveFrom: dateSchema,
  effectiveTo: dateSchema.optional().nullable(),
}).strict();

export const createLoanPolicyBodySchema = z.object({
  loanTypeId: uuidSchema,
  policyCode: z.string().trim().min(2).max(40).regex(/^[A-Z0-9_-]+$/i).optional(),
  policyName: z.string().trim().min(2).max(160),
  description: z.string().trim().max(1000).optional().nullable(),
  initialVersion: loanPolicyVersionFieldsSchema.optional(),
}).strict();

export const updateLoanPolicyBodySchema = z.object({
  policyName: z.string().trim().min(2).max(160).optional(),
  description: z.string().trim().max(1000).optional().nullable(),
  isActive: z.boolean().optional(),
}).strict();

export const loanPreviewBodySchema = z.object({
  loanTypeId: uuidSchema,
  requestedAmount: positiveMoneySchema,
  requestedRepaymentMonths: z.number().int().min(1).max(360),
  repaymentStartDate: dateSchema.optional(),
}).strict();

export const loanApplyBodySchema = z.object({
  loanTypeId: uuidSchema,
  requestedAmount: positiveMoneySchema,
  requestedRepaymentMonths: z.number().int().min(1).max(360),
  preferredEmi: positiveMoneySchema.optional().nullable(),
  reason: z.string().trim().min(3).max(2000),
  requiredDate: dateSchema,
  employeeRemarks: z.string().trim().max(1000).optional().nullable(),
  consentRecorded: z.boolean().default(true),
}).strict();

export const loanApproveBodySchema = z.object({
  approvedAmount: positiveMoneySchema.optional(),
  approvedMonths: z.number().int().min(1).max(360).optional(),
  remarks: z.string().trim().max(1000).optional().nullable(),
}).strict();

export const loanRejectBodySchema = z.object({
  reason: z.string().trim().min(3).max(1000),
}).strict();

export const loanDisburseBodySchema = z.object({
  disbursedAmount: positiveMoneySchema.optional(),
  paymentDate: dateSchema,
  paymentMode: z.enum(['BANK_TRANSFER', 'CHEQUE', 'CASH', 'UPI']),
  transactionReference: z.string().trim().min(2).max(120),
  repaymentStartDate: dateSchema.optional(),
  idempotencyKey: z.string().trim().min(4).max(120),
  remarks: z.string().trim().max(1000).optional().nullable(),
}).strict();

export const loanRepayBodySchema = z.object({
  amount: positiveMoneySchema,
  paymentDate: dateSchema,
  paymentMode: z.enum(['BANK_TRANSFER', 'CHEQUE', 'CASH', 'UPI', 'SALARY_DEDUCTION']),
  transactionReference: z.string().trim().max(120).optional().nullable(),
  isEarlySettlement: z.boolean().optional().default(false),
  idempotencyKey: z.string().trim().min(4).max(120),
  remarks: z.string().trim().max(1000).optional().nullable(),
}).strict();

export const loanReverseBodySchema = z.object({
  reason: z.string().trim().min(3).max(1000),
}).strict();

export const loanRestructureBodySchema = z.object({
  newRepaymentMonths: z.number().int().min(1).max(360),
  newAnnualInterestRate: rateSchema.optional(),
  effectiveDate: dateSchema,
  reason: z.string().trim().min(3).max(1000),
}).strict();

export const loanCloseBodySchema = z.object({
  closureReason: z.string().trim().min(3).max(1000),
}).strict();

export const loanListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  branchId: uuidSchema.optional(),
  employeeId: uuidSchema.optional(),
  status: z.string().trim().optional(),
  category: z.enum(['EMPLOYEE_LOAN', 'SALARY_ADVANCE']).optional(),
  format: z.enum(['csv', 'xlsx']).optional(),
});
