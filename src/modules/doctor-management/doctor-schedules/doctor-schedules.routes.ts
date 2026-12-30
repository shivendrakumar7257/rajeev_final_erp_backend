import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { isValidIanaTimezone, isValidIsoCalendarDate, TIME_HHMM_REGEX } from '../doctor.constants.js';
import { getAuditMeta, getAuth, getParam, getValidatedBody, getValidatedQuery } from '../doctor.helpers.js';
import { doctorSchedulesService } from './doctor-schedules.service.js';

const isoDate = z.string().refine((v) => isValidIsoCalendarDate(v), 'Invalid YYYY-MM-DD date');
const hhmm = z.string().regex(TIME_HHMM_REGEX, 'Expected HH:mm 24-hour format');
const weekday = z.enum(['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY']);
const modeEnum = z.enum(['IN_CLINIC', 'ONLINE', 'VIDEO', 'PHONE', 'HOME_VISIT']);

const createScheduleSchema = z.object({
  doctorId: z.string().uuid(),
  branchId: z.string().uuid(),
  consultationTypeId: z.string().uuid().optional(),
  consultationModes: z.array(modeEnum).min(1).optional(),
  title: z.string().max(120).optional(),
  isRecurring: z.boolean().optional(),
  dayOfWeek: weekday.optional(),
  scheduleDate: isoDate.optional(),
  startTime: hhmm,
  endTime: hhmm,
  timezone: z.string().refine((tz) => isValidIanaTimezone(tz), 'Invalid timezone').optional(),
  slotDurationMinutes: z.number().int().min(5).max(240).optional(),
  bufferMinutes: z.number().int().min(0).max(120).optional(),
  maxPatients: z.number().int().min(1).max(20).optional(),
  walkInLimit: z.number().int().min(0).max(20).optional(),
  onlineBookingLimit: z.number().int().min(0).max(20).optional(),
  advanceBookingDays: z.number().int().min(1).max(365).optional(),
  minimumBookingNoticeMinutes: z.number().int().min(0).max(1440).optional(),
  effectiveFrom: isoDate,
  effectiveTo: isoDate.optional(),
  breaks: z.array(z.object({ label: z.string().min(1).max(80), startTime: hhmm, endTime: hhmm })).max(10).optional(),
});

export const doctorSchedulesRouter = Router();
doctorSchedulesRouter.use(authenticate, requireOnboardedUser);

doctorSchedulesRouter.post('/', validate({ body: createScheduleSchema }), async (req, res, next) => {
  try {
    const data = await doctorSchedulesService.createSchedule(
      getAuth(req),
      getValidatedBody<z.infer<typeof createScheduleSchema>>(req, res),
      getAuditMeta(req, res),
    );
    sendSuccess(res, 201, 'Doctor schedule created', data);
  } catch (err) {
    next(err);
  }
});

doctorSchedulesRouter.get(
  '/',
  validate({
    query: z.object({
      doctorId: z.string().uuid().optional(),
      branchId: z.string().uuid().optional(),
      status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).optional(),
      dayOfWeek: weekday.optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const schedules = await doctorSchedulesService.listSchedules(getAuth(req), getValidatedQuery(res));
      sendSuccess(res, 200, 'Doctor schedules fetched', { schedules });
    } catch (err) {
      next(err);
    }
  },
);

doctorSchedulesRouter.post(
  '/:scheduleId/publish',
  validate({ params: z.object({ scheduleId: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const data = await doctorSchedulesService.publishSchedule(
        getAuth(req),
        getParam(req, 'scheduleId'),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Doctor schedule published', data);
    } catch (err) {
      next(err);
    }
  },
);

doctorSchedulesRouter.post(
  '/:scheduleId/exceptions',
  validate({
    params: z.object({ scheduleId: z.string().uuid() }),
    body: z.object({
      exceptionType: z.enum(['BLOCKED_DATE', 'EMERGENCY_UNAVAILABLE', 'SPECIAL_WORKING_DAY', 'CUSTOM_HOURS']),
      exceptionDate: isoDate,
      startTime: hhmm.optional(),
      endTime: hhmm.optional(),
      reason: z.string().max(500).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const data = await doctorSchedulesService.addException(
        getAuth(req),
        getParam(req, 'scheduleId'),
        getValidatedBody(req, res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Schedule exception created', data);
    } catch (err) {
      next(err);
    }
  },
);

doctorSchedulesRouter.post(
  '/:scheduleId/archive',
  validate({ params: z.object({ scheduleId: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const data = await doctorSchedulesService.archiveSchedule(
        getAuth(req),
        getParam(req, 'scheduleId'),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Doctor schedule archived', data);
    } catch (err) {
      next(err);
    }
  },
);

export const doctorSchedulesNestedRouter = Router();
doctorSchedulesNestedRouter.use(authenticate, requireOnboardedUser);
doctorSchedulesNestedRouter.get(
  '/:doctorId/schedules',
  validate({ params: z.object({ doctorId: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const schedules = await doctorSchedulesService.listSchedules(getAuth(req), {
        doctorId: getParam(req, 'doctorId'),
      });
      sendSuccess(res, 200, 'Doctor schedules fetched', { schedules });
    } catch (err) {
      next(err);
    }
  },
);
