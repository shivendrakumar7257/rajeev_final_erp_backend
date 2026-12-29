import { Router } from 'express';
import type { z } from 'zod';
import { env } from '../../../config/env.js';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { getAuditMeta } from '../phase10/phase10.helpers.js';
import { createPhase12MemoryUpload, setPrivateFileHeaders, validatedBody, validatedQuery } from '../phase12/phase12.helpers.js';
import { expenseService } from './expense.service.js';
import {
  approveExpenseClaimBodySchema,
  createExpenseCategoryBodySchema,
  createExpenseClaimBodySchema,
  createExpensePolicyBodySchema,
  expAttachmentParamSchema,
  expIdParamSchema,
  expItemParamSchema,
  expPolicyVersionParamSchema,
  expStatusToggleSchema,
  expenseItemInputSchema,
  expenseListQuerySchema,
  expensePolicyVersionFieldsSchema,
  reasonOnlyBodySchema,
  reimburseExpenseBodySchema,
  updateExpenseCategoryBodySchema,
  updateExpenseClaimBodySchema,
  updateExpenseItemBodySchema,
  updateExpensePolicyBodySchema,
} from './expense.validation.js';

const receiptUpload = createPhase12MemoryUpload(
  'receipt',
  env.HRMS_EXPENSE_ATTACHMENT_MAX_SIZE_BYTES,
);

// Categories (/expense-categories)
export const expenseCategoriesRouter = Router();
expenseCategoriesRouter.use(authenticate, requireOnboardedUser);

expenseCategoriesRouter.post('/', validate({ body: createExpenseCategoryBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Expense category created', await expenseService.createCategory(req.auth!, validatedBody<z.infer<typeof createExpenseCategoryBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

expenseCategoriesRouter.get('/', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Expense categories retrieved', await expenseService.listCategories(req.auth!, req.query.includeInactive === 'true'));
  } catch (err) {
    next(err);
  }
});

expenseCategoriesRouter.get('/:id', validate({ params: expIdParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Expense category retrieved', await expenseService.getCategoryById(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

expenseCategoriesRouter.patch('/:id', validate({ params: expIdParamSchema, body: updateExpenseCategoryBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Expense category updated', await expenseService.updateCategory(req.auth!, req.params.id as string, validatedBody<z.infer<typeof updateExpenseCategoryBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

expenseCategoriesRouter.patch('/:id/status', validate({ params: expIdParamSchema, body: expStatusToggleSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Expense category status updated', await expenseService.setCategoryStatus(req.auth!, req.params.id as string, validatedBody<z.infer<typeof expStatusToggleSchema>>(res).isActive, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

// Policies (/expense-policies)
export const expensePoliciesRouter = Router();
expensePoliciesRouter.use(authenticate, requireOnboardedUser);

expensePoliciesRouter.post('/', validate({ body: createExpensePolicyBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Expense policy created', await expenseService.createPolicy(req.auth!, validatedBody<z.infer<typeof createExpensePolicyBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

expensePoliciesRouter.get('/', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Expense policies retrieved', await expenseService.listPolicies(req.auth!));
  } catch (err) {
    next(err);
  }
});

expensePoliciesRouter.get('/:id', validate({ params: expIdParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Expense policy retrieved', await expenseService.getPolicyById(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

expensePoliciesRouter.patch('/:id', validate({ params: expIdParamSchema, body: updateExpensePolicyBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Expense policy updated', await expenseService.updatePolicy(req.auth!, req.params.id as string, validatedBody<z.infer<typeof updateExpensePolicyBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

expensePoliciesRouter.post('/:id/versions', validate({ params: expIdParamSchema, body: expensePolicyVersionFieldsSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Expense policy version created', await expenseService.createPolicyVersion(req.auth!, req.params.id as string, validatedBody<z.infer<typeof expensePolicyVersionFieldsSchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

expensePoliciesRouter.post('/:id/versions/:versionId/publish', validate({ params: expPolicyVersionParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Expense policy version published', await expenseService.publishPolicyVersion(req.auth!, req.params.id as string, req.params.versionId as string, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

// Employee Self-Service (/me/*)
export const expensesSelfRouter = Router();
expensesSelfRouter.use(authenticate, requireOnboardedUser);

expensesSelfRouter.get('/expense-categories', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Eligible expense categories retrieved', await expenseService.listMyCategories(req.auth!));
  } catch (err) {
    next(err);
  }
});

expensesSelfRouter.post('/expenses', validate({ body: createExpenseClaimBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Expense claim created', await expenseService.createClaim(req.auth!, validatedBody<z.infer<typeof createExpenseClaimBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

expensesSelfRouter.get('/expenses', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'My expense claims retrieved', await expenseService.listMyClaims(req.auth!));
  } catch (err) {
    next(err);
  }
});

expensesSelfRouter.get('/expenses/:id', validate({ params: expIdParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Expense claim retrieved', await expenseService.getMyClaimById(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

expensesSelfRouter.patch('/expenses/:id', validate({ params: expIdParamSchema, body: updateExpenseClaimBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Expense claim updated', await expenseService.updateMyClaim(req.auth!, req.params.id as string, validatedBody<z.infer<typeof updateExpenseClaimBodySchema>>(res)));
  } catch (err) {
    next(err);
  }
});

expensesSelfRouter.post('/expenses/:id/items', validate({ params: expIdParamSchema, body: expenseItemInputSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Expense item added', await expenseService.addItemToClaim(req.auth!, req.params.id as string, validatedBody<z.infer<typeof expenseItemInputSchema>>(res)));
  } catch (err) {
    next(err);
  }
});

expensesSelfRouter.patch('/expenses/:id/items/:itemId', validate({ params: expItemParamSchema, body: updateExpenseItemBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Expense item updated', await expenseService.updateItemInClaim(req.auth!, req.params.id as string, req.params.itemId as string, validatedBody<z.infer<typeof updateExpenseItemBodySchema>>(res)));
  } catch (err) {
    next(err);
  }
});

expensesSelfRouter.delete('/expenses/:id/items/:itemId', validate({ params: expItemParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Expense item deleted', await expenseService.deleteItemFromClaim(req.auth!, req.params.id as string, req.params.itemId as string));
  } catch (err) {
    next(err);
  }
});

expensesSelfRouter.post('/expenses/:id/attachments', validate({ params: expIdParamSchema }), receiptUpload, async (req, res, next) => {
  try {
    const itemId = typeof req.body === 'object' && req.body !== null && 'itemId' in req.body && typeof (req.body as { itemId?: unknown }).itemId === 'string'
      ? (req.body as { itemId: string }).itemId
      : undefined;
    sendSuccess(res, 201, 'Expense receipt uploaded', await expenseService.uploadAttachment(req.auth!, req.params.id as string, req.file, itemId));
  } catch (err) {
    next(err);
  }
});

expensesSelfRouter.post('/expenses/:id/submit', validate({ params: expIdParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Expense claim submitted', await expenseService.submitClaim(req.auth!, req.params.id as string, false, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

expensesSelfRouter.post('/expenses/:id/withdraw', validate({ params: expIdParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Expense claim withdrawn', await expenseService.withdrawClaim(req.auth!, req.params.id as string, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

expensesSelfRouter.post('/expenses/:id/resubmit', validate({ params: expIdParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Expense claim resubmitted', await expenseService.submitClaim(req.auth!, req.params.id as string, true, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

expensesSelfRouter.get('/reimbursements', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'My reimbursements retrieved', await expenseService.listMyReimbursements(req.auth!));
  } catch (err) {
    next(err);
  }
});

// HR Expense Management (/expenses) — static routes BEFORE /:id!
export const expensesHrRouter = Router();
expensesHrRouter.use(authenticate, requireOnboardedUser);

expensesHrRouter.get('/dashboard', async (req, res, next) => {
  try {
    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId : undefined;
    sendSuccess(res, 200, 'Expense dashboard retrieved', await expenseService.getDashboard(req.auth!, branchId));
  } catch (err) {
    next(err);
  }
});

expensesHrRouter.get('/reports', validate({ query: expenseListQuerySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Expense report retrieved', await expenseService.listClaims(req.auth!, validatedQuery<z.infer<typeof expenseListQuerySchema>>(res)));
  } catch (err) {
    next(err);
  }
});

expensesHrRouter.get('/export', validate({ query: expenseListQuerySchema }), async (req, res, next) => {
  try {
    const q = validatedQuery<z.infer<typeof expenseListQuerySchema>>(res);
    const out = await expenseService.exportReport(req.auth!, q.format ?? 'xlsx', q.branchId);
    setPrivateFileHeaders(res, out.mimeType, out.filename, out.buffer);
  } catch (err) {
    next(err);
  }
});

expensesHrRouter.get('/', validate({ query: expenseListQuerySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Expense claims retrieved', await expenseService.listClaims(req.auth!, validatedQuery<z.infer<typeof expenseListQuerySchema>>(res)));
  } catch (err) {
    next(err);
  }
});

expensesHrRouter.get('/:id', validate({ params: expIdParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Expense claim retrieved', await expenseService.getClaimById(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

expensesHrRouter.post('/:id/approve', validate({ params: expIdParamSchema, body: approveExpenseClaimBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Expense claim decision recorded', await expenseService.approveClaim(req.auth!, req.params.id as string, validatedBody<z.infer<typeof approveExpenseClaimBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

expensesHrRouter.post('/:id/reject', validate({ params: expIdParamSchema, body: reasonOnlyBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Expense claim rejected', await expenseService.rejectOrRequestChanges(req.auth!, req.params.id as string, 'REJECT', validatedBody<z.infer<typeof reasonOnlyBodySchema>>(res).reason, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

expensesHrRouter.post('/:id/request-changes', validate({ params: expIdParamSchema, body: reasonOnlyBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Changes requested on expense claim', await expenseService.rejectOrRequestChanges(req.auth!, req.params.id as string, 'CHANGES_REQUESTED', validatedBody<z.infer<typeof reasonOnlyBodySchema>>(res).reason, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

expensesHrRouter.get('/:id/attachments/:attachmentId', validate({ params: expAttachmentParamSchema }), async (req, res, next) => {
  try {
    const file = await expenseService.downloadAttachment(req.auth!, req.params.id as string, req.params.attachmentId as string, getAuditMeta(req, res));
    setPrivateFileHeaders(res, file.mimeType, file.filename, file.buffer);
  } catch (err) {
    next(err);
  }
});

expensesHrRouter.get('/:id/history', validate({ params: expIdParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Expense history retrieved', await expenseService.getClaimHistory(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

expensesHrRouter.post('/:id/reimburse', validate({ params: expIdParamSchema, body: reimburseExpenseBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Reimbursement recorded', await expenseService.recordReimbursement(req.auth!, req.params.id as string, validatedBody<z.infer<typeof reimburseExpenseBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

// Reimbursements (/reimbursements/:id/reverse)
export const reimbursementsRouter = Router();
reimbursementsRouter.use(authenticate, requireOnboardedUser);

reimbursementsRouter.post('/:id/reverse', validate({ params: expIdParamSchema, body: reasonOnlyBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Reimbursement reversed', await expenseService.reverseReimbursement(req.auth!, req.params.id as string, validatedBody<z.infer<typeof reasonOnlyBodySchema>>(res).reason, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});
