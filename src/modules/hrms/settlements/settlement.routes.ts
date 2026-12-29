import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { ISO_DATE_REGEX, UUID_REGEX } from '../hrms.constants.js';
import { getAuditMeta } from '../phase10/phase10.helpers.js';
import { setPrivateFileHeaders, validatedBody } from '../phase13/phase13.helpers.js';
import { settlementService, type SettlementComponentInput } from './settlement.service.js';

const uuid = z.string().regex(UUID_REGEX, 'Must be a valid UUID');
const isoDate = z.string().regex(ISO_DATE_REGEX, 'Must be YYYY-MM-DD');
const idParam = z.object({ id: uuid });
const moneyStr = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((v) => /^\d+(\.\d{1,2})?$/.test(v), 'Must be a valid non-negative monetary amount');

const componentSchema = z.object({
  componentType: z.enum(['EARNING', 'RECOVERY']),
  code: z.string().trim().min(1).max(60),
  label: z.string().trim().min(1).max(160),
  amount: moneyStr,
  sourceType: z.string().max(80).optional(),
  sourceId: z.string().max(120).optional(),
  isAuthorized: z.boolean().optional(),
  notes: z.string().max(1000).optional(),
});

const componentsBody = z.object({
  components: z.array(componentSchema).min(1).max(100),
});

const createSettlementSchema = componentsBody.extend({
  employeeProfileId: uuid,
  separationId: uuid.optional(),
});

const paymentSchema = z.object({
  amount: moneyStr,
  paymentMode: z.enum(['BANK_TRANSFER', 'CHEQUE', 'NEFT', 'RTGS', 'IMPS']),
  paymentReference: z.string().trim().min(2).max(120),
  paymentDate: isoDate.optional(),
  idempotencyKey: z.string().trim().min(4).max(120),
});

export const finalSettlementsRouter = Router();
finalSettlementsRouter.use(authenticate, requireOnboardedUser);

finalSettlementsRouter.post('/preview', validate({ body: componentsBody }), (req, res) => {
  const b = validatedBody<{ components: SettlementComponentInput[] }>(res);
  sendSuccess(res, 200, 'Settlement preview calculated', settlementService.previewSettlement(b.components));
});

finalSettlementsRouter.post('/', validate({ body: createSettlementSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Final settlement created', await settlementService.createSettlement(req.auth!, validatedBody(res), getAuditMeta(req, res)));
  } catch (err) { next(err); }
});

finalSettlementsRouter.get('/', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Final settlements retrieved', await settlementService.listSettlements(req.auth!));
  } catch (err) { next(err); }
});

finalSettlementsRouter.get('/:id', validate({ params: idParam }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Final settlement retrieved', await settlementService.getSettlementById(req.auth!, req.params.id as string));
  } catch (err) { next(err); }
});

for (const path of ['calculate', 'recalculate'] as const) {
  finalSettlementsRouter.post(`/:id/${path}`, validate({ params: idParam, body: componentsBody }), async (req, res, next) => {
    try {
      const b = validatedBody<{ components: SettlementComponentInput[] }>(res);
      sendSuccess(res, 200, 'Final settlement recalculated', await settlementService.recalculate(req.auth!, req.params.id as string, b.components, getAuditMeta(req, res)));
    } catch (err) { next(err); }
  });
}

for (const action of ['submit', 'approve', 'reject', 'lock'] as const) {
  finalSettlementsRouter.post(`/:id/${action}`, validate({ params: idParam, body: z.object({ remarks: z.string().max(2000).optional() }) }), async (req, res, next) => {
    try {
      const remarks = validatedBody<{ remarks?: string }>(res)?.remarks;
      sendSuccess(res, 200, `Final settlement ${action} succeeded`, await settlementService.transitionStatus(req.auth!, req.params.id as string, action, remarks, getAuditMeta(req, res)));
    } catch (err) { next(err); }
  });
}

finalSettlementsRouter.post('/:id/payments', validate({ params: idParam, body: paymentSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Settlement payment recorded', await settlementService.recordPayment(req.auth!, req.params.id as string, validatedBody(res), getAuditMeta(req, res)));
  } catch (err) { next(err); }
});

finalSettlementsRouter.get('/:id/history', validate({ params: idParam }), async (req, res, next) => {
  try {
    const s = await settlementService.getSettlementById(req.auth!, req.params.id as string);
    sendSuccess(res, 200, 'Final settlement history retrieved', s.history);
  } catch (err) { next(err); }
});

finalSettlementsRouter.get('/:id/download', validate({ params: idParam }), async (req, res, next) => {
  try {
    const file = await settlementService.downloadSettlementPdf(req.auth!, req.params.id as string);
    setPrivateFileHeaders(res, file.mimeType, file.filename, file.buffer);
  } catch (err) { next(err); }
});

// Payment reversal (/final-settlement-payments/:id/reverse)
export const finalSettlementPaymentsRouter = Router();
finalSettlementPaymentsRouter.use(authenticate, requireOnboardedUser);

finalSettlementPaymentsRouter.post('/:id/reverse', validate({ params: idParam, body: z.object({ reason: z.string().trim().min(3).max(2000) }) }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Payment reversed', await settlementService.reversePayment(req.auth!, req.params.id as string, validatedBody<{ reason: string }>(res).reason, getAuditMeta(req, res)));
  } catch (err) { next(err); }
});

// Self-service (/me/final-settlement)
export const settlementSelfRouter = Router();
settlementSelfRouter.use(authenticate, requireOnboardedUser);

settlementSelfRouter.get('/final-settlement', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'My final settlement retrieved', await settlementService.getMySettlement(req.auth!));
  } catch (err) { next(err); }
});
