import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { ISO_DATE_REGEX, UUID_REGEX } from '../hrms.constants.js';
import { getAuditMeta } from '../phase10/phase10.helpers.js';
import { validatedBody } from '../phase13/phase13.helpers.js';
import { grievanceService } from './grievance.service.js';

const uuid = z.string().regex(UUID_REGEX, 'Must be a valid UUID');
const isoDate = z.string().regex(ISO_DATE_REGEX, 'Must be YYYY-MM-DD');
const idParam = z.object({ id: uuid });

const submitGrievanceSchema = z.object({
  categoryId: uuid.optional(),
  subject: z.string().trim().min(3).max(200),
  description: z.string().trim().min(5).max(5000),
  priority: z.enum(['LOW', 'NORMAL', 'HIGH', 'CRITICAL']).optional(),
  isConfidential: z.boolean().optional(),
  accusedUserId: uuid.optional(),
  incidentDate: isoDate.optional(),
});

// Self-service (/me/grievances & /me/disciplinary-*)
export const grievancesSelfRouter = Router();
grievancesSelfRouter.use(authenticate, requireOnboardedUser);

grievancesSelfRouter.post('/grievances', validate({ body: submitGrievanceSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Grievance submitted', await grievanceService.submitMyGrievance(req.auth!, validatedBody(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

grievancesSelfRouter.get('/grievances', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'My grievances retrieved', await grievanceService.listMyGrievances(req.auth!));
  } catch (err) {
    next(err);
  }
});

grievancesSelfRouter.get('/grievances/:id', validate({ params: idParam }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Grievance retrieved', await grievanceService.getMyGrievanceById(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

grievancesSelfRouter.post('/grievances/:id/messages', validate({ params: idParam, body: z.object({ body: z.string().trim().min(1).max(3000) }) }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Message sent', await grievanceService.addMyGrievanceMessage(req.auth!, req.params.id as string, validatedBody<{ body: string }>(res).body, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

grievancesSelfRouter.post('/grievances/:id/reopen', validate({ params: idParam, body: z.object({ reason: z.string().trim().min(3).max(2000) }) }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Grievance reopened', await grievanceService.reopenMyGrievance(req.auth!, req.params.id as string, validatedBody<{ reason: string }>(res).reason, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

grievancesSelfRouter.get('/disciplinary-notices', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'My disciplinary notices retrieved', await grievanceService.getMyDisciplinaryNotices(req.auth!));
  } catch (err) {
    next(err);
  }
});

grievancesSelfRouter.post('/disciplinary-notices/:id/respond', validate({ params: idParam, body: z.object({ responseText: z.string().trim().min(5).max(5000) }) }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Explanation submitted', await grievanceService.respondToNotice(req.auth!, req.params.id as string, validatedBody<{ responseText: string }>(res).responseText, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

grievancesSelfRouter.post('/disciplinary-cases/:id/appeal', validate({ params: idParam, body: z.object({ appealReason: z.string().trim().min(5).max(4000) }) }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Appeal submitted', await grievanceService.appealCase(req.auth!, req.params.id as string, validatedBody<{ appealReason: string }>(res).appealReason, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

// HR Grievances (/grievances)
export const grievancesRouter = Router();
grievancesRouter.use(authenticate, requireOnboardedUser);

grievancesRouter.get('/', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Grievances retrieved', await grievanceService.listGrievances(req.auth!));
  } catch (err) {
    next(err);
  }
});

grievancesRouter.get('/:id', validate({ params: idParam }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Grievance retrieved', await grievanceService.getGrievanceById(req.auth!, req.params.id as string, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

grievancesRouter.post('/:id/assign', validate({ params: idParam, body: z.object({ officerId: uuid, notes: z.string().max(2000).optional() }) }), async (req, res, next) => {
  try {
    const b = validatedBody<{ officerId: string; notes?: string }>(res);
    sendSuccess(res, 200, 'Grievance assigned', await grievanceService.assignOfficer(req.auth!, req.params.id as string, b.officerId, b.notes, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

grievancesRouter.post('/:id/respond', validate({ params: idParam, body: z.object({ body: z.string().trim().min(1).max(3000), isInternal: z.boolean().optional() }) }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Response recorded', await grievanceService.respondGrievance(req.auth!, req.params.id as string, validatedBody(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

grievancesRouter.post('/:id/escalate', validate({ params: idParam, body: z.object({ remarks: z.string().trim().min(3).max(2000) }) }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Grievance escalated', await grievanceService.escalateGrievance(req.auth!, req.params.id as string, validatedBody<{ remarks: string }>(res).remarks, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

grievancesRouter.post('/:id/resolve', validate({ params: idParam, body: z.object({ summary: z.string().trim().min(3).max(4000), outcome: z.string().trim().min(2).max(200) }) }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Grievance resolved', await grievanceService.resolveGrievance(req.auth!, req.params.id as string, validatedBody(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

grievancesRouter.post('/:id/close', validate({ params: idParam, body: z.object({ remarks: z.string().max(2000).optional() }) }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Grievance closed', await grievanceService.closeGrievance(req.auth!, req.params.id as string, validatedBody<{ remarks?: string }>(res)?.remarks, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

// Disciplinary Cases (/disciplinary-cases)
export const disciplinaryRouter = Router();
disciplinaryRouter.use(authenticate, requireOnboardedUser);

disciplinaryRouter.post('/', validate({ body: z.object({ employeeProfileId: uuid, subject: z.string().trim().min(3).max(200), incidentDate: isoDate, description: z.string().trim().min(5).max(5000), severity: z.enum(['MINOR', 'MODERATE', 'MAJOR', 'SEVERE']).optional() }) }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Disciplinary case created', await grievanceService.createDisciplinaryCase(req.auth!, validatedBody(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

disciplinaryRouter.get('/', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Disciplinary cases retrieved', await grievanceService.listDisciplinaryCases(req.auth!));
  } catch (err) {
    next(err);
  }
});

disciplinaryRouter.get('/:id', validate({ params: idParam }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Disciplinary case retrieved', await grievanceService.getDisciplinaryCaseById(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

disciplinaryRouter.post('/:id/notices', validate({ params: idParam, body: z.object({ noticeType: z.string().trim().min(2).max(60), subject: z.string().trim().min(3).max(200), body: z.string().trim().min(5).max(5000), responseDueDate: isoDate.optional() }) }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Disciplinary notice issued', await grievanceService.issueNotice(req.auth!, req.params.id as string, validatedBody(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

disciplinaryRouter.post('/:id/hearings', validate({ params: idParam, body: z.object({ scheduledAt: z.string().datetime(), location: z.string().max(200).optional(), panelNotes: z.string().max(3000).optional(), minutes: z.string().max(5000).optional() }) }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Hearing recorded', await grievanceService.recordHearing(req.auth!, req.params.id as string, validatedBody(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

disciplinaryRouter.post('/:id/decision', validate({ params: idParam, body: z.object({ decisionType: z.string().trim().min(2).max(80), summary: z.string().trim().min(3).max(4000) }) }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Decision recorded', await grievanceService.recordDecision(req.auth!, req.params.id as string, validatedBody(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

disciplinaryRouter.post('/:id/close', validate({ params: idParam }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Disciplinary case closed', await grievanceService.closeCase(req.auth!, req.params.id as string, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});
