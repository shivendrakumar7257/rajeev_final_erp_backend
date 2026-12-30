import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { doctorAccessService } from '../doctor-access/doctor-access.service.js';
import { isValidIsoCalendarDate } from '../doctor.constants.js';
import { getAuditMeta, getAuth, getParam, getValidatedBody, getValidatedQuery } from '../doctor.helpers.js';
import { consultationFeesService } from './consultation-fees.service.js';

const isoDate = z.string().refine((v) => isValidIsoCalendarDate(v), 'Invalid YYYY-MM-DD date');
const modeEnum = z.enum(['IN_CLINIC', 'ONLINE', 'VIDEO', 'PHONE', 'HOME_VISIT']);
const advEnum = z.enum(['NO_ADVANCE', 'FULL_PAYMENT', 'FIXED_ADVANCE', 'PERCENTAGE_ADVANCE']);
const money = z.union([z.string().regex(/^\d+(\.\d{1,2})?$/), z.number().nonnegative()]);

const createFeeSchema = z.object({
  doctorId: z.string().uuid(),
  branchId: z.string().uuid(),
  consultationTypeId: z.string().uuid(),
  consultationMode: modeEnum,
  consultationFee: money,
  currency: z.string().length(3).optional(),
  durationMinutes: z.number().int().min(5).max(240).optional(),
  bufferBeforeMinutes: z.number().int().min(0).max(120).optional(),
  bufferAfterMinutes: z.number().int().min(0).max(120).optional(),
  advancePaymentType: advEnum.optional(),
  advancePaymentAmount: money.optional(),
  followUpValidityDays: z.number().int().min(0).max(365).optional(),
  freeFollowUpCount: z.number().int().min(0).max(20).optional(),
  discountedFollowUpFee: money.optional(),
  effectiveFrom: isoDate,
  effectiveTo: isoDate.optional(),
});

export const consultationFeesRouter = Router();
consultationFeesRouter.use(authenticate, requireOnboardedUser);

consultationFeesRouter.post('/', validate({ body: createFeeSchema }), async (req, res, next) => {
  try {
    const data = await consultationFeesService.createFee(
      getAuth(req),
      getValidatedBody<z.infer<typeof createFeeSchema>>(req, res),
      getAuditMeta(req, res),
    );
    sendSuccess(res, 201, 'Consultation fee created', data);
  } catch (err) {
    next(err);
  }
});

consultationFeesRouter.post(
  '/:feeId/versions',
  validate({
    params: z.object({ feeId: z.string().uuid() }),
    body: z.object({
      consultationFee: money,
      advancePaymentType: advEnum.optional(),
      advancePaymentAmount: money.optional(),
      followUpValidityDays: z.number().int().min(0).max(365).optional(),
      freeFollowUpCount: z.number().int().min(0).max(20).optional(),
      discountedFollowUpFee: money.nullable().optional(),
      durationMinutes: z.number().int().min(5).max(240).optional(),
      effectiveFrom: isoDate,
    }),
  }),
  async (req, res, next) => {
    try {
      const data = await consultationFeesService.createNewFeeVersion(
        getAuth(req),
        getParam(req, 'feeId'),
        getValidatedBody(req, res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Consultation fee version created', data);
    } catch (err) {
      next(err);
    }
  },
);

consultationFeesRouter.get(
  '/resolve',
  validate({
    query: z.object({
      doctorId: z.string().uuid(),
      branchId: z.string().uuid(),
      consultationTypeId: z.string().uuid(),
      consultationMode: modeEnum,
      asOfDate: isoDate.optional(),
      patientId: z.string().uuid().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const q = getValidatedQuery<{
        doctorId: string;
        branchId: string;
        consultationTypeId: string;
        consultationMode: 'IN_CLINIC' | 'ONLINE' | 'VIDEO' | 'PHONE' | 'HOME_VISIT';
        asOfDate?: string;
        patientId?: string;
      }>(res);
      await doctorAccessService.assertCapability(auth, 'DOCTOR_PROFILE_READ', 'READ', q.branchId);
      const resolved = await consultationFeesService.resolveApplicableFee(auth.organizationId, q);
      sendSuccess(res, 200, 'Applicable consultation fee resolved', resolved);
    } catch (err) {
      next(err);
    }
  },
);

consultationFeesRouter.get(
  '/',
  validate({
    query: z.object({
      doctorId: z.string().uuid().optional(),
      branchId: z.string().uuid().optional(),
      consultationTypeId: z.string().uuid().optional(),
      includeHistory: z.coerce.boolean().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const fees = await consultationFeesService.listFees(getAuth(req), getValidatedQuery(res));
      sendSuccess(res, 200, 'Consultation fees fetched', { fees });
    } catch (err) {
      next(err);
    }
  },
);

export const doctorFeesNestedRouter = Router();
doctorFeesNestedRouter.use(authenticate, requireOnboardedUser);
doctorFeesNestedRouter.get(
  '/:doctorId/fees',
  validate({ params: z.object({ doctorId: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const fees = await consultationFeesService.listFees(getAuth(req), {
        doctorId: getParam(req, 'doctorId'),
        includeHistory: true,
      });
      sendSuccess(res, 200, 'Doctor fees fetched', { fees });
    } catch (err) {
      next(err);
    }
  },
);
