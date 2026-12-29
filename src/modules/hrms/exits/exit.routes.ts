import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { ISO_DATE_REGEX, UUID_REGEX } from '../hrms.constants.js';
import { getAuditMeta } from '../phase10/phase10.helpers.js';
import { validatedBody } from '../phase13/phase13.helpers.js';
import { exitService } from './exit.service.js';

const uuid = z.string().regex(UUID_REGEX, 'Must be a valid UUID');
const isoDate = z.string().regex(ISO_DATE_REGEX, 'Must be YYYY-MM-DD');
const idParam = z.object({ id: uuid });
const itemParam = z.object({ id: uuid, itemId: uuid });

const createResigSchema = z.object({
  resignationDate: isoDate.optional(),
  preferredLwd: isoDate,
  reason: z.string().trim().min(5).max(3000),
  remarks: z.string().trim().max(2000).optional(),
  handoverDetails: z.string().trim().max(3000).optional(),
  noticeDays: z.number().int().min(0).max(365).optional(),
});

// Self-service (/me/resignations)
export const resignationsSelfRouter = Router();
resignationsSelfRouter.use(authenticate, requireOnboardedUser);

resignationsSelfRouter.post('/resignations', validate({ body: createResigSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Resignation draft created', await exitService.createResignation(req.auth!, validatedBody(res), getAuditMeta(req, res)));
  } catch (err) { next(err); }
});
resignationsSelfRouter.get('/resignations', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'My resignations retrieved', await exitService.listMyResignations(req.auth!));
  } catch (err) { next(err); }
});
resignationsSelfRouter.get('/resignations/:id', validate({ params: idParam }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Resignation retrieved', await exitService.getMyResignationById(req.auth!, req.params.id as string));
  } catch (err) { next(err); }
});
resignationsSelfRouter.post('/resignations/:id/submit', validate({ params: idParam }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Resignation submitted', await exitService.submitResignation(req.auth!, req.params.id as string, getAuditMeta(req, res)));
  } catch (err) { next(err); }
});
resignationsSelfRouter.post('/resignations/:id/withdraw', validate({ params: idParam }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Resignation withdrawn', await exitService.withdrawResignation(req.auth!, req.params.id as string, getAuditMeta(req, res)));
  } catch (err) { next(err); }
});

// HR Resignations (/resignations)
export const resignationsRouter = Router();
resignationsRouter.use(authenticate, requireOnboardedUser);

resignationsRouter.get('/', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Resignations retrieved', await exitService.listResignations(req.auth!));
  } catch (err) { next(err); }
});
resignationsRouter.get('/:id', validate({ params: idParam }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Resignation retrieved', await exitService.getResignationById(req.auth!, req.params.id as string));
  } catch (err) { next(err); }
});
resignationsRouter.post('/:id/approve', validate({ params: idParam, body: z.object({ remarks: z.string().max(2000).optional() }) }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Resignation approved', await exitService.approveResignation(req.auth!, req.params.id as string, validatedBody<{ remarks?: string }>(res)?.remarks, getAuditMeta(req, res)));
  } catch (err) { next(err); }
});
resignationsRouter.post('/:id/reject', validate({ params: idParam, body: z.object({ reason: z.string().trim().min(3).max(2000) }) }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Resignation rejected', await exitService.rejectResignation(req.auth!, req.params.id as string, validatedBody<{ reason: string }>(res).reason, getAuditMeta(req, res)));
  } catch (err) { next(err); }
});
resignationsRouter.post('/:id/adjust-notice', validate({ params: idParam, body: z.object({ newDays: z.number().int().min(0).max(365).optional(), newLwd: isoDate.optional(), reason: z.string().trim().min(3).max(2000) }) }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Notice period adjusted', await exitService.adjustOrWaiveNotice(req.auth!, req.params.id as string, 'ADJUST', validatedBody(res), getAuditMeta(req, res)));
  } catch (err) { next(err); }
});
resignationsRouter.post('/:id/waive-notice', validate({ params: idParam, body: z.object({ newLwd: isoDate.optional(), reason: z.string().trim().min(3).max(2000) }) }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Notice period waived', await exitService.adjustOrWaiveNotice(req.auth!, req.params.id as string, 'WAIVE', validatedBody(res), getAuditMeta(req, res)));
  } catch (err) { next(err); }
});

// Exits (/exits)
export const exitsRouter = Router();
exitsRouter.use(authenticate, requireOnboardedUser);

exitsRouter.post('/:id/start-clearance', validate({ params: idParam }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Exit clearance started', await exitService.startClearance(req.auth!, req.params.id as string, getAuditMeta(req, res)));
  } catch (err) { next(err); }
});
exitsRouter.get('/:id/clearance', validate({ params: idParam }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Exit clearance retrieved', await exitService.getClearance(req.auth!, req.params.id as string));
  } catch (err) { next(err); }
});
exitsRouter.post('/:id/clearance/:itemId/approve', validate({ params: itemParam, body: z.object({ remarks: z.string().max(2000).optional() }) }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Clearance item approved', await exitService.decideClearanceItem(req.auth!, req.params.id as string, req.params.itemId as string, 'APPROVED', validatedBody<{ remarks?: string }>(res)?.remarks, getAuditMeta(req, res)));
  } catch (err) { next(err); }
});
exitsRouter.post('/:id/clearance/:itemId/reject', validate({ params: itemParam, body: z.object({ remarks: z.string().trim().min(3).max(2000) }) }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Clearance item rejected', await exitService.decideClearanceItem(req.auth!, req.params.id as string, req.params.itemId as string, 'REJECTED', validatedBody<{ remarks: string }>(res).remarks, getAuditMeta(req, res)));
  } catch (err) { next(err); }
});
exitsRouter.post('/:id/interview', validate({ params: idParam, body: z.object({ interviewDate: isoDate.optional(), reasonCategory: z.string().max(100).optional(), feedbackSummary: z.string().trim().min(3).max(4000), wouldRejoin: z.boolean().optional() }) }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Exit interview recorded', await exitService.recordExitInterview(req.auth!, req.params.id as string, validatedBody(res), getAuditMeta(req, res)));
  } catch (err) { next(err); }
});
exitsRouter.post('/:id/complete', validate({ params: idParam }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Employee exit completed and access revoked', await exitService.completeExit(req.auth!, req.params.id as string, getAuditMeta(req, res)));
  } catch (err) { next(err); }
});
exitsRouter.post('/:id/experience-letter', validate({ params: idParam }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Experience letter generated', await exitService.generateExitLetter(req.auth!, req.params.id as string, 'EXPERIENCE_LETTER', getAuditMeta(req, res)));
  } catch (err) { next(err); }
});
exitsRouter.post('/:id/relieving-letter', validate({ params: idParam }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Relieving letter generated', await exitService.generateExitLetter(req.auth!, req.params.id as string, 'RELIEVING_LETTER', getAuditMeta(req, res)));
  } catch (err) { next(err); }
});
exitsRouter.get('/:id/history', validate({ params: idParam }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Exit history retrieved', await exitService.getExitHistory(req.auth!, req.params.id as string));
  } catch (err) { next(err); }
});
