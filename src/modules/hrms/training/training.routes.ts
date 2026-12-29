import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { ISO_DATE_REGEX, UUID_REGEX } from '../hrms.constants.js';
import { getAuditMeta } from '../phase10/phase10.helpers.js';
import { setPrivateFileHeaders, validatedBody } from '../phase13/phase13.helpers.js';
import { trainingService } from './training.service.js';

const uuid = z.string().regex(UUID_REGEX, 'Must be a valid UUID');
const isoDate = z.string().regex(ISO_DATE_REGEX, 'Must be YYYY-MM-DD');
const idParam = z.object({ id: uuid });

const createCatSchema = z.object({
  categoryCode: z.string().trim().min(2).max(40),
  categoryName: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1000).optional(),
});

const createTrainingSchema = z.object({
  title: z.string().trim().min(2).max(200),
  description: z.string().trim().max(4000).optional(),
  categoryId: uuid,
  trainerName: z.string().trim().min(2).max(150),
  isExternalTrainer: z.boolean().optional(),
  startDate: isoDate,
  endDate: isoDate,
  location: z.string().trim().max(200).optional(),
  meetingLink: z.string().trim().url().optional(),
  applicableBranchIds: z.array(uuid).optional(),
  applicableDepartmentIds: z.array(uuid).optional(),
  maxSeats: z.number().int().min(1).max(2000),
  isMandatory: z.boolean().optional(),
  passingScore: z.number().min(0).max(100).optional(),
  certificateValidityDays: z.number().int().min(1).max(3650).optional(),
});

const updateTrainingSchema = z.object({
  title: z.string().trim().min(2).max(200).optional(),
  description: z.string().trim().max(4000).optional(),
  trainerName: z.string().trim().min(2).max(150).optional(),
  maxSeats: z.number().int().min(1).max(2000).optional(),
  status: z.enum(['DRAFT', 'SCHEDULED', 'ONGOING', 'COMPLETED', 'CANCELLED']).optional(),
  location: z.string().trim().max(200).optional(),
  meetingLink: z.string().trim().url().optional(),
});

export const trainingCategoriesRouter = Router();
trainingCategoriesRouter.use(authenticate, requireOnboardedUser);
trainingCategoriesRouter.post('/', validate({ body: createCatSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Training category created', await trainingService.createCategory(req.auth!, validatedBody(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});
trainingCategoriesRouter.get('/', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Training categories retrieved', await trainingService.listCategories(req.auth!));
  } catch (err) {
    next(err);
  }
});

export const trainingsRouter = Router();
trainingsRouter.use(authenticate, requireOnboardedUser);

trainingsRouter.get('/calendar', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Training calendar retrieved', await trainingService.getCalendar(req.auth!));
  } catch (err) {
    next(err);
  }
});

trainingsRouter.get('/reports', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Training report retrieved', await trainingService.getReports(req.auth!));
  } catch (err) {
    next(err);
  }
});

trainingsRouter.post('/', validate({ body: createTrainingSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Training created', await trainingService.createProgram(req.auth!, validatedBody(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

trainingsRouter.get('/', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Trainings retrieved', await trainingService.listPrograms(req.auth!));
  } catch (err) {
    next(err);
  }
});

trainingsRouter.get('/:id', validate({ params: idParam }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Training retrieved', await trainingService.getProgramById(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

trainingsRouter.patch('/:id', validate({ params: idParam, body: updateTrainingSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Training updated', await trainingService.updateProgram(req.auth!, req.params.id as string, validatedBody(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

trainingsRouter.post('/:id/enroll', validate({ params: idParam, body: z.object({ employeeProfileId: uuid }) }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Employee enrolled', await trainingService.enrollEmployee(req.auth!, req.params.id as string, validatedBody<{ employeeProfileId: string }>(res).employeeProfileId, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

trainingsRouter.post('/:id/bulk-enroll', validate({ params: idParam, body: z.object({ employeeProfileIds: z.array(uuid).min(1).max(200) }) }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Bulk enrollment processed', await trainingService.bulkEnroll(req.auth!, req.params.id as string, validatedBody<{ employeeProfileIds: string[] }>(res).employeeProfileIds, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

trainingsRouter.post('/:id/attendance', validate({ params: idParam, body: z.object({ entries: z.array(z.object({ employeeProfileId: uuid, status: z.enum(['PRESENT', 'ABSENT', 'EXCUSED']), attendanceDate: isoDate.optional() })).min(1) }) }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Training attendance recorded', await trainingService.recordAttendance(req.auth!, req.params.id as string, validatedBody<{ entries: Array<{ employeeProfileId: string; status: 'PRESENT' | 'ABSENT' | 'EXCUSED'; attendanceDate?: string }> }>(res).entries, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

trainingsRouter.post('/:id/results', validate({ params: idParam, body: z.object({ entries: z.array(z.object({ employeeProfileId: uuid, score: z.number().min(0).max(100).optional(), passed: z.boolean(), remarks: z.string().max(1000).optional() })).min(1) }) }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Training results recorded', await trainingService.recordResults(req.auth!, req.params.id as string, validatedBody<{ entries: Array<{ employeeProfileId: string; score?: number; passed: boolean; remarks?: string }> }>(res).entries, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

trainingsRouter.post('/:id/certificates', validate({ params: idParam, body: z.object({ employeeProfileIds: z.array(uuid).optional() }) }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Certificates issued', await trainingService.issueCertificates(req.auth!, req.params.id as string, validatedBody<{ employeeProfileIds?: string[] }>(res)?.employeeProfileIds, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

// Self-service
export const trainingsSelfRouter = Router();
trainingsSelfRouter.use(authenticate, requireOnboardedUser);

trainingsSelfRouter.get('/trainings', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'My trainings retrieved', await trainingService.getMyTrainings(req.auth!));
  } catch (err) {
    next(err);
  }
});

trainingsSelfRouter.post('/trainings/:id/enroll', validate({ params: idParam }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Enrolled in training', await trainingService.selfEnroll(req.auth!, req.params.id as string, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

trainingsSelfRouter.post('/trainings/:id/feedback', validate({ params: idParam, body: z.object({ rating: z.number().int().min(1).max(5), comments: z.string().max(2000).optional() }) }), async (req, res, next) => {
  try {
    const b = validatedBody<{ rating: number; comments?: string }>(res);
    sendSuccess(res, 201, 'Feedback submitted', await trainingService.submitFeedback(req.auth!, req.params.id as string, b.rating, b.comments, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

trainingsSelfRouter.get('/trainings/:id/certificate', validate({ params: idParam }), async (req, res, next) => {
  try {
    const file = await trainingService.downloadMyCertificate(req.auth!, req.params.id as string);
    setPrivateFileHeaders(res, file.mimeType, file.filename, file.buffer);
  } catch (err) {
    next(err);
  }
});
