import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { getAuditMeta, getAuth, getParam, getValidatedBody, getValidatedQuery } from '../doctor.helpers.js';
import { consultationTypesService } from './consultation-types.service.js';

const modeEnum = z.enum(['IN_CLINIC', 'ONLINE', 'VIDEO', 'PHONE', 'HOME_VISIT']);
const createSchema = z.object({
  consultationTypeCode: z.string().min(2).max(40),
  name: z.string().min(2).max(120),
  description: z.string().max(1000).optional(),
  consultationCategory: z.string().min(2).max(60),
  defaultDurationMinutes: z.number().int().min(5).max(240).optional(),
  allowedConsultationModes: z.array(modeEnum).min(1).optional(),
  requiresAppointment: z.boolean().optional(),
  requiresAdvancePayment: z.boolean().optional(),
  requiresExistingConsultation: z.boolean().optional(),
  requiresDoctorApproval: z.boolean().optional(),
  isWebsiteVisible: z.boolean().optional(),
});

export const consultationTypesRouter = Router();
consultationTypesRouter.use(authenticate, requireOnboardedUser);

consultationTypesRouter.post('/', validate({ body: createSchema }), async (req, res, next) => {
  try {
    const data = await consultationTypesService.create(
      getAuth(req),
      getValidatedBody<z.infer<typeof createSchema>>(req, res),
      getAuditMeta(req, res),
    );
    sendSuccess(res, 201, 'Consultation type created', data);
  } catch (err) {
    next(err);
  }
});

consultationTypesRouter.get(
  '/',
  validate({
    query: z.object({
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(50),
      search: z.string().max(100).optional(),
      includeArchived: z.coerce.boolean().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const result = await consultationTypesService.list(getAuth(req), getValidatedQuery(res));
      sendSuccess(res, 200, 'Consultation types fetched', result);
    } catch (err) {
      next(err);
    }
  },
);

consultationTypesRouter.patch(
  '/:id',
  validate({ params: z.object({ id: z.string().uuid() }), body: createSchema.omit({ consultationTypeCode: true }).partial() }),
  async (req, res, next) => {
    try {
      const data = await consultationTypesService.update(
        getAuth(req),
        getParam(req, 'id'),
        getValidatedBody(req, res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Consultation type updated', data);
    } catch (err) {
      next(err);
    }
  },
);

consultationTypesRouter.post('/:id/archive', validate({ params: z.object({ id: z.string().uuid() }) }), async (req, res, next) => {
  try {
    const data = await consultationTypesService.archive(getAuth(req), getParam(req, 'id'), getAuditMeta(req, res));
    sendSuccess(res, 200, 'Consultation type archived', data);
  } catch (err) {
    next(err);
  }
});

consultationTypesRouter.post('/:id/restore', validate({ params: z.object({ id: z.string().uuid() }) }), async (req, res, next) => {
  try {
    const data = await consultationTypesService.restore(getAuth(req), getParam(req, 'id'), getAuditMeta(req, res));
    sendSuccess(res, 200, 'Consultation type restored', data);
  } catch (err) {
    next(err);
  }
});
