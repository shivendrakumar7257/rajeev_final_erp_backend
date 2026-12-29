import { Router } from 'express';
import type { z } from 'zod';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { getAuditMeta } from '../phase10/phase10.helpers.js';
import { setPrivateFileHeaders, validatedBody, validatedQuery } from '../phase12/phase12.helpers.js';
import { bonusService } from './bonus.service.js';
import {
  bonusApproveBodySchema,
  bonusCalcBodySchema,
  bonusIdParamSchema,
  bonusListQuerySchema,
  bonusPolicyVersionFieldsSchema,
  bonusPolicyVersionParamSchema,
  bonusReasonBodySchema,
  bonusStatusToggleSchema,
  bulkBonusBodySchema,
  createBonusPolicyBodySchema,
  createBonusTypeBodySchema,
  incentiveMetricImportBodySchema,
  incentiveMetricInputSchema,
  updateBonusPolicyBodySchema,
  updateBonusTypeBodySchema,
} from './bonus.validation.js';

// Bonus Types (/bonus-types)
export const bonusTypesRouter = Router();
bonusTypesRouter.use(authenticate, requireOnboardedUser);

bonusTypesRouter.post('/', validate({ body: createBonusTypeBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Bonus type created', await bonusService.createBonusType(req.auth!, validatedBody<z.infer<typeof createBonusTypeBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

bonusTypesRouter.get('/', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Bonus types retrieved', await bonusService.listBonusTypes(req.auth!, req.query.includeInactive === 'true'));
  } catch (err) {
    next(err);
  }
});

bonusTypesRouter.get('/:id', validate({ params: bonusIdParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Bonus type retrieved', await bonusService.getBonusTypeById(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

bonusTypesRouter.patch('/:id', validate({ params: bonusIdParamSchema, body: updateBonusTypeBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Bonus type updated', await bonusService.updateBonusType(req.auth!, req.params.id as string, validatedBody<z.infer<typeof updateBonusTypeBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

bonusTypesRouter.patch('/:id/status', validate({ params: bonusIdParamSchema, body: bonusStatusToggleSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Bonus type status updated', await bonusService.setBonusTypeStatus(req.auth!, req.params.id as string, validatedBody<z.infer<typeof bonusStatusToggleSchema>>(res).isActive, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

// Bonus Policies (/bonus-policies)
export const bonusPoliciesRouter = Router();
bonusPoliciesRouter.use(authenticate, requireOnboardedUser);

bonusPoliciesRouter.post('/', validate({ body: createBonusPolicyBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Bonus policy created', await bonusService.createBonusPolicy(req.auth!, validatedBody<z.infer<typeof createBonusPolicyBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

bonusPoliciesRouter.get('/', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Bonus policies retrieved', await bonusService.listBonusPolicies(req.auth!));
  } catch (err) {
    next(err);
  }
});

bonusPoliciesRouter.get('/:id', validate({ params: bonusIdParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Bonus policy retrieved', await bonusService.getBonusPolicyById(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

bonusPoliciesRouter.patch('/:id', validate({ params: bonusIdParamSchema, body: updateBonusPolicyBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Bonus policy updated', await bonusService.updateBonusPolicy(req.auth!, req.params.id as string, validatedBody<z.infer<typeof updateBonusPolicyBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

bonusPoliciesRouter.post('/:id/versions', validate({ params: bonusIdParamSchema, body: bonusPolicyVersionFieldsSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Bonus policy version created', await bonusService.createBonusPolicyVersion(req.auth!, req.params.id as string, validatedBody<z.infer<typeof bonusPolicyVersionFieldsSchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

bonusPoliciesRouter.post('/:id/versions/:versionId/publish', validate({ params: bonusPolicyVersionParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Bonus policy version published', await bonusService.publishBonusPolicyVersion(req.auth!, req.params.id as string, req.params.versionId as string, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

// Incentive Metric Inputs (/incentive-metrics)
export const incentiveMetricsRouter = Router();
incentiveMetricsRouter.use(authenticate, requireOnboardedUser);

incentiveMetricsRouter.post('/', validate({ body: incentiveMetricInputSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Incentive metric created', await bonusService.createMetricInput(req.auth!, validatedBody<z.infer<typeof incentiveMetricInputSchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

incentiveMetricsRouter.post('/import/preview', validate({ body: incentiveMetricImportBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Incentive metric import preview completed', await bonusService.previewMetricImport(req.auth!, validatedBody<z.infer<typeof incentiveMetricImportBodySchema>>(res).rows));
  } catch (err) {
    next(err);
  }
});

incentiveMetricsRouter.post('/import/confirm', validate({ body: incentiveMetricImportBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Incentive metric import confirmed', await bonusService.confirmMetricImport(req.auth!, validatedBody<z.infer<typeof incentiveMetricImportBodySchema>>(res).rows, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

// Bonus Awards (/bonuses) — static routes BEFORE /:id!
export const bonusesHrRouter = Router();
bonusesHrRouter.use(authenticate, requireOnboardedUser);

bonusesHrRouter.get('/dashboard', async (req, res, next) => {
  try {
    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId : undefined;
    sendSuccess(res, 200, 'Bonus dashboard retrieved', await bonusService.getDashboard(req.auth!, branchId));
  } catch (err) {
    next(err);
  }
});

bonusesHrRouter.get('/export', validate({ query: bonusListQuerySchema }), async (req, res, next) => {
  try {
    const q = validatedQuery<z.infer<typeof bonusListQuerySchema>>(res);
    const out = await bonusService.exportAwards(req.auth!, q.format ?? 'xlsx', q.branchId);
    setPrivateFileHeaders(res, out.mimeType, out.filename, out.buffer);
  } catch (err) {
    next(err);
  }
});

bonusesHrRouter.post('/preview', validate({ body: bonusCalcBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Bonus calculation preview ready', await bonusService.previewAward(req.auth!, validatedBody<z.infer<typeof bonusCalcBodySchema>>(res)));
  } catch (err) {
    next(err);
  }
});

bonusesHrRouter.post('/calculate', validate({ body: bonusCalcBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Bonus award calculated and created', await bonusService.calculateAndCreateAward(req.auth!, validatedBody<z.infer<typeof bonusCalcBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

bonusesHrRouter.post('/bulk-preview', validate({ body: bulkBonusBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Bulk bonus preview ready', await bonusService.bulkPreview(req.auth!, validatedBody<z.infer<typeof bulkBonusBodySchema>>(res)));
  } catch (err) {
    next(err);
  }
});

bonusesHrRouter.post('/bulk-create', validate({ body: bulkBonusBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Bulk bonus awards created', await bonusService.bulkCreate(req.auth!, validatedBody<z.infer<typeof bulkBonusBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

bonusesHrRouter.get('/', validate({ query: bonusListQuerySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Bonus awards retrieved', await bonusService.listAwards(req.auth!, validatedQuery<z.infer<typeof bonusListQuerySchema>>(res)));
  } catch (err) {
    next(err);
  }
});

bonusesHrRouter.get('/:id', validate({ params: bonusIdParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Bonus award retrieved', await bonusService.getAwardById(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

bonusesHrRouter.post('/:id/submit', validate({ params: bonusIdParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Bonus award submitted', await bonusService.submitAward(req.auth!, req.params.id as string, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

bonusesHrRouter.post('/:id/approve', validate({ params: bonusIdParamSchema, body: bonusApproveBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Bonus award approved', await bonusService.approveAward(req.auth!, req.params.id as string, validatedBody<z.infer<typeof bonusApproveBodySchema>>(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

bonusesHrRouter.post('/:id/reject', validate({ params: bonusIdParamSchema, body: bonusReasonBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Bonus award rejected', await bonusService.rejectOrCancelAward(req.auth!, req.params.id as string, 'REJECT', validatedBody<z.infer<typeof bonusReasonBodySchema>>(res).reason, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

bonusesHrRouter.post('/:id/cancel', validate({ params: bonusIdParamSchema, body: bonusReasonBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Bonus award cancelled', await bonusService.rejectOrCancelAward(req.auth!, req.params.id as string, 'CANCEL', validatedBody<z.infer<typeof bonusReasonBodySchema>>(res).reason, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

bonusesHrRouter.get('/:id/history', validate({ params: bonusIdParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Bonus award history retrieved', await bonusService.getAwardHistory(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

// Employee Self-Service (/me/*)
export const bonusesSelfRouter = Router();
bonusesSelfRouter.use(authenticate, requireOnboardedUser);

bonusesSelfRouter.get('/bonuses', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'My approved bonuses retrieved', await bonusService.listMyAwards(req.auth!, false));
  } catch (err) {
    next(err);
  }
});

bonusesSelfRouter.get('/incentives', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'My approved incentives retrieved', await bonusService.listMyAwards(req.auth!, true));
  } catch (err) {
    next(err);
  }
});

bonusesSelfRouter.get('/bonuses/:id', validate({ params: bonusIdParamSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Bonus award retrieved', await bonusService.getMyAwardById(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});
