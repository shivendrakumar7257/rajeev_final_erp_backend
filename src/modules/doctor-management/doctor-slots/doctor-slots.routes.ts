import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { doctorAccessService } from '../doctor-access/doctor-access.service.js';
import { isValidIsoCalendarDate } from '../doctor.constants.js';
import { getAuditMeta, getAuth, getParam, getValidatedBody, getValidatedQuery } from '../doctor.helpers.js';
import { doctorSlotsService } from './doctor-slots.service.js';

const isoDate = z.string().refine((v) => isValidIsoCalendarDate(v), 'Invalid YYYY-MM-DD date');

export const doctorSlotsRouter = Router();
doctorSlotsRouter.use(authenticate, requireOnboardedUser);

doctorSlotsRouter.post(
  '/generate',
  validate({
    body: z.object({
      doctorId: z.string().uuid(),
      branchId: z.string().uuid().optional(),
      fromDate: isoDate,
      toDate: isoDate,
      consultationTypeId: z.string().uuid().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const result = await doctorSlotsService.generateSlots(
        getAuth(req),
        getValidatedBody(req, res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Doctor slots generated', result);
    } catch (err) {
      next(err);
    }
  },
);

doctorSlotsRouter.post(
  '/hold',
  validate({
    body: z.object({
      slotId: z.string().uuid(),
      holdMinutes: z.number().int().min(1).max(60).optional(),
      holderRef: z.string().max(120).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      await doctorAccessService.assertCapability(auth, 'DOCTOR_SLOT_MANAGE', 'WRITE');
      const body = getValidatedBody<{ slotId: string; holdMinutes?: number; holderRef?: string }>(req, res);
      const hold = await doctorSlotsService.holdSlot(
        auth,
        body.slotId,
        { holdMinutes: body.holdMinutes, holderRef: body.holderRef },
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Slot held temporarily', hold);
    } catch (err) {
      next(err);
    }
  },
);

doctorSlotsRouter.post(
  '/release',
  validate({ body: z.object({ holdToken: z.string().min(8).max(128) }) }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      await doctorAccessService.assertCapability(auth, 'DOCTOR_SLOT_MANAGE', 'WRITE');
      const body = getValidatedBody<{ holdToken: string }>(req, res);
      const result = await doctorSlotsService.releaseSlotHold(auth, body.holdToken, getAuditMeta(req, res));
      sendSuccess(res, 200, 'Slot hold release processed', result);
    } catch (err) {
      next(err);
    }
  },
);

doctorSlotsRouter.get(
  '/',
  validate({
    query: z.object({
      doctorId: z.string().uuid().optional(),
      branchId: z.string().uuid().optional(),
      consultationTypeId: z.string().uuid().optional(),
      date: isoDate.optional(),
      fromDate: isoDate.optional(),
      toDate: isoDate.optional(),
      status: z.enum(['AVAILABLE', 'HELD', 'BOOKED', 'BLOCKED', 'EXPIRED', 'UNAVAILABLE']).optional(),
      onlyAvailable: z.coerce.boolean().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      await doctorAccessService.assertCapability(auth, 'DOCTOR_PROFILE_READ', 'READ');
      const slots = await doctorSlotsService.listSlots(auth.organizationId, getValidatedQuery(res));
      sendSuccess(res, 200, 'Doctor slots fetched', { slots });
    } catch (err) {
      next(err);
    }
  },
);

doctorSlotsRouter.post(
  '/:slotId/block',
  validate({ params: z.object({ slotId: z.string().uuid() }), body: z.object({ reason: z.string().max(500).optional() }) }),
  async (req, res, next) => {
    try {
      const body = getValidatedBody<{ reason?: string }>(req, res);
      const slot = await doctorSlotsService.blockOrUnblockSlot(
        getAuth(req),
        getParam(req, 'slotId'),
        true,
        body.reason,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Slot blocked', slot);
    } catch (err) {
      next(err);
    }
  },
);

doctorSlotsRouter.post(
  '/:slotId/unblock',
  validate({ params: z.object({ slotId: z.string().uuid() }), body: z.object({ reason: z.string().max(500).optional() }).optional() }),
  async (req, res, next) => {
    try {
      const body = (req.body ?? {}) as { reason?: string };
      const slot = await doctorSlotsService.blockOrUnblockSlot(
        getAuth(req),
        getParam(req, 'slotId'),
        false,
        body.reason,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Slot unblocked', slot);
    } catch (err) {
      next(err);
    }
  },
);

doctorSlotsRouter.get(
  '/:slotId/history',
  validate({ params: z.object({ slotId: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const history = await doctorSlotsService.getSlotHistory(getAuth(req), getParam(req, 'slotId'));
      sendSuccess(res, 200, 'Slot history fetched', { history });
    } catch (err) {
      next(err);
    }
  },
);
