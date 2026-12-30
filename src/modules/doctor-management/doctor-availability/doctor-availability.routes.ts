import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { doctorAccessService } from '../doctor-access/doctor-access.service.js';
import { isValidIsoCalendarDate } from '../doctor.constants.js';
import { getAuditMeta, getAuth, getParam, getValidatedBody, getValidatedQuery } from '../doctor.helpers.js';
import { doctorAvailabilityService } from './doctor-availability.service.js';

const isoDate = z.string().refine((v) => isValidIsoCalendarDate(v), 'Invalid YYYY-MM-DD date');

export const doctorAvailabilityRouter = Router();
doctorAvailabilityRouter.use(authenticate, requireOnboardedUser);

doctorAvailabilityRouter.post(
  '/blocks',
  validate({
    body: z.object({
      doctorId: z.string().uuid(),
      branchId: z.string().uuid().optional(),
      blockType: z.enum(['MANUAL', 'EMERGENCY']),
      startAt: z.string().datetime(),
      endAt: z.string().datetime(),
      reason: z.string().min(2).max(500),
    }),
  }),
  async (req, res, next) => {
    try {
      const result = await doctorAvailabilityService.createBlock(
        getAuth(req),
        getValidatedBody(req, res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Doctor availability blocked', result);
    } catch (err) {
      next(err);
    }
  },
);

doctorAvailabilityRouter.post(
  '/blocks/:blockId/unblock',
  validate({ params: z.object({ blockId: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const block = await doctorAvailabilityService.unblock(
        getAuth(req),
        getParam(req, 'blockId'),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Doctor availability unblocked', block);
    } catch (err) {
      next(err);
    }
  },
);

doctorAvailabilityRouter.get(
  '/blocks',
  validate({
    query: z.object({
      doctorId: z.string().uuid(),
      fromDate: isoDate.optional(),
      toDate: isoDate.optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const blocks = await doctorAvailabilityService.listBlocks(getAuth(req), getValidatedQuery(res));
      sendSuccess(res, 200, 'Availability blocks fetched', { blocks });
    } catch (err) {
      next(err);
    }
  },
);

doctorAvailabilityRouter.get(
  '/hrms-constraints',
  validate({
    query: z.object({
      doctorId: z.string().uuid(),
      branchId: z.string().uuid().optional(),
      fromDate: isoDate,
      toDate: isoDate,
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const q = getValidatedQuery<{ doctorId: string; branchId?: string; fromDate: string; toDate: string }>(res);
      await doctorAccessService.assertCapability(auth, 'DOCTOR_PROFILE_READ', 'READ', q.branchId);
      const data = await doctorAvailabilityService.getHrmsConstraintsForDoctor(
        auth.organizationId,
        q.doctorId,
        q.fromDate,
        q.toDate,
        q.branchId,
      );
      sendSuccess(res, 200, 'HRMS availability constraints fetched', data);
    } catch (err) {
      next(err);
    }
  },
);

doctorAvailabilityRouter.post(
  '/sync-leaves',
  validate({ body: z.object({ fromDate: isoDate, toDate: isoDate }) }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      await doctorAccessService.assertCapability(auth, 'DOCTOR_AVAILABILITY_MANAGE', 'WRITE');
      const body = getValidatedBody<{ fromDate: string; toDate: string }>(req, res);
      const result = await doctorAvailabilityService.syncApprovedLeavesForOrganization(
        auth.organizationId,
        auth.userId,
        body.fromDate,
        body.toDate,
      );
      sendSuccess(res, 200, 'HRMS leaves synchronized with doctor availability', result);
    } catch (err) {
      next(err);
    }
  },
);
