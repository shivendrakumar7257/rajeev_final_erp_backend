import type { AppointmentBookingSource, AppointmentCapability, AppointmentStatus, AppointmentWaitlistStatus } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/database.js';
import { authenticate } from '../../middlewares/authenticate.js';
import { validate } from '../../middlewares/validate.js';
import { ApiError } from '../../utils/apiError.js';
import { sendSuccess } from '../../utils/response.js';
import { requireOnboardedUser } from '../access/authorization.service.js';
import { getAuditMeta, getAuth, getParam, getValidatedBody, getValidatedQuery } from '../doctor-management/doctor.helpers.js';
import { doctorSlotsService } from '../doctor-management/doctor-slots/doctor-slots.service.js';
import { appointmentAccessService } from './appointment-access.service.js';
import { generateTokenPdf } from './appointment-pdf.service.js';
import { appointmentQueueService } from './appointment-queue.service.js';
import { appointmentReportsService } from './appointment-reports.service.js';
import { appointmentWaitlistService } from './appointment-waitlist.service.js';
import {
  ALL_APPOINTMENT_CAPABILITIES,
  formatDateOnly,
  isValidIsoCalendarDate,
  parseIsoDateOnly,
} from './appointment.constants.js';
import { appointmentsService } from './appointments.service.js';

const isoDate = z.string().refine((v) => isValidIsoCalendarDate(v), 'Invalid YYYY-MM-DD date');
const capEnum = z.enum(ALL_APPOINTMENT_CAPABILITIES as unknown as [AppointmentCapability, ...AppointmentCapability[]]);

export function mountAppointmentRoutes(apiRouter: Router): void {
  const apptRouter = Router();
  apptRouter.use(authenticate, requireOnboardedUser);

  // Configuration & Grants (static routes BEFORE /:id!)
  apptRouter.get('/configuration', async (req, res, next) => {
    try {
      const config = await appointmentAccessService.getConfiguration(getAuth(req).organizationId);
      sendSuccess(res, 200, 'Appointment configuration fetched', { configured: Boolean(config), configuration: config });
    } catch (err) {
      next(err);
    }
  });

  apptRouter.put(
    '/configuration',
    validate({
      body: z.object({
        erpModuleId: z.string().uuid(),
        defaultTimezone: z.string().min(2).max(80).optional(),
        appointmentNumberPrefix: z.string().min(2).max(12).optional(),
        slotHoldDurationMinutes: z.number().int().min(1).max(60).optional(),
        advanceBookingDays: z.number().int().min(1).max(365).optional(),
        sameDayBookingAllowed: z.boolean().optional(),
        minBookingNoticeMinutes: z.number().int().min(0).max(1440).optional(),
        bookingCutoffMinutes: z.number().int().min(0).max(1440).optional(),
        defaultWalkInCapacityPerDay: z.number().int().min(1).max(500).optional(),
        maxDailyAppointmentsPerDoc: z.number().int().min(1).max(500).optional(),
        maxReschedulesAllowed: z.number().int().min(0).max(20).optional(),
        rescheduleCutoffMinutes: z.number().int().min(0).max(10080).optional(),
        autoConfirmAfterFullPayment: z.boolean().optional(),
        autoConfirmAfterAdvance: z.boolean().optional(),
        allowPatientOverlap: z.boolean().optional(),
        tokenSequenceScope: z.enum(['BRANCH_DAILY', 'DOCTOR_DAILY', 'DEPARTMENT_DAILY', 'COUNTER_DAILY']).optional(),
        queuePolicyMode: z.enum(['FCFS', 'APPOINTMENT_TIME', 'PRIORITY_WEIGHTED']).optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const cfg = await appointmentAccessService.configureModule(
          getAuth(req),
          getValidatedBody(req, res),
          getAuditMeta(req, res),
        );
        sendSuccess(res, 200, 'Appointment configuration updated', cfg);
      } catch (err) {
        next(err);
      }
    },
  );

  apptRouter.post(
    '/permissions/grants',
    validate({
      body: z.object({
        userId: z.string().uuid(),
        branchId: z.string().uuid().nullable().optional(),
        capability: capEnum,
        canRead: z.boolean().default(true),
        canWrite: z.boolean().default(false),
        isDeny: z.boolean().default(false),
        reason: z.string().max(500).optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const grant = await appointmentAccessService.grantCapability(
          getAuth(req),
          getValidatedBody(req, res),
          getAuditMeta(req, res),
        );
        sendSuccess(res, 201, 'Appointment capability granted', grant);
      } catch (err) {
        next(err);
      }
    },
  );

  apptRouter.get(
    '/availability',
    validate({
      query: z.object({
        doctorId: z.string().uuid().optional(),
        branchId: z.string().uuid().optional(),
        date: isoDate.optional(),
        fromDate: isoDate.optional(),
        toDate: isoDate.optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const auth = getAuth(req);
        const q = getValidatedQuery<{ doctorId?: string; branchId?: string; date?: string; fromDate?: string; toDate?: string }>(res);
        const slots = await doctorSlotsService.listSlots(auth.organizationId, { ...q, onlyAvailable: true });
        sendSuccess(res, 200, 'Available slots fetched', { slots });
      } catch (err) {
        next(err);
      }
    },
  );

  apptRouter.get(
    '/calendar',
    validate({
      query: z.object({
        fromDate: isoDate,
        toDate: isoDate,
        branchId: z.string().uuid().optional(),
        doctorId: z.string().uuid().optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const auth = getAuth(req);
        const q = getValidatedQuery<{ fromDate: string; toDate: string; branchId?: string; doctorId?: string }>(res);
        await appointmentAccessService.assertCapability(auth, 'APPOINTMENT_READ', 'READ', q.branchId);
        const rows = await prisma.appointment.findMany({
          where: {
            organizationId: auth.organizationId,
            appointmentDate: { gte: parseIsoDateOnly(q.fromDate), lte: parseIsoDateOnly(q.toDate) },
            ...(q.branchId ? { branchId: q.branchId } : {}),
            ...(q.doctorId ? { doctorId: q.doctorId } : {}),
          },
          select: {
            id: true,
            appointmentNumber: true,
            appointmentDate: true,
            startAt: true,
            endAt: true,
            appointmentStatus: true,
            bookingSource: true,
            doctorId: true,
            branchId: true,
            patient: { select: { uhid: true, displayName: true } },
            doctor: { select: { doctorCode: true, professionalDisplayName: true } },
          },
          orderBy: { startAt: 'asc' },
          take: 500,
        });
        sendSuccess(res, 200, 'Appointment calendar fetched', {
          events: rows.map((r) => ({ ...r, appointmentDate: formatDateOnly(r.appointmentDate) })),
        });
      } catch (err) {
        next(err);
      }
    },
  );

  apptRouter.get('/affected-by-leave', async (req, res, next) => {
    try {
      const auth = getAuth(req);
      await appointmentAccessService.assertCapability(auth, 'APPOINTMENT_LEAVE_REVIEW', 'READ');
      const rows = await prisma.appointmentAffectedBooking.findMany({
        where: { organizationId: auth.organizationId },
        include: {
          appointment: {
            select: {
              id: true,
              appointmentNumber: true,
              appointmentDate: true,
              appointmentStatus: true,
              paymentStatusProjection: true,
              doctor: { select: { doctorCode: true, professionalDisplayName: true } },
              patient: { select: { uhid: true, displayName: true } },
            },
          },
        },
        orderBy: { detectedAt: 'desc' },
      });
      sendSuccess(res, 200, 'Leave-affected bookings fetched', { affectedBookings: rows });
    } catch (err) {
      next(err);
    }
  });

  // Cancellation Policy Master
  apptRouter.post(
    '/cancellation-policies',
    validate({
      body: z.object({
        branchId: z.string().uuid().optional(),
        name: z.string().min(2).max(120),
        hoursBeforeAppointment: z.number().int().min(0),
        cancellationFeePercent: z.union([z.string(), z.number()]).default(0),
        cancellationFeeFlat: z.union([z.string(), z.number()]).default(0),
        refundEligiblePercent: z.union([z.string(), z.number()]).default(100),
        effectiveFrom: isoDate,
      }),
    }),
    async (req, res, next) => {
      try {
        const auth = getAuth(req);
        await appointmentAccessService.assertCapability(auth, 'APPOINTMENT_POLICY_MANAGE', 'WRITE');
        const b = getValidatedBody<{
          branchId?: string;
          name: string;
          hoursBeforeAppointment: number;
          cancellationFeePercent: string | number;
          cancellationFeeFlat: string | number;
          refundEligiblePercent: string | number;
          effectiveFrom: string;
        }>(req, res);
        const policy = await prisma.appointmentCancellationPolicy.create({
          data: {
            organizationId: auth.organizationId,
            branchId: b.branchId ?? null,
            name: b.name,
            hoursBeforeAppointment: b.hoursBeforeAppointment,
            cancellationFeePercent: b.cancellationFeePercent,
            cancellationFeeFlat: b.cancellationFeeFlat,
            refundEligiblePercent: b.refundEligiblePercent,
            effectiveFrom: parseIsoDateOnly(b.effectiveFrom),
            createdBy: auth.userId,
          },
        });
        sendSuccess(res, 201, 'Cancellation policy created', policy);
      } catch (err) {
        next(err);
      }
    },
  );

  // Core CRUD
  apptRouter.post(
    '/',
    validate({
      body: z.object({
        branchId: z.string().uuid(),
        patientId: z.string().uuid(),
        doctorId: z.string().uuid(),
        consultationTypeId: z.string().uuid(),
        consultationMode: z.enum(['IN_CLINIC', 'VIDEO', 'AUDIO', 'HOME_VISIT', 'CHAT', 'FOLLOW_UP_ONLINE']).optional(),
        bookingSource: z
          .enum(['WEBSITE', 'WALK_IN', 'RECEPTION', 'PHONE_CALL', 'WHATSAPP', 'PATIENT_PORTAL', 'DOCTOR_REFERRAL', 'FOLLOW_UP', 'ADMIN', 'OTHER'])
          .optional(),
        visitType: z.enum(['NEW', 'FOLLOW_UP', 'REVIEW', 'WALK_IN', 'EMERGENCY', 'PROCEDURE']).optional(),
        slotId: z.string().uuid().optional(),
        slotHoldToken: z.string().min(10).optional(),
        appointmentDate: isoDate.optional(),
        startAt: z.string().datetime().optional(),
        endAt: z.string().datetime().optional(),
        followUpReference: z.string().uuid().optional(),
        representativeGrantId: z.string().uuid().optional(),
        websiteReference: z.string().max(120).optional(),
        idempotencyKey: z.string().min(4).max(120).optional(),
        operationalRemarks: z.string().max(500).optional(),
        autoConfirmIfFreeOrPayAtClinic: z.boolean().optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const auth = getAuth(req);
        const appt = await appointmentsService.createAppointment(
          auth,
          auth.organizationId,
          getValidatedBody(req, res),
          getAuditMeta(req, res),
        );
        sendSuccess(res, 201, 'Appointment created', appt);
      } catch (err) {
        next(err);
      }
    },
  );

  apptRouter.get(
    '/',
    validate({
      query: z.object({
        branchId: z.string().uuid().optional(),
        doctorId: z.string().uuid().optional(),
        patientId: z.string().uuid().optional(),
        date: isoDate.optional(),
        fromDate: isoDate.optional(),
        toDate: isoDate.optional(),
        bookingSource: z.string().max(40).optional(),
        status: z.string().max(40).optional(),
        page: z.coerce.number().int().min(1).default(1),
        limit: z.coerce.number().int().min(1).max(100).default(20),
      }),
    }),
    async (req, res, next) => {
      try {
        const q = getValidatedQuery<{
          branchId?: string;
          doctorId?: string;
          patientId?: string;
          date?: string;
          fromDate?: string;
          toDate?: string;
          bookingSource?: AppointmentBookingSource;
          status?: AppointmentStatus;
          page: number;
          limit: number;
        }>(res);
        const data = await appointmentsService.listAppointments(getAuth(req), q);
        sendSuccess(res, 200, 'Appointments fetched', data);
      } catch (err) {
        next(err);
      }
    },
  );

  apptRouter.get(
    '/:id',
    validate({ params: z.object({ id: z.string().uuid() }) }),
    async (req, res, next) => {
      try {
        const appt = await appointmentsService.getAppointmentById(getAuth(req), getParam(req, 'id'));
        sendSuccess(res, 200, 'Appointment fetched', appt);
      } catch (err) {
        next(err);
      }
    },
  );

  apptRouter.post(
    '/:id/confirm',
    validate({
      params: z.object({ id: z.string().uuid() }),
      body: z.object({ reason: z.string().max(500).optional() }),
    }),
    async (req, res, next) => {
      try {
        const b = getValidatedBody<{ reason?: string }>(req, res);
        const data = await appointmentsService.confirmAppointment(
          getAuth(req),
          getParam(req, 'id'),
          getAuditMeta(req, res),
          b?.reason,
        );
        sendSuccess(res, 200, 'Appointment confirmation processed', data);
      } catch (err) {
        next(err);
      }
    },
  );

  apptRouter.post(
    '/:id/reschedule',
    validate({
      params: z.object({ id: z.string().uuid() }),
      body: z.object({
        newSlotId: z.string().uuid(),
        newDoctorId: z.string().uuid().optional(),
        newBranchId: z.string().uuid().optional(),
        reason: z.string().min(3).max(500),
        requestedByType: z.enum(['PATIENT', 'RECEPTION', 'DOCTOR', 'ADMIN']).optional(),
        isOverride: z.boolean().optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const data = await appointmentsService.rescheduleAppointment(
          getAuth(req),
          getParam(req, 'id'),
          getValidatedBody(req, res),
          getAuditMeta(req, res),
        );
        sendSuccess(res, 200, 'Appointment rescheduled', data);
      } catch (err) {
        next(err);
      }
    },
  );

  apptRouter.post(
    '/:id/cancel',
    validate({
      params: z.object({ id: z.string().uuid() }),
      body: z.object({
        reason: z.string().min(3).max(500),
        reasonCode: z.string().max(50).optional(),
        cancelledByType: z.enum(['PATIENT', 'RECEPTION', 'DOCTOR', 'BRANCH_CLOSURE', 'ADMIN']).optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const data = await appointmentsService.cancelAppointment(
          getAuth(req),
          getParam(req, 'id'),
          getValidatedBody(req, res),
          getAuditMeta(req, res),
        );
        sendSuccess(res, 200, 'Appointment cancelled', data);
      } catch (err) {
        next(err);
      }
    },
  );

  apptRouter.post(
    '/:id/check-in',
    validate({
      params: z.object({ id: z.string().uuid() }),
      body: z.object({
        counterId: z.string().uuid().optional(),
        checkInMethod: z.enum(['UHID', 'APPOINTMENT_NUMBER', 'BOOKING_REF', 'ID_CARD', 'QR', 'SEARCH']).optional(),
        remarks: z.string().max(500).optional(),
        generateTokenAndQueue: z.boolean().optional(),
        priorityCategory: z
          .enum(['NORMAL', 'SENIOR_CITIZEN', 'PREGNANT', 'DIFFERENTLY_ABLED', 'PEDIATRIC', 'CLINICIAN_URGENT', 'VIP'])
          .optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const data = await appointmentQueueService.checkIn(
          getAuth(req),
          getParam(req, 'id'),
          getValidatedBody(req, res),
          getAuditMeta(req, res),
        );
        sendSuccess(res, 200, 'Patient checked in', data);
      } catch (err) {
        next(err);
      }
    },
  );

  apptRouter.post(
    '/:id/no-show',
    validate({
      params: z.object({ id: z.string().uuid() }),
      body: z.object({ reason: z.string().max(500).optional() }),
    }),
    async (req, res, next) => {
      try {
        const b = getValidatedBody<{ reason?: string }>(req, res);
        const data = await appointmentsService.markNoShow(
          getAuth(req),
          getParam(req, 'id'),
          b?.reason,
          getAuditMeta(req, res),
        );
        sendSuccess(res, 200, 'Appointment marked no-show', data);
      } catch (err) {
        next(err);
      }
    },
  );

  apptRouter.post(
    '/:id/reassign-doctor',
    validate({
      params: z.object({ id: z.string().uuid() }),
      body: z.object({ targetDoctorId: z.string().uuid(), reason: z.string().min(3).max(500) }),
    }),
    async (req, res, next) => {
      try {
        const b = getValidatedBody<{ targetDoctorId: string; reason: string }>(req, res);
        const data = await appointmentsService.reassignDoctor(
          getAuth(req),
          getParam(req, 'id'),
          b.targetDoctorId,
          b.reason,
          getAuditMeta(req, res),
        );
        sendSuccess(res, 200, 'Doctor reassigned', data);
      } catch (err) {
        next(err);
      }
    },
  );

  apiRouter.use('/appointments', apptRouter);

  // Token Router
  const tokenRouter = Router();
  tokenRouter.use(authenticate, requireOnboardedUser);

  tokenRouter.post(
    '/',
    validate({
      body: z.object({
        appointmentId: z.string().uuid(),
        counterId: z.string().uuid().optional(),
        priorityCategory: z
          .enum(['NORMAL', 'SENIOR_CITIZEN', 'PREGNANT', 'DIFFERENTLY_ABLED', 'PEDIATRIC', 'CLINICIAN_URGENT', 'VIP'])
          .optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const b = getValidatedBody<{
          appointmentId: string;
          counterId?: string;
          priorityCategory?: 'NORMAL' | 'SENIOR_CITIZEN' | 'PREGNANT' | 'DIFFERENTLY_ABLED' | 'PEDIATRIC' | 'CLINICIAN_URGENT' | 'VIP';
        }>(req, res);
        const token = await appointmentQueueService.generateToken(
          getAuth(req),
          b.appointmentId,
          b.counterId,
          b.priorityCategory,
          getAuditMeta(req, res),
        );
        sendSuccess(res, 201, 'Token generated', token);
      } catch (err) {
        next(err);
      }
    },
  );

  tokenRouter.get(
    '/:id',
    validate({ params: z.object({ id: z.string().uuid() }) }),
    async (req, res, next) => {
      try {
        const auth = getAuth(req);
        const token = await prisma.appointmentToken.findFirst({
          where: { id: getParam(req, 'id'), organizationId: auth.organizationId },
          include: {
            branch: { select: { branchCode: true, branchName: true } },
            doctor: { select: { doctorCode: true, professionalDisplayName: true } },
            patient: { select: { uhid: true, displayName: true } },
            appointment: { select: { appointmentNumber: true } },
          },
        });
        if (!token) throw ApiError.notFound('Token not found', 'TOKEN_NOT_FOUND');
        sendSuccess(res, 200, 'Token fetched', { ...token, businessDate: formatDateOnly(token.businessDate) });
      } catch (err) {
        next(err);
      }
    },
  );

  tokenRouter.get(
    '/:id/pdf',
    validate({
      params: z.object({ id: z.string().uuid() }),
      query: z.object({ format: z.enum(['58mm', '80mm', 'a4']).default('80mm') }),
    }),
    async (req, res, next) => {
      try {
        const auth = getAuth(req);
        const q = getValidatedQuery<{ format: '58mm' | '80mm' | 'a4' }>(res);
        const token = await prisma.appointmentToken.findFirst({
          where: { id: getParam(req, 'id'), organizationId: auth.organizationId },
          include: {
            organization: { select: { name: true } },
            branch: { select: { branchCode: true, branchName: true } },
            doctor: { select: { doctorCode: true, professionalDisplayName: true } },
            patient: { select: { uhid: true, displayName: true } },
            appointment: { select: { appointmentNumber: true } },
          },
        });
        if (!token) throw ApiError.notFound('Token not found', 'TOKEN_NOT_FOUND');
        await prisma.appointmentToken.update({ where: { id: token.id }, data: { reprintCount: { increment: 1 } } });
        const pdf = await generateTokenPdf(
          {
            organizationName: token.organization.name,
            branchName: token.branch.branchName,
            branchCode: token.branch.branchCode,
            tokenNumber: token.tokenNumber,
            doctorName: token.doctor.professionalDisplayName,
            appointmentNumber: token.appointment.appointmentNumber,
            patientName: token.patient.displayName,
            uhid: token.patient.uhid,
            businessDate: formatDateOnly(token.businessDate),
            issuedAt: token.issuedAt.toISOString(),
            priorityCategory: token.priorityCategory,
          },
          q.format,
        );
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename="token-${token.tokenNumber}-${q.format}.pdf"`);
        res.status(200).send(pdf);
      } catch (err) {
        next(err);
      }
    },
  );

  apiRouter.use('/appointment-tokens', tokenRouter);

  // Queue Router
  const queueRouter = Router();
  queueRouter.use(authenticate, requireOnboardedUser);

  queueRouter.get(
    '/',
    validate({
      query: z.object({
        branchId: z.string().uuid().optional(),
        doctorId: z.string().uuid().optional(),
        date: isoDate.optional(),
        publicDisplay: z.coerce.boolean().optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const auth = getAuth(req);
        const q = getValidatedQuery<{ branchId?: string; doctorId?: string; date?: string; publicDisplay?: boolean }>(res);
        if (q.publicDisplay && q.branchId) {
          const board = await appointmentQueueService.getPublicDisplayBoard(auth.organizationId, q.branchId, q.date);
          sendSuccess(res, 200, 'Public waiting display fetched', { entries: board });
          return;
        }
        await appointmentAccessService.assertCapability(auth, 'APPOINTMENT_QUEUE_MANAGE', 'READ', q.branchId);
        const entries = await prisma.appointmentQueueEntry.findMany({
          where: {
            organizationId: auth.organizationId,
            ...(q.branchId ? { branchId: q.branchId } : {}),
            ...(q.doctorId ? { doctorId: q.doctorId } : {}),
            ...(q.date ? { businessDate: parseIsoDateOnly(q.date) } : {}),
          },
          include: {
            patient: { select: { id: true, uhid: true, displayName: true } },
            doctor: { select: { id: true, doctorCode: true, professionalDisplayName: true } },
          },
          orderBy: [{ priorityRank: 'desc' }, { checkedInAt: 'asc' }],
        });
        sendSuccess(res, 200, 'Queue entries fetched', { entries });
      } catch (err) {
        next(err);
      }
    },
  );

  queueRouter.post(
    '/call-next',
    validate({
      body: z.object({
        doctorId: z.string().uuid(),
        branchId: z.string().uuid().optional(),
        date: isoDate.optional(),
        cabinLabel: z.string().max(40).optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const data = await appointmentQueueService.callNext(
          getAuth(req),
          getValidatedBody(req, res),
          getAuditMeta(req, res),
        );
        sendSuccess(res, 200, data.called ? 'Next patient called' : 'No waiting patients', data);
      } catch (err) {
        next(err);
      }
    },
  );

  const actionMap: Array<[string, 'RECALLED' | 'ON_HOLD' | 'SKIPPED' | 'WAITING' | 'IN_CONSULTATION' | 'COMPLETED']> = [
    ['recall', 'RECALLED'],
    ['hold', 'ON_HOLD'],
    ['skip', 'SKIPPED'],
    ['return', 'WAITING'],
    ['start-consultation', 'IN_CONSULTATION'],
    ['complete', 'COMPLETED'],
  ];

  for (const [slug, status] of actionMap) {
    queueRouter.post(
      `/:id/${slug}`,
      validate({
        params: z.object({ id: z.string().uuid() }),
        body: z.object({ reason: z.string().max(500).optional() }),
      }),
      async (req, res, next) => {
        try {
          const b = getValidatedBody<{ reason?: string }>(req, res);
          const data = await appointmentQueueService.transitionQueueEntry(
            getAuth(req),
            getParam(req, 'id'),
            status,
            b?.reason,
            getAuditMeta(req, res),
          );
          sendSuccess(res, 200, `Queue entry transitioned to ${status}`, data);
        } catch (err) {
          next(err);
        }
      },
    );
  }

  apiRouter.use('/queues', queueRouter);

  // Waitlist Router
  const wlRouter = Router();
  wlRouter.use(authenticate, requireOnboardedUser);

  wlRouter.post(
    '/',
    validate({
      body: z.object({
        branchId: z.string().uuid(),
        doctorId: z.string().uuid(),
        patientId: z.string().uuid(),
        consultationTypeId: z.string().uuid().optional(),
        preferredDate: isoDate,
        preferredTimeWindow: z.enum(['MORNING', 'AFTERNOON', 'EVENING', 'ANY']).optional(),
        bookingSource: z.enum(['WEBSITE', 'WALK_IN', 'RECEPTION', 'PHONE_CALL', 'WHATSAPP', 'PATIENT_PORTAL', 'DOCTOR_REFERRAL', 'FOLLOW_UP', 'ADMIN', 'OTHER']).optional(),
        contactPreference: z.string().max(20).optional(),
        notes: z.string().max(500).optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const data = await appointmentWaitlistService.addToWaitlist(
          getAuth(req),
          getValidatedBody(req, res),
          getAuditMeta(req, res),
        );
        sendSuccess(res, 201, 'Added to appointment waitlist', data);
      } catch (err) {
        next(err);
      }
    },
  );

  wlRouter.get(
    '/',
    validate({
      query: z.object({
        branchId: z.string().uuid().optional(),
        doctorId: z.string().uuid().optional(),
        status: z.enum(['ACTIVE', 'OFFERED', 'ACCEPTED', 'DECLINED', 'EXPIRED', 'CANCELLED']).optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const data = await appointmentWaitlistService.listWaitlist(
          getAuth(req),
          getValidatedQuery<{ branchId?: string; doctorId?: string; status?: AppointmentWaitlistStatus }>(res),
        );
        sendSuccess(res, 200, 'Appointment waitlist fetched', { items: data });
      } catch (err) {
        next(err);
      }
    },
  );

  wlRouter.post(
    '/:id/offer',
    validate({
      params: z.object({ id: z.string().uuid() }),
      body: z.object({ slotId: z.string().uuid() }),
    }),
    async (req, res, next) => {
      try {
        const b = getValidatedBody<{ slotId: string }>(req, res);
        const data = await appointmentWaitlistService.offerSlot(
          getAuth(req),
          getParam(req, 'id'),
          b.slotId,
          getAuditMeta(req, res),
        );
        sendSuccess(res, 200, 'Slot offered to waitlist entry', data);
      } catch (err) {
        next(err);
      }
    },
  );

  apiRouter.use('/appointment-waitlist', wlRouter);

  // Reports Router
  const reportRouter = Router();
  reportRouter.use(authenticate, requireOnboardedUser);

  reportRouter.get(
    '/',
    validate({
      query: z.object({
        fromDate: isoDate.optional(),
        toDate: isoDate.optional(),
        branchId: z.string().uuid().optional(),
        doctorId: z.string().uuid().optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const data = await appointmentReportsService.getSummaryReport(getAuth(req), getValidatedQuery(res));
        sendSuccess(res, 200, 'Appointment report generated', data);
      } catch (err) {
        next(err);
      }
    },
  );

  apiRouter.use('/appointment-reports', reportRouter);
}
