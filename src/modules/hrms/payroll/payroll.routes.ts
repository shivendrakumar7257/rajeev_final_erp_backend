import { Router, type Response } from 'express';
import type { z } from 'zod';
import { env } from '../../../config/env.js';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { sanitizeDownloadFilename } from '../hrms.constants.js';
import { createPhase10AttachmentUpload, getAuditMeta } from '../phase10/phase10.helpers.js';
import { bankAccountsService } from './bank-accounts.service.js';
import { employeeSalaryService } from './employee-salary.service.js';
import { payrollAdjustmentsHoldsService } from './payroll-adjustments-holds.service.js';
import { payrollPaymentsService } from './payroll-payments.service.js';
import { payrollPolicyService } from './payroll-policy.service.js';
import { payrollReportsService } from './payroll-reports.service.js';
import { payrollRunsService } from './payroll-runs.service.js';
import {
  assignEmployeeSalaryBodySchema,
  bankExportBodySchema,
  bulkPayslipGenerateBodySchema,
  bulkSalaryAssignBodySchema,
  componentStatusBodySchema,
  createPayrollAdjustmentBodySchema,
  createPayrollCorrectionBodySchema,
  createPayrollPeriodBodySchema,
  createPayrollPolicyBodySchema,
  createPayrollRunBodySchema,
  createSalaryComponentBodySchema,
  createSalaryRevisionBodySchema,
  createSalaryStructureBodySchema,
  createStructureVersionBodySchema,
  deactivateBankAccountBodySchema,
  duplicateStructureBodySchema,
  employeeIdParamSchema,
  holdSalaryBodySchema,
  idParamSchema,
  listBankAccountsQuerySchema,
  listSalaryComponentsQuerySchema,
  listSalaryStructuresQuerySchema,
  paymentImportBodySchema,
  payrollActionCommentSchema,
  payrollPolicyVersionFieldsSchema,
  payrollRunEmployeeParamSchema,
  previewStructureBodySchema,
  recordPaymentBodySchema,
  reissuePayslipBodySchema,
  rejectWithReasonBodySchema,
  releaseSalaryBodySchema,
  reportFilterQuerySchema,
  reversePaymentBodySchema,
  revokePayslipBodySchema,
  structureStatusBodySchema,
  structureVersionParamSchema,
  submitBankAccountBodySchema,
  updatePayrollPolicyBodySchema,
  updateSalaryComponentBodySchema,
  updateSalaryStructureBodySchema,
  verifyBankAccountBodySchema,
} from './payroll.validation.js';
import { payslipsService } from './payslips.service.js';
import { salaryComponentsService } from './salary-components.service.js';
import { salaryStructuresService } from './salary-structures.service.js';

const bankProofUpload = createPhase10AttachmentUpload('bankProof', env.PAYROLL_BANK_PROOF_MAX_SIZE_BYTES, false);

function getValidatedBody<T>(res: Response): T {
  return res.locals.validated?.body as T;
}

function getValidatedQuery<T>(res: Response): T {
  return res.locals.validated?.query as T;
}

function setPrivateNoStore(res: Response, mimeType: string, filename: string, buffer: Buffer) {
  const safe = sanitizeDownloadFilename(filename);
  res.setHeader('Content-Type', mimeType);
  res.setHeader('Content-Disposition', `attachment; filename="${safe}"`);
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Length', String(buffer.length));
  res.status(200).send(buffer);
}

// ============================================================================
// Employee Self-Service Routers (mounted under /api/v1/hrms/me)
// ============================================================================
export const payrollSelfRouter = Router();
payrollSelfRouter.use(authenticate, requireOnboardedUser);

payrollSelfRouter.get('/salary', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Salary details retrieved', await employeeSalaryService.getMySalary(req.auth!));
  } catch (err) {
    next(err);
  }
});

payrollSelfRouter.get('/salary/history', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Salary history retrieved', await employeeSalaryService.getMySalaryHistory(req.auth!));
  } catch (err) {
    next(err);
  }
});

payrollSelfRouter.post('/bank-accounts', bankProofUpload, validate({ body: submitBankAccountBodySchema }), async (req, res, next) => {
  try {
    const data = await bankAccountsService.submitOwn(req.auth!, getValidatedBody<z.infer<typeof submitBankAccountBodySchema>>(res), req.file, getAuditMeta(req, res));
    sendSuccess(res, 201, 'Bank account submitted for HR verification', data);
  } catch (err) {
    next(err);
  }
});

payrollSelfRouter.get('/bank-accounts', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Bank accounts retrieved', await bankAccountsService.listOwn(req.auth!));
  } catch (err) {
    next(err);
  }
});

payrollSelfRouter.get('/bank-accounts/:id', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Bank account retrieved', await bankAccountsService.getOwnById(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

payrollSelfRouter.post(
  '/bank-accounts/:id/change-request',
  validate({ params: idParamSchema }),
  bankProofUpload,
  validate({ body: submitBankAccountBodySchema }),
  async (req, res, next) => {
    try {
      const data = await bankAccountsService.requestOwnChange(
        req.auth!,
        req.params.id as string,
        getValidatedBody<z.infer<typeof submitBankAccountBodySchema>>(res),
        req.file,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Bank account change request submitted for verification', data);
    } catch (err) {
      next(err);
    }
  },
);

payrollSelfRouter.post('/bank-accounts/:id/request-primary', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    const data = await bankAccountsService.requestOwnPrimary(req.auth!, req.params.id as string, getAuditMeta(req, res));
    sendSuccess(res, 200, 'Primary bank account request recorded', data);
  } catch (err) {
    next(err);
  }
});

payrollSelfRouter.get('/bank-accounts/:id/proof', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    const proof = await bankAccountsService.downloadOwnProof(req.auth!, req.params.id as string, getAuditMeta(req, res));
    setPrivateNoStore(res, proof.mimeType, proof.originalName, proof.buffer);
  } catch (err) {
    next(err);
  }
});

payrollSelfRouter.get('/payslips', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Published payslips retrieved', await payslipsService.listMyPayslips(req.auth!));
  } catch (err) {
    next(err);
  }
});

payrollSelfRouter.get('/payslips/:id', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Payslip retrieved', await payslipsService.getMyPayslipById(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

payrollSelfRouter.get('/payslips/:id/download', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    const pdf = await payslipsService.downloadMyPayslip(req.auth!, req.params.id as string, getAuditMeta(req, res));
    setPrivateNoStore(res, 'application/pdf', pdf.filename, pdf.buffer);
  } catch (err) {
    next(err);
  }
});

payrollSelfRouter.get('/salary-payments', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Salary payments retrieved', await payrollPaymentsService.getMySalaryPayments(req.auth!));
  } catch (err) {
    next(err);
  }
});

payrollSelfRouter.get('/salary-payments/:id', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Salary payment retrieved', await payrollPaymentsService.getMySalaryPaymentById(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// Salary Components (/salary-components)
// ============================================================================
export const salaryComponentsRouter = Router();
salaryComponentsRouter.use(authenticate, requireOnboardedUser);

salaryComponentsRouter.post('/', validate({ body: createSalaryComponentBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Salary component created', await salaryComponentsService.create(req.auth!, getValidatedBody<z.infer<typeof createSalaryComponentBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

salaryComponentsRouter.get('/', validate({ query: listSalaryComponentsQuerySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Salary components retrieved', await salaryComponentsService.list(req.auth!, getValidatedQuery<z.infer<typeof listSalaryComponentsQuerySchema>>(res)));
  } catch (err) {
    next(err);
  }
});

salaryComponentsRouter.get('/:id', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Salary component retrieved', await salaryComponentsService.getById(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

salaryComponentsRouter.patch('/:id', validate({ params: idParamSchema, body: updateSalaryComponentBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Salary component updated', await salaryComponentsService.update(req.auth!, req.params.id as string, getValidatedBody<z.infer<typeof updateSalaryComponentBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

salaryComponentsRouter.patch('/:id/status', validate({ params: idParamSchema, body: componentStatusBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Salary component status updated', await salaryComponentsService.setStatus(req.auth!, req.params.id as string, getValidatedBody<z.infer<typeof componentStatusBodySchema>>(res).isActive, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

salaryComponentsRouter.delete('/:id', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Salary component soft deleted', await salaryComponentsService.softDelete(req.auth!, req.params.id as string, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

salaryComponentsRouter.patch('/:id/restore', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Salary component restored', await salaryComponentsService.restore(req.auth!, req.params.id as string, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// Salary Structures (/salary-structures)
// ============================================================================
export const salaryStructuresRouter = Router();
salaryStructuresRouter.use(authenticate, requireOnboardedUser);

salaryStructuresRouter.post('/', validate({ body: createSalaryStructureBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Salary structure created', await salaryStructuresService.create(req.auth!, getValidatedBody<z.infer<typeof createSalaryStructureBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

salaryStructuresRouter.get('/', validate({ query: listSalaryStructuresQuerySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Salary structures retrieved', await salaryStructuresService.list(req.auth!, getValidatedQuery<z.infer<typeof listSalaryStructuresQuerySchema>>(res)));
  } catch (err) {
    next(err);
  }
});

salaryStructuresRouter.get('/:id', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Salary structure retrieved', await salaryStructuresService.getById(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

salaryStructuresRouter.patch('/:id', validate({ params: idParamSchema, body: updateSalaryStructureBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Salary structure updated', await salaryStructuresService.update(req.auth!, req.params.id as string, getValidatedBody<z.infer<typeof updateSalaryStructureBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

salaryStructuresRouter.post('/:id/duplicate', validate({ params: idParamSchema, body: duplicateStructureBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Salary structure duplicated', await salaryStructuresService.duplicate(req.auth!, req.params.id as string, getValidatedBody<z.infer<typeof duplicateStructureBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

salaryStructuresRouter.post('/:id/preview', validate({ params: idParamSchema, body: previewStructureBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Salary structure preview calculated', await salaryStructuresService.preview(req.auth!, req.params.id as string, getValidatedBody<z.infer<typeof previewStructureBodySchema>>(res)));
  } catch (err) {
    next(err);
  }
});

salaryStructuresRouter.post('/:id/versions', validate({ params: idParamSchema, body: createStructureVersionBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Salary structure version created', await salaryStructuresService.createVersion(req.auth!, req.params.id as string, getValidatedBody<z.infer<typeof createStructureVersionBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

salaryStructuresRouter.get('/:id/versions', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Salary structure versions retrieved', await salaryStructuresService.listVersions(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

salaryStructuresRouter.post('/:id/versions/:versionId/publish', validate({ params: structureVersionParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(
      res,
      200,
      'Salary structure version published',
      await salaryStructuresService.publishVersion(req.auth!, req.params.id as string, req.params.versionId as string, getAuditMeta(req, res)),
    );
  } catch (err) {
    next(err);
  }
});

salaryStructuresRouter.patch('/:id/status', validate({ params: idParamSchema, body: structureStatusBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Salary structure status updated', await salaryStructuresService.setStatus(req.auth!, req.params.id as string, getValidatedBody<z.infer<typeof structureStatusBodySchema>>(res).status, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// Employee Salary Bulk & Revisions
// ============================================================================
export const salariesRouter = Router();
salariesRouter.use(authenticate, requireOnboardedUser);

salariesRouter.post('/bulk-preview', validate({ body: bulkSalaryAssignBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Bulk salary preview completed', await employeeSalaryService.bulkPreview(req.auth!, getValidatedBody<z.infer<typeof bulkSalaryAssignBodySchema>>(res).items));
  } catch (err) {
    next(err);
  }
});

salariesRouter.post('/bulk-assign', validate({ body: bulkSalaryAssignBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Bulk salary assignment completed', await employeeSalaryService.bulkAssign(req.auth!, getValidatedBody<z.infer<typeof bulkSalaryAssignBodySchema>>(res).items, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

export const salaryRevisionsRouter = Router();
salaryRevisionsRouter.use(authenticate, requireOnboardedUser);

salaryRevisionsRouter.post('/:id/approve', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Salary revision approved and applied', await employeeSalaryService.approveRevision(req.auth!, req.params.id as string, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

salaryRevisionsRouter.post('/:id/reject', validate({ params: idParamSchema, body: rejectWithReasonBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Salary revision rejected', await employeeSalaryService.rejectRevision(req.auth!, req.params.id as string, getValidatedBody<z.infer<typeof rejectWithReasonBodySchema>>(res).reason, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

// Nested /employees/:employeeId/{salary,bank-accounts}
export const employeePayrollNestedRouter = Router();
employeePayrollNestedRouter.use(authenticate, requireOnboardedUser);

employeePayrollNestedRouter.post('/:employeeId/salary', validate({ params: employeeIdParamSchema, body: assignEmployeeSalaryBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Employee salary assigned', await employeeSalaryService.assignSalary(req.auth!, req.params.employeeId as string, getValidatedBody<z.infer<typeof assignEmployeeSalaryBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

employeePayrollNestedRouter.get('/:employeeId/salary', validate({ params: employeeIdParamSchema }), async (req, res, next) => {
  try {
    const asOfDate = typeof req.query.asOfDate === 'string' ? req.query.asOfDate : undefined;
    sendSuccess(res, 200, 'Employee salary retrieved', await employeeSalaryService.getCurrentSalary(req.auth!, req.params.employeeId as string, asOfDate));
  } catch (err) {
    next(err);
  }
});

employeePayrollNestedRouter.get('/:employeeId/salary/history', validate({ params: employeeIdParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Employee salary history retrieved', await employeeSalaryService.getSalaryHistory(req.auth!, req.params.employeeId as string));
  } catch (err) {
    next(err);
  }
});

employeePayrollNestedRouter.post('/:employeeId/salary/preview', validate({ params: employeeIdParamSchema, body: assignEmployeeSalaryBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Employee salary preview calculated', await employeeSalaryService.previewEmployeeSalary(req.auth!, req.params.employeeId as string, getValidatedBody<z.infer<typeof assignEmployeeSalaryBodySchema>>(res)));
  } catch (err) {
    next(err);
  }
});

employeePayrollNestedRouter.post('/:employeeId/salary/revisions', validate({ params: employeeIdParamSchema, body: createSalaryRevisionBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Salary revision request created', await employeeSalaryService.createRevisionRequest(req.auth!, req.params.employeeId as string, getValidatedBody<z.infer<typeof createSalaryRevisionBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

employeePayrollNestedRouter.post(
  '/:employeeId/bank-accounts',
  validate({ params: employeeIdParamSchema }),
  bankProofUpload,
  validate({ body: submitBankAccountBodySchema }),
  async (req, res, next) => {
    try {
      sendSuccess(
        res,
        201,
        'Employee bank account submitted',
        await bankAccountsService.submitForEmployee(req.auth!, req.params.employeeId as string, getValidatedBody<z.infer<typeof submitBankAccountBodySchema>>(res), req.file, getAuditMeta(req, res)),
      );
    } catch (err) {
      next(err);
    }
  },
);

employeePayrollNestedRouter.get('/:employeeId/bank-accounts', validate({ params: employeeIdParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Employee bank accounts retrieved', await bankAccountsService.listForEmployee(req.auth!, req.params.employeeId as string));
  } catch (err) {
    next(err);
  }
});

employeePayrollNestedRouter.get('/:employeeId/bank-account-history', validate({ params: employeeIdParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Employee bank account history retrieved', await bankAccountsService.getHistory(req.auth!, req.params.employeeId as string));
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// HR Bank Accounts (/bank-accounts) — static routes BEFORE /:id!
// ============================================================================
export const bankAccountsRouter = Router();
bankAccountsRouter.use(authenticate, requireOnboardedUser);

bankAccountsRouter.get('/pending-verification', validate({ query: listBankAccountsQuerySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Pending bank verifications retrieved', await bankAccountsService.getPendingVerification(req.auth!, getValidatedQuery<z.infer<typeof listBankAccountsQuerySchema>>(res)));
  } catch (err) {
    next(err);
  }
});

bankAccountsRouter.get('/', validate({ query: listBankAccountsQuerySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Bank accounts retrieved', await bankAccountsService.listAll(req.auth!, getValidatedQuery<z.infer<typeof listBankAccountsQuerySchema>>(res)));
  } catch (err) {
    next(err);
  }
});

bankAccountsRouter.get('/:id', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Bank account retrieved', await bankAccountsService.getById(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

bankAccountsRouter.get('/:id/proof', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    const proof = await bankAccountsService.downloadProof(req.auth!, req.params.id as string, getAuditMeta(req, res));
    setPrivateNoStore(res, proof.mimeType, proof.originalName, proof.buffer);
  } catch (err) {
    next(err);
  }
});

bankAccountsRouter.post('/:id/verify', validate({ params: idParamSchema, body: verifyBankAccountBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Bank account verified', await bankAccountsService.verify(req.auth!, req.params.id as string, getValidatedBody<z.infer<typeof verifyBankAccountBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

bankAccountsRouter.post('/:id/reject', validate({ params: idParamSchema, body: rejectWithReasonBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Bank account rejected', await bankAccountsService.reject(req.auth!, req.params.id as string, getValidatedBody<z.infer<typeof rejectWithReasonBodySchema>>(res).reason, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

bankAccountsRouter.post('/:id/set-primary', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Primary bank account updated', await bankAccountsService.setPrimary(req.auth!, req.params.id as string, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

bankAccountsRouter.post('/:id/deactivate', validate({ params: idParamSchema, body: deactivateBankAccountBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Bank account deactivated', await bankAccountsService.deactivate(req.auth!, req.params.id as string, getValidatedBody<z.infer<typeof deactivateBankAccountBodySchema>>(res).reason, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// Payroll Policies & Periods
// ============================================================================
export const payrollPoliciesRouter = Router();
payrollPoliciesRouter.use(authenticate, requireOnboardedUser);

payrollPoliciesRouter.post('/', validate({ body: createPayrollPolicyBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Payroll policy created', await payrollPolicyService.createPolicy(req.auth!, getValidatedBody<z.infer<typeof createPayrollPolicyBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

payrollPoliciesRouter.get('/', async (req, res, next) => {
  try {
    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId : undefined;
    sendSuccess(res, 200, 'Payroll policies retrieved', await payrollPolicyService.listPolicies(req.auth!, branchId));
  } catch (err) {
    next(err);
  }
});

payrollPoliciesRouter.get('/:id', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Payroll policy retrieved', await payrollPolicyService.getPolicyById(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

payrollPoliciesRouter.patch('/:id', validate({ params: idParamSchema, body: updatePayrollPolicyBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Payroll policy updated', await payrollPolicyService.updatePolicy(req.auth!, req.params.id as string, getValidatedBody<z.infer<typeof updatePayrollPolicyBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

payrollPoliciesRouter.post('/:id/versions', validate({ params: idParamSchema, body: payrollPolicyVersionFieldsSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Payroll policy version created', await payrollPolicyService.createPolicyVersion(req.auth!, req.params.id as string, getValidatedBody<z.infer<typeof payrollPolicyVersionFieldsSchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

payrollPoliciesRouter.post('/:id/versions/:versionId/publish', validate({ params: structureVersionParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Payroll policy version published', await payrollPolicyService.publishPolicyVersion(req.auth!, req.params.id as string, req.params.versionId as string, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

export const payrollPeriodsRouter = Router();
payrollPeriodsRouter.use(authenticate, requireOnboardedUser);

payrollPeriodsRouter.post('/', validate({ body: createPayrollPeriodBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Payroll period created', await payrollPolicyService.createPeriod(req.auth!, getValidatedBody<z.infer<typeof createPayrollPeriodBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

payrollPeriodsRouter.get('/', async (req, res, next) => {
  try {
    const year = req.query.year ? Number(req.query.year) : undefined;
    sendSuccess(res, 200, 'Payroll periods retrieved', await payrollPolicyService.listPeriods(req.auth!, year));
  } catch (err) {
    next(err);
  }
});

payrollPeriodsRouter.get('/:id', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Payroll period retrieved', await payrollPolicyService.getPeriodById(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

payrollPeriodsRouter.post('/:id/validate', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    const period = await payrollPolicyService.getPeriodById(req.auth!, req.params.id as string);
    sendSuccess(res, 200, 'Payroll period validated', {
      periodId: period.id,
      periodCode: period.periodCode,
      status: period.status,
      valid: true,
    });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// Payroll Runs (/payroll-runs)
// ============================================================================
export const payrollRunsRouter = Router();
payrollRunsRouter.use(authenticate, requireOnboardedUser);

payrollRunsRouter.post('/', validate({ body: createPayrollRunBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Payroll run created', await payrollRunsService.createRun(req.auth!, getValidatedBody<z.infer<typeof createPayrollRunBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

payrollRunsRouter.get('/', async (req, res, next) => {
  try {
    const data = await payrollRunsService.listRuns(req.auth!, {
      page: Number(req.query.page ?? 1),
      limit: Number(req.query.limit ?? 20),
      payrollPeriodId: typeof req.query.payrollPeriodId === 'string' ? req.query.payrollPeriodId : undefined,
      branchId: typeof req.query.branchId === 'string' ? req.query.branchId : undefined,
      status: typeof req.query.status === 'string' ? (req.query.status as never) : undefined,
    });
    sendSuccess(res, 200, 'Payroll runs retrieved', data);
  } catch (err) {
    next(err);
  }
});

payrollRunsRouter.get('/:id', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Payroll run retrieved', await payrollRunsService.getRunById(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

payrollRunsRouter.post('/:id/preview', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Payroll preview calculated', await payrollRunsService.calculateRun(req.auth!, req.params.id as string, { previewOnly: true }, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

payrollRunsRouter.post('/:id/validate', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Payroll blockers evaluated', await payrollRunsService.getBlockers(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

payrollRunsRouter.post('/:id/calculate', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Payroll run calculated', await payrollRunsService.calculateRun(req.auth!, req.params.id as string, { isRecalculation: false }, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

payrollRunsRouter.post('/:id/recalculate', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Payroll run recalculated', await payrollRunsService.calculateRun(req.auth!, req.params.id as string, { isRecalculation: true }, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

payrollRunsRouter.get('/:id/blockers', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Payroll blockers retrieved', await payrollRunsService.getBlockers(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

payrollRunsRouter.get('/:id/employees', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Payroll run employees retrieved', await payrollRunsService.listRunEmployees(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

payrollRunsRouter.get('/:id/employees/:employeeId', validate({ params: payrollRunEmployeeParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Payroll employee breakdown retrieved', await payrollRunsService.getRunEmployeeDetail(req.auth!, req.params.id as string, req.params.employeeId as string));
  } catch (err) {
    next(err);
  }
});

payrollRunsRouter.get('/:id/calculation-history', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Calculation history retrieved', await payrollRunsService.getCalculationHistory(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

payrollRunsRouter.post('/:id/submit', validate({ params: idParamSchema, body: payrollActionCommentSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Payroll run submitted for approval', await payrollRunsService.submitRun(req.auth!, req.params.id as string, getValidatedBody<z.infer<typeof payrollActionCommentSchema>>(res).comments, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

payrollRunsRouter.post('/:id/approve', validate({ params: idParamSchema, body: payrollActionCommentSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Payroll run approved', await payrollRunsService.approveRun(req.auth!, req.params.id as string, getValidatedBody<z.infer<typeof payrollActionCommentSchema>>(res).comments, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

payrollRunsRouter.post('/:id/reject', validate({ params: idParamSchema, body: rejectWithReasonBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Payroll run rejected', await payrollRunsService.rejectRun(req.auth!, req.params.id as string, getValidatedBody<z.infer<typeof rejectWithReasonBodySchema>>(res).reason, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

payrollRunsRouter.post('/:id/request-changes', validate({ params: idParamSchema, body: rejectWithReasonBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Changes requested on payroll run', await payrollRunsService.requestChanges(req.auth!, req.params.id as string, getValidatedBody<z.infer<typeof rejectWithReasonBodySchema>>(res).reason, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

payrollRunsRouter.post('/:id/lock', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Payroll run locked', await payrollRunsService.lockRun(req.auth!, req.params.id as string, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

payrollRunsRouter.post('/:id/cancel', validate({ params: idParamSchema, body: payrollActionCommentSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Payroll run cancelled', await payrollRunsService.cancelRun(req.auth!, req.params.id as string, getValidatedBody<z.infer<typeof payrollActionCommentSchema>>(res).reason, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

payrollRunsRouter.post('/:id/corrections', validate({ params: idParamSchema, body: createPayrollCorrectionBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Payroll correction run created', await payrollRunsService.createCorrectionRun(req.auth!, req.params.id as string, getValidatedBody<z.infer<typeof createPayrollCorrectionBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

payrollRunsRouter.get('/:id/revisions', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Payroll revisions retrieved', await payrollRunsService.getRevisions(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

payrollRunsRouter.get('/:id/payment-summary', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Payment summary retrieved', await payrollPaymentsService.getRunPaymentSummary(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

payrollRunsRouter.post('/:id/bank-export/preview', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Bank transfer export preview ready', await payrollPaymentsService.previewBankExport(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

payrollRunsRouter.post('/:id/bank-export', validate({ params: idParamSchema, body: bankExportBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Bank transfer export batch generated', await payrollPaymentsService.generateBankExport(req.auth!, req.params.id as string, getValidatedBody<z.infer<typeof bankExportBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

payrollRunsRouter.post('/:id/payslips/generate', validate({ params: idParamSchema, body: bulkPayslipGenerateBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Payslips generated', await payslipsService.bulkGenerateForRun(req.auth!, req.params.id as string, getValidatedBody<z.infer<typeof bulkPayslipGenerateBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

payrollRunsRouter.get('/:id/payslips', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Run payslips retrieved', await payslipsService.listForRun(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

payrollRunsRouter.post('/:id/payslips/publish', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Run payslips published', await payslipsService.publishAllForRun(req.auth!, req.params.id as string, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

payrollRunsRouter.post('/:id/payslips/bulk-download', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    const zip = await payslipsService.bulkDownloadZip(req.auth!, req.params.id as string, getAuditMeta(req, res));
    setPrivateNoStore(res, 'application/zip', zip.filename, zip.buffer);
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// Adjustments (/payroll-adjustments)
// ============================================================================
export const payrollAdjustmentsRouter = Router();
payrollAdjustmentsRouter.use(authenticate, requireOnboardedUser);

payrollAdjustmentsRouter.post('/', validate({ body: createPayrollAdjustmentBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Payroll adjustment created', await payrollAdjustmentsHoldsService.createAdjustment(req.auth!, getValidatedBody<z.infer<typeof createPayrollAdjustmentBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

payrollAdjustmentsRouter.get('/', async (req, res, next) => {
  try {
    const data = await payrollAdjustmentsHoldsService.listAdjustments(req.auth!, {
      payrollPeriodId: typeof req.query.payrollPeriodId === 'string' ? req.query.payrollPeriodId : undefined,
      employeeProfileId: typeof req.query.employeeProfileId === 'string' ? req.query.employeeProfileId : undefined,
      status: typeof req.query.status === 'string' ? (req.query.status as never) : undefined,
    });
    sendSuccess(res, 200, 'Payroll adjustments retrieved', data);
  } catch (err) {
    next(err);
  }
});

payrollAdjustmentsRouter.get('/:id', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Payroll adjustment retrieved', await payrollAdjustmentsHoldsService.getAdjustmentById(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

payrollAdjustmentsRouter.post('/:id/approve', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Payroll adjustment approved', await payrollAdjustmentsHoldsService.approveAdjustment(req.auth!, req.params.id as string, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

payrollAdjustmentsRouter.post('/:id/reject', validate({ params: idParamSchema, body: rejectWithReasonBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Payroll adjustment rejected', await payrollAdjustmentsHoldsService.rejectAdjustment(req.auth!, req.params.id as string, getValidatedBody<z.infer<typeof rejectWithReasonBodySchema>>(res).reason, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// Payroll Employees — Hold/Release & Individual Payslip (/payroll-employees)
// ============================================================================
export const payrollEmployeesRouter = Router();
payrollEmployeesRouter.use(authenticate, requireOnboardedUser);

payrollEmployeesRouter.post('/:id/hold', validate({ params: idParamSchema, body: holdSalaryBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Employee salary placed on hold', await payrollAdjustmentsHoldsService.holdSalary(req.auth!, req.params.id as string, getValidatedBody<z.infer<typeof holdSalaryBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

payrollEmployeesRouter.post('/:id/release', validate({ params: idParamSchema, body: releaseSalaryBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Employee salary hold released', await payrollAdjustmentsHoldsService.releaseSalary(req.auth!, req.params.id as string, getValidatedBody<z.infer<typeof releaseSalaryBodySchema>>(res).remarks, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

payrollEmployeesRouter.get('/:id/hold-history', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Salary hold history retrieved', await payrollAdjustmentsHoldsService.getHoldHistory(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

payrollEmployeesRouter.post('/:id/payslip/preview', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    const out = await payslipsService.previewForEmployee(req.auth!, req.params.id as string);
    setPrivateNoStore(res, 'application/pdf', out.filename, out.pdf);
  } catch (err) {
    next(err);
  }
});

payrollEmployeesRouter.post('/:id/payslip/generate', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Payslip generated', await payslipsService.generateForEmployee(req.auth!, req.params.id as string, {}, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// Payments (/payroll-payments) — static import routes BEFORE /:id!
// ============================================================================
export const payrollPaymentsRouter = Router();
payrollPaymentsRouter.use(authenticate, requireOnboardedUser);

payrollPaymentsRouter.post('/import/preview', validate({ body: paymentImportBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Payment import preview completed', await payrollPaymentsService.previewPaymentImport(req.auth!, getValidatedBody<z.infer<typeof paymentImportBodySchema>>(res)));
  } catch (err) {
    next(err);
  }
});

payrollPaymentsRouter.post('/import/confirm', validate({ body: paymentImportBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Payment import confirmed', await payrollPaymentsService.confirmPaymentImport(req.auth!, getValidatedBody<z.infer<typeof paymentImportBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

payrollPaymentsRouter.post('/', validate({ body: recordPaymentBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Salary payment recorded', await payrollPaymentsService.recordPayment(req.auth!, getValidatedBody<z.infer<typeof recordPaymentBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

payrollPaymentsRouter.get('/', async (req, res, next) => {
  try {
    const payrollRunId = typeof req.query.payrollRunId === 'string' ? req.query.payrollRunId : undefined;
    const employeeProfileId = typeof req.query.employeeProfileId === 'string' ? req.query.employeeProfileId : undefined;
    sendSuccess(res, 200, 'Salary payments retrieved', await payrollPaymentsService.listPayments(req.auth!, payrollRunId, employeeProfileId));
  } catch (err) {
    next(err);
  }
});

payrollPaymentsRouter.get('/:id', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Salary payment retrieved', await payrollPaymentsService.getPaymentById(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

payrollPaymentsRouter.post('/:id/reverse', validate({ params: idParamSchema, body: reversePaymentBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Salary payment reversed', await payrollPaymentsService.reversePayment(req.auth!, req.params.id as string, getValidatedBody<z.infer<typeof reversePaymentBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// Bank Exports (/payroll-bank-exports) — static /history BEFORE /:id!
// ============================================================================
export const payrollBankExportsRouter = Router();
payrollBankExportsRouter.use(authenticate, requireOnboardedUser);

payrollBankExportsRouter.get('/history', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Bank export history retrieved', await payrollPaymentsService.getBankExportHistory(req.auth!));
  } catch (err) {
    next(err);
  }
});

payrollBankExportsRouter.get('/:id/download', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    const exp = await payrollPaymentsService.downloadBankExport(req.auth!, req.params.id as string, getAuditMeta(req, res));
    setPrivateNoStore(res, exp.mimeType, exp.filename, exp.buffer);
  } catch (err) {
    next(err);
  }
});

payrollBankExportsRouter.post('/:id/cancel', validate({ params: idParamSchema, body: rejectWithReasonBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Bank export cancelled', await payrollPaymentsService.cancelBankExport(req.auth!, req.params.id as string, getValidatedBody<z.infer<typeof rejectWithReasonBodySchema>>(res).reason, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// Payslips (/payslips)
// ============================================================================
export const payslipsRouter = Router();
payslipsRouter.use(authenticate, requireOnboardedUser);

payslipsRouter.get('/', async (req, res, next) => {
  try {
    const data = await payslipsService.listAll(req.auth!, {
      page: Number(req.query.page ?? 1),
      limit: Number(req.query.limit ?? 20),
      employeeId: typeof req.query.employeeId === 'string' ? req.query.employeeId : undefined,
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
    });
    sendSuccess(res, 200, 'Payslips retrieved', data);
  } catch (err) {
    next(err);
  }
});

payslipsRouter.get('/:id', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Payslip retrieved', await payslipsService.getById(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

payslipsRouter.get('/:id/download', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    const pdf = await payslipsService.downloadById(req.auth!, req.params.id as string, getAuditMeta(req, res));
    setPrivateNoStore(res, 'application/pdf', pdf.filename, pdf.buffer);
  } catch (err) {
    next(err);
  }
});

payslipsRouter.post('/:id/publish', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Payslip published', await payslipsService.publishPayslip(req.auth!, req.params.id as string, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

payslipsRouter.post('/:id/reissue', validate({ params: idParamSchema, body: reissuePayslipBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Payslip reissued', await payslipsService.reissuePayslip(req.auth!, req.params.id as string, getValidatedBody<z.infer<typeof reissuePayslipBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

payslipsRouter.post('/:id/revoke', validate({ params: idParamSchema, body: revokePayslipBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Payslip revoked', await payslipsService.revokePayslip(req.auth!, req.params.id as string, getValidatedBody<z.infer<typeof revokePayslipBodySchema>>(res).reason, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

payslipsRouter.post('/:id/resend-notification', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    const resNotif = await payslipsService.sendPublicationNotification(req.params.id as string, req.auth!.organizationId, true);
    sendSuccess(res, 200, 'Payslip notification resend attempted', resNotif);
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// Dashboard & Reports (/payroll)
// ============================================================================
export const payrollReportsRouter = Router();
payrollReportsRouter.use(authenticate, requireOnboardedUser);

payrollReportsRouter.get('/dashboard', validate({ query: reportFilterQuerySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Payroll dashboard retrieved', await payrollReportsService.getDashboard(req.auth!, getValidatedQuery<z.infer<typeof reportFilterQuerySchema>>(res)));
  } catch (err) {
    next(err);
  }
});

payrollReportsRouter.get('/reports', validate({ query: reportFilterQuerySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Payroll report retrieved', await payrollReportsService.getSalaryRegister(req.auth!, getValidatedQuery<z.infer<typeof reportFilterQuerySchema>>(res)));
  } catch (err) {
    next(err);
  }
});

payrollReportsRouter.get('/reports/export', validate({ query: reportFilterQuerySchema }), async (req, res, next) => {
  try {
    const fmt = getValidatedQuery<z.infer<typeof reportFilterQuerySchema>>(res).format ?? 'xlsx';
    const out = await payrollReportsService.exportSalaryRegister(req.auth!, getValidatedQuery<z.infer<typeof reportFilterQuerySchema>>(res), fmt === 'pdf' ? 'pdf' : fmt === 'csv' ? 'csv' : 'xlsx', getAuditMeta(req, res));
    setPrivateNoStore(res, out.mimeType, out.filename, out.buffer);
  } catch (err) {
    next(err);
  }
});

payrollReportsRouter.get('/salary-register', validate({ query: reportFilterQuerySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Salary register retrieved', await payrollReportsService.getSalaryRegister(req.auth!, getValidatedQuery<z.infer<typeof reportFilterQuerySchema>>(res)));
  } catch (err) {
    next(err);
  }
});

payrollReportsRouter.get('/salary-register/export', validate({ query: reportFilterQuerySchema }), async (req, res, next) => {
  try {
    const fmt = getValidatedQuery<z.infer<typeof reportFilterQuerySchema>>(res).format ?? 'xlsx';
    const out = await payrollReportsService.exportSalaryRegister(req.auth!, getValidatedQuery<z.infer<typeof reportFilterQuerySchema>>(res), fmt === 'pdf' ? 'pdf' : fmt === 'csv' ? 'csv' : 'xlsx', getAuditMeta(req, res));
    setPrivateNoStore(res, out.mimeType, out.filename, out.buffer);
  } catch (err) {
    next(err);
  }
});

payrollReportsRouter.get('/deduction-summary', validate({ query: reportFilterQuerySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Deduction summary retrieved', await payrollReportsService.getDeductionSummary(req.auth!, getValidatedQuery<z.infer<typeof reportFilterQuerySchema>>(res)));
  } catch (err) {
    next(err);
  }
});

payrollReportsRouter.get('/overtime-summary', validate({ query: reportFilterQuerySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Overtime summary retrieved', await payrollReportsService.getOvertimeSummary(req.auth!, getValidatedQuery<z.infer<typeof reportFilterQuerySchema>>(res)));
  } catch (err) {
    next(err);
  }
});

payrollReportsRouter.get('/branch-summary', validate({ query: reportFilterQuerySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Branch payroll summary retrieved', await payrollReportsService.getBranchSummary(req.auth!, getValidatedQuery<z.infer<typeof reportFilterQuerySchema>>(res)));
  } catch (err) {
    next(err);
  }
});

payrollReportsRouter.get('/department-summary', validate({ query: reportFilterQuerySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Department payroll summary retrieved', await payrollReportsService.getDepartmentSummary(req.auth!, getValidatedQuery<z.infer<typeof reportFilterQuerySchema>>(res)));
  } catch (err) {
    next(err);
  }
});

payrollReportsRouter.get('/outstanding-payments', validate({ query: reportFilterQuerySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Outstanding payments retrieved', await payrollReportsService.getOutstandingPayments(req.auth!, getValidatedQuery<z.infer<typeof reportFilterQuerySchema>>(res)));
  } catch (err) {
    next(err);
  }
});
