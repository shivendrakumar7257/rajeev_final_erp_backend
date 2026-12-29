import { Router } from 'express';
import type { z } from 'zod';
import { env } from '../../../config/env.js';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { getAuditMeta } from '../phase10/phase10.helpers.js';
import { createPhase12MemoryUpload, setPrivateFileHeaders, validatedBody, validatedQuery } from '../phase12/phase12.helpers.js';
import { statutoryService } from './statutory.service.js';
import {
  approveTaxDeclarationBodySchema,
  complianceFilingRecordBodySchema,
  complianceObligationPaymentBodySchema,
  complianceReportQuerySchema,
  createStatutoryRuleBodySchema,
  createStatutorySchemeBodySchema,
  createTaxDeclarationBodySchema,
  employeeStatutoryProfileBodySchema,
  establishmentRegistrationBodySchema,
  statEmployeeIdParamSchema,
  statIdParamSchema,
  statutoryCalcBodySchema,
  taxReasonBodySchema,
  updateStatutoryRuleBodySchema,
  updateTaxDeclarationBodySchema,
} from './statutory.validation.js';

const taxProofUpload = createPhase12MemoryUpload(
  'proof',
  env.HRMS_TAX_PROOF_MAX_SIZE_MB * 1024 * 1024,
);

// /statutory/*
export const statutoryRouter = Router();
statutoryRouter.use(authenticate, requireOnboardedUser);

statutoryRouter.post('/schemes', validate({ body: createStatutorySchemeBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Statutory scheme created', await statutoryService.createScheme(req.auth!, validatedBody<z.infer<typeof createStatutorySchemeBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

statutoryRouter.get('/schemes', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Statutory schemes retrieved', await statutoryService.listSchemes(req.auth!));
  } catch (err) {
    next(err);
  }
});

statutoryRouter.get('/schemes/:id', validate({ params: statIdParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Statutory scheme retrieved', await statutoryService.getSchemeById(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

statutoryRouter.post('/rules', validate({ body: createStatutoryRuleBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Statutory rule version created', await statutoryService.createRule(req.auth!, validatedBody<z.infer<typeof createStatutoryRuleBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

statutoryRouter.get('/rules', async (req, res, next) => {
  try {
    const schemeId = typeof req.query.schemeId === 'string' ? req.query.schemeId : undefined;
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    sendSuccess(res, 200, 'Statutory rules retrieved', await statutoryService.listRules(req.auth!, schemeId, status));
  } catch (err) {
    next(err);
  }
});

statutoryRouter.get('/rules/:id', validate({ params: statIdParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Statutory rule retrieved', await statutoryService.getRuleById(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

statutoryRouter.patch('/rules/:id', validate({ params: statIdParamSchema, body: updateStatutoryRuleBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Statutory rule updated', await statutoryService.updateRule(req.auth!, req.params.id as string, validatedBody<Record<string, unknown>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

statutoryRouter.post('/rules/:id/verify', validate({ params: statIdParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Statutory rule verified', await statutoryService.verifyRule(req.auth!, req.params.id as string, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

statutoryRouter.post('/rules/:id/approve', validate({ params: statIdParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Statutory rule approved', await statutoryService.approveRule(req.auth!, req.params.id as string, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

statutoryRouter.post('/rules/:id/publish', validate({ params: statIdParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Statutory rule published', await statutoryService.publishRule(req.auth!, req.params.id as string, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

statutoryRouter.post('/registrations', validate({ body: establishmentRegistrationBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Establishment registration created', await statutoryService.createRegistration(req.auth!, validatedBody<z.infer<typeof establishmentRegistrationBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

statutoryRouter.get('/registrations', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Establishment registrations retrieved', await statutoryService.listRegistrations(req.auth!));
  } catch (err) {
    next(err);
  }
});

statutoryRouter.patch('/registrations/:id', validate({ params: statIdParamSchema, body: establishmentRegistrationBodySchema.partial() }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Establishment registration updated', await statutoryService.updateRegistration(req.auth!, req.params.id as string, validatedBody<Record<string, unknown>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

statutoryRouter.post('/calculations/preview', validate({ body: statutoryCalcBodySchema }), async (req, res, next) => {
  try {
    const body = validatedBody<z.infer<typeof statutoryCalcBodySchema>>(res);
    sendSuccess(res, 200, 'Statutory preview calculated', await statutoryService.processCalculation(req.auth!, { ...body, persistExternalInputs: false }, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

statutoryRouter.post('/calculations/process', validate({ body: statutoryCalcBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Statutory calculation processed', await statutoryService.processCalculation(req.auth!, validatedBody<z.infer<typeof statutoryCalcBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

statutoryRouter.get('/calculations/:id', validate({ params: statIdParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Statutory calculation retrieved', await statutoryService.getCalculationById(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

statutoryRouter.get('/employees/:employeeId/contributions', validate({ params: statEmployeeIdParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Employee statutory contributions retrieved', await statutoryService.getEmployeeContributions(req.auth!, req.params.employeeId as string, false));
  } catch (err) {
    next(err);
  }
});

statutoryRouter.get('/employees/:employeeId/tax-computation', validate({ params: statEmployeeIdParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Employee tax computation retrieved', await statutoryService.getEmployeeTaxComputation(req.auth!, req.params.employeeId as string, false));
  } catch (err) {
    next(err);
  }
});

// Nested /employees/:employeeId/statutory-profile
export const employeeStatutoryNestedRouter = Router();
employeeStatutoryNestedRouter.use(authenticate, requireOnboardedUser);

employeeStatutoryNestedRouter.get('/:employeeId/statutory-profile', validate({ params: statEmployeeIdParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Employee statutory profile retrieved', await statutoryService.getEmployeeProfile(req.auth!, req.params.employeeId as string, false));
  } catch (err) {
    next(err);
  }
});

employeeStatutoryNestedRouter.put('/:employeeId/statutory-profile', validate({ params: statEmployeeIdParamSchema, body: employeeStatutoryProfileBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Employee statutory profile updated', await statutoryService.upsertEmployeeProfile(req.auth!, req.params.employeeId as string, validatedBody<z.infer<typeof employeeStatutoryProfileBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

// Self-service /me/*
export const statutorySelfRouter = Router();
statutorySelfRouter.use(authenticate, requireOnboardedUser);

statutorySelfRouter.get('/statutory-profile', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'My statutory profile retrieved', await statutoryService.getEmployeeProfile(req.auth!, '', true));
  } catch (err) {
    next(err);
  }
});

statutorySelfRouter.post('/tax-declarations', validate({ body: createTaxDeclarationBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Tax declaration created', await statutoryService.createTaxDeclaration(req.auth!, validatedBody<z.infer<typeof createTaxDeclarationBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

statutorySelfRouter.get('/tax-declarations', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'My tax declarations retrieved', await statutoryService.listMyTaxDeclarations(req.auth!));
  } catch (err) {
    next(err);
  }
});

statutorySelfRouter.get('/tax-declarations/:id', validate({ params: statIdParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Tax declaration retrieved', await statutoryService.getMyTaxDeclarationById(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

statutorySelfRouter.patch('/tax-declarations/:id', validate({ params: statIdParamSchema, body: updateTaxDeclarationBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Tax declaration updated', await statutoryService.updateMyTaxDeclaration(req.auth!, req.params.id as string, validatedBody<z.infer<typeof updateTaxDeclarationBodySchema>>(res)));
  } catch (err) {
    next(err);
  }
});

statutorySelfRouter.post('/tax-declarations/:id/submit', validate({ params: statIdParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Tax declaration submitted', await statutoryService.submitMyTaxDeclaration(req.auth!, req.params.id as string, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

statutorySelfRouter.post('/tax-declarations/:id/proofs', validate({ params: statIdParamSchema }), taxProofUpload, async (req, res, next) => {
  try {
    const itemId = typeof req.body === 'object' && req.body !== null && 'itemId' in req.body && typeof (req.body as { itemId?: unknown }).itemId === 'string'
      ? (req.body as { itemId: string }).itemId
      : undefined;
    sendSuccess(res, 201, 'Tax proof uploaded', await statutoryService.uploadTaxProof(req.auth!, req.params.id as string, req.file, itemId));
  } catch (err) {
    next(err);
  }
});

statutorySelfRouter.post('/tax-declarations/:id/resubmit', validate({ params: statIdParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Tax declaration resubmitted', await statutoryService.submitMyTaxDeclaration(req.auth!, req.params.id as string, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

statutorySelfRouter.get('/statutory-contributions', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'My statutory contributions retrieved', await statutoryService.getEmployeeContributions(req.auth!, '', true));
  } catch (err) {
    next(err);
  }
});

statutorySelfRouter.get('/tax-computation', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'My tax computation retrieved', await statutoryService.getEmployeeTaxComputation(req.auth!, '', true));
  } catch (err) {
    next(err);
  }
});

statutorySelfRouter.get('/annual-tax-summary', async (req, res, next) => {
  try {
    const pdf = await statutoryService.getMyAnnualTaxSummaryPdf(req.auth!);
    setPrivateFileHeaders(res, 'application/pdf', pdf.filename, pdf.buffer);
  } catch (err) {
    next(err);
  }
});

// HR Tax Declarations (/tax-declarations)
export const taxDeclarationsHrRouter = Router();
taxDeclarationsHrRouter.use(authenticate, requireOnboardedUser);

taxDeclarationsHrRouter.get('/', async (req, res, next) => {
  try {
    const taxYear = typeof req.query.taxYear === 'string' ? req.query.taxYear : undefined;
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    sendSuccess(res, 200, 'Tax declarations retrieved', await statutoryService.listTaxDeclarations(req.auth!, taxYear, status));
  } catch (err) {
    next(err);
  }
});

taxDeclarationsHrRouter.get('/:id', validate({ params: statIdParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Tax declaration retrieved', await statutoryService.getTaxDeclarationById(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

taxDeclarationsHrRouter.post('/:id/approve', validate({ params: statIdParamSchema, body: approveTaxDeclarationBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Tax declaration decision recorded', await statutoryService.reviewTaxDeclaration(req.auth!, req.params.id as string, 'APPROVE', validatedBody<z.infer<typeof approveTaxDeclarationBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

taxDeclarationsHrRouter.post('/:id/reject', validate({ params: statIdParamSchema, body: taxReasonBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Tax declaration rejected', await statutoryService.reviewTaxDeclaration(req.auth!, req.params.id as string, 'REJECT', validatedBody<z.infer<typeof taxReasonBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

taxDeclarationsHrRouter.post('/:id/request-changes', validate({ params: statIdParamSchema, body: taxReasonBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Changes requested on tax declaration', await statutoryService.reviewTaxDeclaration(req.auth!, req.params.id as string, 'CHANGES_REQUESTED', validatedBody<z.infer<typeof taxReasonBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

// Compliance (/compliance/*)
export const complianceRouter = Router();
complianceRouter.use(authenticate, requireOnboardedUser);

complianceRouter.get('/calendar', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Compliance calendar retrieved', await statutoryService.getComplianceCalendar(req.auth!));
  } catch (err) {
    next(err);
  }
});

complianceRouter.get('/obligations', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Compliance obligations retrieved', await statutoryService.listObligations(req.auth!));
  } catch (err) {
    next(err);
  }
});

complianceRouter.get('/obligations/:id', validate({ params: statIdParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Compliance obligation retrieved', await statutoryService.getObligationById(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

complianceRouter.post('/obligations/:id/payments', validate({ params: statIdParamSchema, body: complianceObligationPaymentBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Compliance payment recorded', await statutoryService.recordObligationPayment(req.auth!, req.params.id as string, validatedBody<z.infer<typeof complianceObligationPaymentBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

complianceRouter.post('/obligations/:id/filing-record', validate({ params: statIdParamSchema, body: complianceFilingRecordBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Filing acknowledgment recorded', await statutoryService.recordFilingAcknowledgment(req.auth!, req.params.id as string, validatedBody<z.infer<typeof complianceFilingRecordBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

complianceRouter.post('/obligations/:id/reconcile', validate({ params: statIdParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Compliance obligation reconciled', await statutoryService.reconcileObligation(req.auth!, req.params.id as string, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

complianceRouter.get('/dashboard', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Compliance dashboard retrieved', await statutoryService.getComplianceDashboard(req.auth!));
  } catch (err) {
    next(err);
  }
});

complianceRouter.get('/reports', validate({ query: complianceReportQuerySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Compliance working report retrieved', await statutoryService.listObligations(req.auth!));
  } catch (err) {
    next(err);
  }
});

complianceRouter.get('/export', validate({ query: complianceReportQuerySchema }), async (req, res, next) => {
  try {
    const q = validatedQuery<z.infer<typeof complianceReportQuerySchema>>(res);
    const out = await statutoryService.exportComplianceReport(req.auth!, q.format === 'csv' ? 'csv' : 'xlsx');
    setPrivateFileHeaders(res, out.mimeType, out.filename, out.buffer);
  } catch (err) {
    next(err);
  }
});
