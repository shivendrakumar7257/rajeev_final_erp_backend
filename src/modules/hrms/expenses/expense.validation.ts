import { z } from 'zod';
import { ISO_DATE_REGEX, UUID_REGEX } from '../hrms.constants.js';

const uuidSchema = z.string().regex(UUID_REGEX, 'Must be a valid UUID');
const dateSchema = z.string().regex(ISO_DATE_REGEX, 'Must be YYYY-MM-DD');
const moneySchema = z.union([z.string(), z.number()]).transform((v) => String(v).trim()).refine(
  (s) => /^\d+(\.\d{1,2})?$/.test(s),
  'Must be a non-negative decimal with up to 2 decimal places',
);
const positiveMoneySchema = moneySchema.refine((s) => Number(s) > 0, 'Amount must be greater than zero');

export const expIdParamSchema = z.object({ id: uuidSchema });
export const expItemParamSchema = z.object({ id: uuidSchema, itemId: uuidSchema });
export const expAttachmentParamSchema = z.object({ id: uuidSchema, attachmentId: uuidSchema });
export const expPolicyVersionParamSchema = z.object({ id: uuidSchema, versionId: uuidSchema });

export const createExpenseCategoryBodySchema = z.object({
  categoryCode: z.string().trim().min(2).max(40).regex(/^[A-Z0-9_-]+$/i).optional(),
  categoryName: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1000).optional().nullable(),
  applicableBranchIds: z.array(uuidSchema).default([]),
  requiresReceipt: z.boolean().default(true),
  requiresInvoiceNumber: z.boolean().default(false),
  requiresVendorName: z.boolean().default(false),
  isSensitiveMedical: z.boolean().default(false),
  isTaxable: z.boolean().default(false),
}).strict();

export const updateExpenseCategoryBodySchema = z.object({
  categoryName: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(1000).optional().nullable(),
  applicableBranchIds: z.array(uuidSchema).optional(),
  requiresReceipt: z.boolean().optional(),
  requiresInvoiceNumber: z.boolean().optional(),
  requiresVendorName: z.boolean().optional(),
  isSensitiveMedical: z.boolean().optional(),
  isTaxable: z.boolean().optional(),
}).strict();

export const expStatusToggleSchema = z.object({ isActive: z.boolean() }).strict();

export const expensePolicyVersionFieldsSchema = z.object({
  eligibleBranchIds: z.array(uuidSchema).default([]),
  eligibleDepartmentIds: z.array(uuidSchema).default([]),
  eligibleDesignationIds: z.array(uuidSchema).default([]),
  eligibleEmploymentTypes: z.array(z.string().trim().min(1)).default([]),
  maxClaimAmount: positiveMoneySchema.optional().nullable(),
  dailyLimit: positiveMoneySchema.optional().nullable(),
  monthlyLimit: positiveMoneySchema.optional().nullable(),
  annualLimit: positiveMoneySchema.optional().nullable(),
  receiptThreshold: moneySchema.default('0'),
  submissionDeadlineDays: z.number().int().min(1).max(365).default(30),
  maxAttachmentCount: z.number().int().min(1).max(50).default(10),
  allowedPaymentMethods: z.array(z.string().trim().min(1)).default(['CASH', 'CARD', 'UPI', 'BANK_TRANSFER']),
  reimbursementMethod: z.enum(['THROUGH_PAYROLL', 'SEPARATE_PAYMENT']).default('THROUGH_PAYROLL'),
  allowLateSubmission: z.boolean().default(false),
  allowExceptionApproval: z.boolean().default(false),
  approvalWorkflowId: uuidSchema.optional().nullable(),
  effectiveFrom: dateSchema,
  effectiveTo: dateSchema.optional().nullable(),
}).strict();

export const createExpensePolicyBodySchema = z.object({
  categoryId: uuidSchema,
  policyCode: z.string().trim().min(2).max(40).regex(/^[A-Z0-9_-]+$/i).optional(),
  policyName: z.string().trim().min(2).max(160),
  description: z.string().trim().max(1000).optional().nullable(),
  initialVersion: expensePolicyVersionFieldsSchema.optional(),
}).strict();

export const updateExpensePolicyBodySchema = z.object({
  policyName: z.string().trim().min(2).max(160).optional(),
  description: z.string().trim().max(1000).optional().nullable(),
  isActive: z.boolean().optional(),
}).strict();

export const expenseItemInputSchema = z.object({
  categoryId: uuidSchema,
  expenseDate: dateSchema,
  amount: positiveMoneySchema,
  vendorName: z.string().trim().max(160).optional().nullable(),
  invoiceNumber: z.string().trim().max(80).optional().nullable(),
  paymentMethod: z.string().trim().min(1).max(40).default('CASH'),
  businessPurpose: z.string().trim().min(2).max(1000),
  gstAmount: moneySchema.optional().nullable(),
  gstin: z.string().trim().max(20).optional().nullable(),
  employeeRemarks: z.string().trim().max(500).optional().nullable(),
}).strict();

export const createExpenseClaimBodySchema = z.object({
  title: z.string().trim().min(2).max(180),
  description: z.string().trim().max(2000).optional().nullable(),
  reimbursementMethod: z.enum(['THROUGH_PAYROLL', 'SEPARATE_PAYMENT']).default('THROUGH_PAYROLL'),
  idempotencyKey: z.string().trim().min(4).max(120).optional(),
  items: z.array(expenseItemInputSchema).min(1).max(50),
}).strict();

export const updateExpenseClaimBodySchema = z.object({
  title: z.string().trim().min(2).max(180).optional(),
  description: z.string().trim().max(2000).optional().nullable(),
  reimbursementMethod: z.enum(['THROUGH_PAYROLL', 'SEPARATE_PAYMENT']).optional(),
}).strict();

export const updateExpenseItemBodySchema = expenseItemInputSchema.partial().strict();

export const approveExpenseClaimBodySchema = z.object({
  remarks: z.string().trim().max(1000).optional().nullable(),
  itemDecisions: z.array(
    z.object({
      itemId: uuidSchema,
      approvedAmount: moneySchema,
      rejectionReason: z.string().trim().max(500).optional().nullable(),
    }).strict(),
  ).optional(),
}).strict();

export const reasonOnlyBodySchema = z.object({
  reason: z.string().trim().min(3).max(1000),
}).strict();

export const reimburseExpenseBodySchema = z.object({
  method: z.enum(['THROUGH_PAYROLL', 'SEPARATE_PAYMENT']),
  amount: positiveMoneySchema,
  paymentDate: dateSchema,
  paymentMode: z.enum(['PAYROLL', 'BANK_TRANSFER', 'CHEQUE', 'CASH', 'UPI']).default('BANK_TRANSFER'),
  transactionReference: z.string().trim().max(120).optional().nullable(),
  payrollPeriodId: uuidSchema.optional().nullable(),
  idempotencyKey: z.string().trim().min(4).max(120),
  remarks: z.string().trim().max(1000).optional().nullable(),
}).strict();

export const expenseListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  branchId: uuidSchema.optional(),
  employeeId: uuidSchema.optional(),
  status: z.string().trim().optional(),
  format: z.enum(['csv', 'xlsx']).optional(),
});
