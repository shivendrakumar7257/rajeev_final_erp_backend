import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { getAuditMeta, getAuth, getParam, getValidatedBody, getValidatedQuery } from '../doctor.helpers.js';
import { doctorSpecialisationsService } from './doctor-specialisations.service.js';

const createSpecSchema = z.object({
  specializationCode: z.string().min(2).max(40),
  name: z.string().min(2).max(120),
  slug: z.string().max(120).optional(),
  description: z.string().max(1000).optional(),
  parentSpecializationId: z.string().uuid().optional(),
  websiteVisibility: z.boolean().optional(),
  displayOrder: z.number().int().min(0).optional(),
});

const updateSpecSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  slug: z.string().max(120).optional(),
  description: z.string().max(1000).optional(),
  parentSpecializationId: z.string().uuid().nullable().optional(),
  websiteVisibility: z.boolean().optional(),
  displayOrder: z.number().int().min(0).optional(),
});

export const doctorSpecialisationsRouter = Router();
doctorSpecialisationsRouter.use(authenticate, requireOnboardedUser);

doctorSpecialisationsRouter.post('/', validate({ body: createSpecSchema }), async (req, res, next) => {
  try {
    const data = await doctorSpecialisationsService.create(
      getAuth(req),
      getValidatedBody<z.infer<typeof createSpecSchema>>(req, res),
      getAuditMeta(req, res),
    );
    sendSuccess(res, 201, 'Specialisation created', data);
  } catch (err) {
    next(err);
  }
});

doctorSpecialisationsRouter.get(
  '/',
  validate({
    query: z.object({
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(50),
      search: z.string().max(100).optional(),
      includeArchived: z.coerce.boolean().optional(),
      websiteVisibility: z.coerce.boolean().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const result = await doctorSpecialisationsService.list(
        getAuth(req),
        getValidatedQuery(res),
      );
      sendSuccess(res, 200, 'Specialisations fetched', result);
    } catch (err) {
      next(err);
    }
  },
);

doctorSpecialisationsRouter.patch(
  '/:id',
  validate({ params: z.object({ id: z.string().uuid() }), body: updateSpecSchema }),
  async (req, res, next) => {
    try {
      const data = await doctorSpecialisationsService.update(
        getAuth(req),
        getParam(req, 'id'),
        getValidatedBody<z.infer<typeof updateSpecSchema>>(req, res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Specialisation updated', data);
    } catch (err) {
      next(err);
    }
  },
);

doctorSpecialisationsRouter.post(
  '/:id/archive',
  validate({ params: z.object({ id: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const data = await doctorSpecialisationsService.archive(
        getAuth(req),
        getParam(req, 'id'),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Specialisation archived', data);
    } catch (err) {
      next(err);
    }
  },
);

doctorSpecialisationsRouter.post(
  '/:id/restore',
  validate({ params: z.object({ id: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const data = await doctorSpecialisationsService.restore(
        getAuth(req),
        getParam(req, 'id'),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Specialisation restored', data);
    } catch (err) {
      next(err);
    }
  },
);

export const doctorSpecialisationsNestedRouter = Router();
doctorSpecialisationsNestedRouter.use(authenticate, requireOnboardedUser);

doctorSpecialisationsNestedRouter.put(
  '/:doctorId/specialisations',
  validate({
    params: z.object({ doctorId: z.string().uuid() }),
    body: z.object({
      specialisations: z
        .array(z.object({ specialisationId: z.string().uuid(), isPrimary: z.boolean() }))
        .max(20),
    }),
  }),
  async (req, res, next) => {
    try {
      const body = getValidatedBody<{ specialisations: Array<{ specialisationId: string; isPrimary: boolean }> }>(req, res);
      const assignments = await doctorSpecialisationsService.assignToDoctor(
        getAuth(req),
        getParam(req, 'doctorId'),
        body.specialisations,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Doctor specialisations updated', { specialisations: assignments });
    } catch (err) {
      next(err);
    }
  },
);
