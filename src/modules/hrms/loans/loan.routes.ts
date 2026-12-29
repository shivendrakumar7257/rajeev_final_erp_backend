import { Router } from 'express';
import type { z } from 'zod';
import { env } from '../../../config/env.js';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { getAuditMeta } from '../phase10/phase10.helpers.js';
import { createPhase12MemoryUpload, setPrivateFileHeaders, validatedBody, validatedQuery } from '../phase12/phase12.helpers.js';
import { loanService } from './loan.service.js';
import {
  createLoanPolicyBodySchema,
  createLoanTypeBodySchema,
  loanApplyBodySchema,
  loanApproveBodySchema,
  loanCloseBodySchema,
  loanDisburseBodySchema,
  loanIdParamSchema,
  loanListQuerySchema,
  loanPolicyVersionFieldsSchema,
  loanPolicyVersionParamSchema,
  loanPreviewBodySchema,
  loanRejectBodySchema,
  loanRepayBodySchema,
  loanRepaymentParamSchema,
  loanRestructureBodySchema,
  loanReverseBodySchema,
  loanStatusToggleSchema,
  updateLoanPolicyBodySchema,
  updateLoanTypeBodySchema,
} from './loan.validation.js';

const loanAttachmentUpload = createPhase12MemoryUpload(
  'file',
  env.HRMS_LOAN_ATTACHMENT_MAX_SIZE_BYTES,
);

// Loan Types (/loan-types)
export const loanTypesRouter = Router();
loanTypesRouter.use(authenticate, requireOnboardedUser);

loanTypesRouter.post('/', validate({ body: createLoanTypeBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Loan type created', await loanService.createLoanType(req.auth!, validatedBody<z.infer<typeof createLoanTypeBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

loanTypesRouter.get('/', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Loan types retrieved', await loanService.listLoanTypes(req.auth!, req.query.includeInactive === 'true'));
  } catch (err) {
    next(err);
  }
});

loanTypesRouter.get('/:id', validate({ params: loanIdParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Loan type retrieved', await loanService.getLoanTypeById(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

loanTypesRouter.patch('/:id', validate({ params: loanIdParamSchema, body: updateLoanTypeBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Loan type updated', await loanService.updateLoanType(req.auth!, req.params.id as string, validatedBody<z.infer<typeof updateLoanTypeBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

loanTypesRouter.patch('/:id/status', validate({ params: loanIdParamSchema, body: loanStatusToggleSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Loan type status updated', await loanService.setLoanTypeStatus(req.auth!, req.params.id as string, validatedBody<z.infer<typeof loanStatusToggleSchema>>(res).isActive, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

// Loan Policies (/loan-policies)
export const loanPoliciesRouter = Router();
loanPoliciesRouter.use(authenticate, requireOnboardedUser);

loanPoliciesRouter.post('/', validate({ body: createLoanPolicyBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Loan policy created', await loanService.createLoanPolicy(req.auth!, validatedBody<z.infer<typeof createLoanPolicyBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

loanPoliciesRouter.get('/', async (req, res, next) => {
  try {
    const loanTypeId = typeof req.query.loanTypeId === 'string' ? req.query.loanTypeId : undefined;
    sendSuccess(res, 200, 'Loan policies retrieved', await loanService.listLoanPolicies(req.auth!, loanTypeId));
  } catch (err) {
    next(err);
  }
});

loanPoliciesRouter.get('/:id', validate({ params: loanIdParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Loan policy retrieved', await loanService.getLoanPolicyById(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

loanPoliciesRouter.patch('/:id', validate({ params: loanIdParamSchema, body: updateLoanPolicyBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Loan policy updated', await loanService.updateLoanPolicy(req.auth!, req.params.id as string, validatedBody<z.infer<typeof updateLoanPolicyBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

loanPoliciesRouter.post('/:id/versions', validate({ params: loanIdParamSchema, body: loanPolicyVersionFieldsSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Loan policy version created', await loanService.createLoanPolicyVersion(req.auth!, req.params.id as string, validatedBody<z.infer<typeof loanPolicyVersionFieldsSchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

loanPoliciesRouter.post('/:id/versions/:versionId/publish', validate({ params: loanPolicyVersionParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Loan policy version published', await loanService.publishLoanPolicyVersion(req.auth!, req.params.id as string, req.params.versionId as string, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

// Employee Self-Service (/me/*)
export const loansSelfRouter = Router();
loansSelfRouter.use(authenticate, requireOnboardedUser);

loansSelfRouter.get('/loan-types', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Eligible loan types retrieved', await loanService.getMyLoanTypes(req.auth!));
  } catch (err) {
    next(err);
  }
});

loansSelfRouter.get('/loan-eligibility', async (req, res, next) => {
  try {
    const loanTypeId = typeof req.query.loanTypeId === 'string' ? req.query.loanTypeId : undefined;
    sendSuccess(res, 200, 'Loan eligibility evaluated', await loanService.getMyLoanEligibility(req.auth!, loanTypeId));
  } catch (err) {
    next(err);
  }
});

loansSelfRouter.post('/loans/preview', validate({ body: loanPreviewBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Loan preview calculated', await loanService.previewMyLoan(req.auth!, validatedBody<z.infer<typeof loanPreviewBodySchema>>(res)));
  } catch (err) {
    next(err);
  }
});

loansSelfRouter.post('/loans', validate({ body: loanApplyBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Loan application submitted', await loanService.applyLoanOrAdvance(req.auth!, validatedBody<z.infer<typeof loanApplyBodySchema>>(res), 'EMPLOYEE_LOAN', getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

loansSelfRouter.get('/loans', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'My loans retrieved', await loanService.listMyLoans(req.auth!, 'EMPLOYEE_LOAN'));
  } catch (err) {
    next(err);
  }
});

loansSelfRouter.get('/loans/:id', validate({ params: loanIdParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Loan retrieved', await loanService.getMyLoanById(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

loansSelfRouter.post('/loans/:id/withdraw', validate({ params: loanIdParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Loan application withdrawn', await loanService.withdrawMyLoan(req.auth!, req.params.id as string, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

loansSelfRouter.post('/loans/:id/attachments', validate({ params: loanIdParamSchema }), loanAttachmentUpload, async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Loan attachment uploaded', await loanService.uploadAttachment(req.auth!, req.params.id as string, req.file, true));
  } catch (err) {
    next(err);
  }
});

loansSelfRouter.get('/loans/:id/schedule', validate({ params: loanIdParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Loan repayment schedule retrieved', await loanService.getMyLoanSchedule(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

loansSelfRouter.get('/loans/:id/repayments', validate({ params: loanIdParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Loan repayments retrieved', await loanService.getMyLoanRepayments(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

loansSelfRouter.get('/loans/:id/statement', validate({ params: loanIdParamSchema }), async (req, res, next) => {
  try {
    const pdf = await loanService.generateStatementPdf(req.auth!, req.params.id as string, true);
    setPrivateFileHeaders(res, 'application/pdf', pdf.filename, pdf.buffer);
  } catch (err) {
    next(err);
  }
});

loansSelfRouter.post('/salary-advances', validate({ body: loanApplyBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Salary advance application submitted', await loanService.applyLoanOrAdvance(req.auth!, validatedBody<z.infer<typeof loanApplyBodySchema>>(res), 'SALARY_ADVANCE', getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

loansSelfRouter.get('/salary-advances', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'My salary advances retrieved', await loanService.listMyLoans(req.auth!, 'SALARY_ADVANCE'));
  } catch (err) {
    next(err);
  }
});

// HR Loan Management (/loans) — static routes BEFORE /:id!
export const loansHrRouter = Router();
loansHrRouter.use(authenticate, requireOnboardedUser);

loansHrRouter.get('/dashboard', async (req, res, next) => {
  try {
    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId : undefined;
    sendSuccess(res, 200, 'Loan dashboard retrieved', await loanService.getDashboard(req.auth!, branchId));
  } catch (err) {
    next(err);
  }
});

loansHrRouter.get('/export', validate({ query: loanListQuerySchema }), async (req, res, next) => {
  try {
    const q = validatedQuery<z.infer<typeof loanListQuerySchema>>(res);
    const out = await loanService.exportLoans(req.auth!, q.format ?? 'xlsx', q.branchId);
    setPrivateFileHeaders(res, out.mimeType, out.filename, out.buffer);
  } catch (err) {
    next(err);
  }
});

loansHrRouter.get('/', validate({ query: loanListQuerySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Loans retrieved', await loanService.listLoans(req.auth!, validatedQuery<z.infer<typeof loanListQuerySchema>>(res)));
  } catch (err) {
    next(err);
  }
});

loansHrRouter.get('/:id', validate({ params: loanIdParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Loan retrieved', await loanService.getLoanById(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

loansHrRouter.post('/:id/approve', validate({ params: loanIdParamSchema, body: loanApproveBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Loan approved', await loanService.approveLoan(req.auth!, req.params.id as string, validatedBody<z.infer<typeof loanApproveBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

loansHrRouter.post('/:id/reject', validate({ params: loanIdParamSchema, body: loanRejectBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Loan rejected', await loanService.rejectLoan(req.auth!, req.params.id as string, validatedBody<z.infer<typeof loanRejectBodySchema>>(res).reason, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

loansHrRouter.post('/:id/disburse', validate({ params: loanIdParamSchema, body: loanDisburseBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Loan disbursement recorded', await loanService.disburseLoan(req.auth!, req.params.id as string, validatedBody<z.infer<typeof loanDisburseBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

loansHrRouter.post('/:id/repay', validate({ params: loanIdParamSchema, body: loanRepayBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Loan repayment recorded', await loanService.recordRepayment(req.auth!, req.params.id as string, validatedBody<z.infer<typeof loanRepayBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

loansHrRouter.post('/:id/repayments/:paymentId/reverse', validate({ params: loanRepaymentParamSchema, body: loanReverseBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Loan repayment reversed', await loanService.reverseRepayment(req.auth!, req.params.id as string, req.params.paymentId as string, validatedBody<z.infer<typeof loanReverseBodySchema>>(res).reason, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

loansHrRouter.post('/:id/restructure', validate({ params: loanIdParamSchema, body: loanRestructureBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Loan restructured', await loanService.restructureLoan(req.auth!, req.params.id as string, validatedBody<z.infer<typeof loanRestructureBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

loansHrRouter.post('/:id/close', validate({ params: loanIdParamSchema, body: loanCloseBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Loan closed', await loanService.closeLoan(req.auth!, req.params.id as string, validatedBody<z.infer<typeof loanCloseBodySchema>>(res).closureReason, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

loansHrRouter.get('/:id/ledger', validate({ params: loanIdParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Loan ledger retrieved', await loanService.getLoanLedger(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

loansHrRouter.get('/:id/statement', validate({ params: loanIdParamSchema }), async (req, res, next) => {
  try {
    const pdf = await loanService.generateStatementPdf(req.auth!, req.params.id as string, false);
    setPrivateFileHeaders(res, 'application/pdf', pdf.filename, pdf.buffer);
  } catch (err) {
    next(err);
  }
});
