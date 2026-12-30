import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { isValidIsoCalendarDate } from '../doctor.constants.js';
import { getAuditMeta, getAuth, getParam, getValidatedBody, getValidatedQuery } from '../doctor.helpers.js';
import { doctorQueueService } from './doctor-queue.service.js';

const isoDate = z.string().refine((v) => isValidIsoCalendarDate(v), 'Invalid YYYY-MM-DD date');

export const doctorQueueRouter = Router();
doctorQueueRouter.use(authenticate, requireOnboardedUser);

doctorQueueRouter.get(
  '/',
  validate({
    query: z.object({
      doctorId: z.string().uuid().optional(),
      branchId: z.string().uuid().optional(),
      queueDate: isoDate.optional(),
      status: z.enum(['WAITING', 'CALLED', 'IN_CONSULTATION', 'ON_HOLD', 'SKIPPED', 'COMPLETED', 'CANCELLED']).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const queue = await doctorQueueService.listQueue(getAuth(req), getValidatedQuery(res));
      sendSuccess(res, 200, 'Doctor queue fetched', { queue });
    } catch (err) {
      next(err);
    }
  },
);

doctorQueueRouter.post(
  '/enqueue',
  validate({
    body: z.object({
      branchId: z.string().uuid(),
      doctorId: z.string().uuid(),
      appointmentRefId: z.string().min(2).max(120),
      tokenNumberSnapshot: z.string().max(40).optional(),
      patientRefId: z.string().min(2).max(120),
      patientUhidSnapshot: z.string().max(60).optional(),
      queueDate: isoDate.optional(),
      priority: z.number().int().min(0).max(10).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const entry = await doctorQueueService.enqueueFromAppointment(
        getAuth(req),
        getValidatedBody(req, res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Appointment enqueued for doctor', entry);
    } catch (err) {
      next(err);
    }
  },
);

for (const [suffix, targetStatus, msg] of [
  ['call', 'CALLED', 'Patient called'],
  ['hold', 'ON_HOLD', 'Patient placed on hold'],
  ['skip', 'SKIPPED', 'Patient skipped'],
  ['start', 'IN_CONSULTATION', 'Consultation started'],
  ['complete', 'COMPLETED', 'Consultation completed'],
  ['return-waiting', 'WAITING', 'Patient returned to waiting queue'],
] as const) {
  doctorQueueRouter.post(
    `/:entryId/${suffix}`,
    validate({
      params: z.object({ entryId: z.string().uuid() }),
      body: z.object({ notes: z.string().max(500).optional() }).optional(),
    }),
    async (req, res, next) => {
      try {
        const body = (req.body ?? {}) as { notes?: string };
        const entry = await doctorQueueService.transition(
          getAuth(req),
          getParam(req, 'entryId'),
          targetStatus,
          body.notes,
          getAuditMeta(req, res),
        );
        sendSuccess(res, 200, msg, entry);
      } catch (err) {
        next(err);
      }
    },
  );
}

doctorQueueRouter.post(
  '/:entryId/refer',
  validate({
    params: z.object({ entryId: z.string().uuid() }),
    body: z.object({ targetDoctorId: z.string().uuid(), reason: z.string().min(2).max(500) }),
  }),
  async (req, res, next) => {
    try {
      const body = getValidatedBody<{ targetDoctorId: string; reason: string }>(req, res);
      const entry = await doctorQueueService.referToDoctor(
        getAuth(req),
        getParam(req, 'entryId'),
        body.targetDoctorId,
        body.reason,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Patient referred to doctor', entry);
    } catch (err) {
      next(err);
    }
  },
);
