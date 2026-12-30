import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { prisma } from '../../config/database.js';
import { env } from '../../config/env.js';
import { validate } from '../../middlewares/validate.js';
import { ApiError } from '../../utils/apiError.js';
import { sendSuccess } from '../../utils/response.js';
import { billingInvoicesService } from '../billing-management/billing-invoices.service.js';
import { billingPaymentsService } from '../billing-management/billing-payments.service.js';
import { getAuditMeta, getValidatedBody, getValidatedQuery } from '../doctor-management/doctor.helpers.js';
import { doctorSlotsService } from '../doctor-management/doctor-slots/doctor-slots.service.js';
import { appointmentsService } from './appointments.service.js';
import { isValidIsoCalendarDate } from './appointment.constants.js';

const isoDate = z.string().refine((v) => isValidIsoCalendarDate(v), 'Invalid YYYY-MM-DD date');

/**
 * Trusted server-side Website Hub context guard.
 * - Fails closed when PUBLIC_BOOKING_ENABLED=false.
 * - NEVER trusts Origin headers or client-supplied organizationId as authentication.
 * - Resolves organization from the active configured clinic organization when verified by website key.
 */
async function requireTrustedWebsiteContext(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!env.PUBLIC_BOOKING_ENABLED) {
      throw ApiError.serviceUnavailable(
        'Public website booking APIs are disabled until trusted Website Hub configuration is enabled.',
        'PUBLIC_BOOKING_DISABLED',
      );
    }
    const providedKey = req.header('x-website-api-key') ?? '';
    if (env.PUBLIC_BOOKING_WEBSITE_KEY && providedKey !== env.PUBLIC_BOOKING_WEBSITE_KEY) {
      throw ApiError.unauthorized('Invalid trusted website context key', 'WEBSITE_AUTH_FAILED');
    }
    const requestedCode = req.header('x-website-code');
    if (requestedCode) {
      const w = await prisma.website.findFirst({
        where: { websiteCode: requestedCode.trim().toUpperCase(), status: 'ACTIVE', archivedAt: null },
      });
      if (!w || w.websiteType !== 'CLINIC' || !w.enabledFeatures.includes('EXISTING_CLINIC_BOOKING')) {
        throw ApiError.forbidden('Website is not authorized for clinic booking', 'WEBSITE_BOOKING_NOT_ALLOWED');
      }
      res.locals.websiteContext = { organizationId: w.organizationId, websiteId: w.websiteCode };
      next();
      return;
    }
    const org = await prisma.organization.findFirst({ select: { id: true, name: true } });
    if (!org) throw ApiError.serviceUnavailable('Organization not initialized', 'ORG_NOT_READY');
    res.locals.websiteContext = { organizationId: org.id, websiteId: env.PUBLIC_BOOKING_DEFAULT_WEBSITE_ID };
    next();
  } catch (err) {
    next(err);
  }
}

function getWebsiteCtx(res: Response): { organizationId: string; websiteId: string } {
  return res.locals.websiteContext as { organizationId: string; websiteId: string };
}

export const publicBookingRouter = Router();

const publicLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.PUBLIC_BOOKING_RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders: false,
});

publicBookingRouter.use(publicLimiter, requireTrustedWebsiteContext);

publicBookingRouter.get('/branches', async (_req, res, next) => {
  try {
    const ctx = getWebsiteCtx(res);
    const branches = await prisma.branch.findMany({
      where: { organizationId: ctx.organizationId, isActive: true, deletedAt: null },
      select: { id: true, branchCode: true, branchName: true, branchAddress: true, branchMobile: true },
      orderBy: { branchName: 'asc' },
    });
    sendSuccess(res, 200, 'Published branches fetched', { branches });
  } catch (err) {
    next(err);
  }
});

publicBookingRouter.get(
  '/doctors',
  validate({ query: z.object({ branchId: z.string().uuid().optional() }) }),
  async (_req, res, next) => {
    try {
      const ctx = getWebsiteCtx(res);
      const q = getValidatedQuery<{ branchId?: string }>(res);
      const doctors = await prisma.doctorProfile.findMany({
        where: {
          organizationId: ctx.organizationId,
          profileStatus: 'ACTIVE',
          isWebsiteVisible: true,
          archivedAt: null,
          ...(q.branchId
            ? {
                OR: [
                  { primaryBranchId: q.branchId },
                  { branchAssignments: { some: { branchId: q.branchId, status: 'ACTIVE' } } },
                ],
              }
            : {}),
        },
        select: {
          id: true,
          doctorCode: true,
          professionalDisplayName: true,
          primarySpecialisation: { select: { name: true, slug: true } },
          isOnlineConsultationEnabled: true,
          isOfflineConsultationEnabled: true,
        },
        orderBy: { displayOrder: 'asc' },
      });
      sendSuccess(res, 200, 'Published doctors fetched', { doctors });
    } catch (err) {
      next(err);
    }
  },
);

publicBookingRouter.get('/consultation-types', async (_req, res, next) => {
  try {
    const ctx = getWebsiteCtx(res);
    const types = await prisma.consultationType.findMany({
      where: { organizationId: ctx.organizationId, status: 'ACTIVE', archivedAt: null },
      select: { id: true, consultationTypeCode: true, name: true, defaultDurationMinutes: true },
    });
    sendSuccess(res, 200, 'Consultation types fetched', { consultationTypes: types });
  } catch (err) {
    next(err);
  }
});

publicBookingRouter.get(
  '/availability',
  validate({
    query: z.object({
      doctorId: z.string().uuid(),
      branchId: z.string().uuid(),
      date: isoDate.optional(),
      fromDate: isoDate.optional(),
      toDate: isoDate.optional(),
    }),
  }),
  async (_req, res, next) => {
    try {
      const ctx = getWebsiteCtx(res);
      const q = getValidatedQuery<{ doctorId: string; branchId: string; date?: string; fromDate?: string; toDate?: string }>(res);
      const slots = await doctorSlotsService.listSlots(ctx.organizationId, { ...q, onlyAvailable: true });
      sendSuccess(res, 200, 'Available slots fetched', { slots });
    } catch (err) {
      next(err);
    }
  },
);

publicBookingRouter.post(
  '/fee-preview',
  validate({
    body: z.object({
      doctorId: z.string().uuid(),
      branchId: z.string().uuid(),
      consultationTypeId: z.string().uuid(),
      consultationMode: z.enum(['IN_CLINIC', 'VIDEO', 'AUDIO', 'HOME_VISIT', 'CHAT', 'FOLLOW_UP_ONLINE']).default('IN_CLINIC'),
    }),
  }),
  async (req, res, next) => {
    try {
      const ctx = getWebsiteCtx(res);
      const data = await billingInvoicesService.previewFee(ctx.organizationId, getValidatedBody(req, res));
      sendSuccess(res, 200, 'Fee preview calculated', data);
    } catch (err) {
      next(err);
    }
  },
);

publicBookingRouter.post(
  '/intents',
  validate({
    body: z.object({
      branchId: z.string().uuid(),
      doctorId: z.string().uuid(),
      consultationTypeId: z.string().uuid().optional(),
      consultationMode: z.enum(['IN_CLINIC', 'VIDEO', 'AUDIO', 'HOME_VISIT', 'CHAT', 'FOLLOW_UP_ONLINE']).default('IN_CLINIC'),
      idempotencyKey: z.string().min(6).max(120),
    }),
  }),
  async (req, res, next) => {
    try {
      const ctx = getWebsiteCtx(res);
      const b = getValidatedBody<{
        branchId: string;
        doctorId: string;
        consultationTypeId?: string;
        consultationMode: string;
        idempotencyKey: string;
      }>(req, res);
      const intent = await prisma.appointmentBookingIntent.upsert({
        where: { organizationId_idempotencyKey: { organizationId: ctx.organizationId, idempotencyKey: b.idempotencyKey } },
        create: {
          organizationId: ctx.organizationId,
          branchId: b.branchId,
          doctorId: b.doctorId,
          consultationTypeId: b.consultationTypeId ?? null,
          consultationMode: b.consultationMode,
          websiteReference: ctx.websiteId,
          idempotencyKey: b.idempotencyKey,
          publicRef: `PUB-${crypto.randomBytes(8).toString('hex').toUpperCase()}`,
          expiresAt: new Date(Date.now() + 30 * 60000),
        },
        update: {},
      });
      sendSuccess(res, 201, 'Booking intent created', intent);
    } catch (err) {
      next(err);
    }
  },
);

publicBookingRouter.post(
  '/hold',
  validate({
    body: z.object({
      slotId: z.string().uuid(),
      intentId: z.string().uuid(),
    }),
  }),
  async (req, res, next) => {
    try {
      const ctx = getWebsiteCtx(res);
      const b = getValidatedBody<{ slotId: string; intentId: string }>(req, res);
      const holdToken = crypto.randomBytes(24).toString('hex');
      const expiresAt = new Date(Date.now() + env.APPOINTMENT_DEFAULT_HOLD_MINUTES * 60000);

      const hold = await prisma.$transaction(async (tx) => {
        const locked = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id" FROM "doctor_slots"
          WHERE "id" = ${b.slotId}::uuid AND "organization_id" = ${ctx.organizationId}::uuid
          FOR UPDATE
        `;
        if (locked.length === 0) throw ApiError.notFound('Slot not found', 'SLOT_NOT_FOUND');
        const slot = await tx.doctorSlot.findUniqueOrThrow({ where: { id: b.slotId } });
        if (slot.bookedCount + slot.heldCount >= slot.capacity || slot.status !== 'AVAILABLE') {
          throw ApiError.conflict('Slot is no longer available', 'SLOT_UNAVAILABLE');
        }
        const h = await tx.doctorSlotHold.create({
          data: {
            organizationId: ctx.organizationId,
            slotId: slot.id,
            doctorId: slot.doctorId,
            holdToken,
            holderRef: `web-intent:${b.intentId}`,
            status: 'ACTIVE',
            expiresAt,
          },
        });
        await tx.doctorSlot.update({
          where: { id: slot.id },
          data: { heldCount: { increment: 1 }, version: { increment: 1 } },
        });
        await tx.appointmentBookingIntent.update({
          where: { id: b.intentId },
          data: { slotId: slot.id, slotHoldToken: holdToken, status: 'HELD' },
        });
        return h;
      });
      sendSuccess(res, 200, 'Slot held temporarily', { holdId: hold.id, holdToken, expiresAt: expiresAt.toISOString() });
    } catch (err) {
      next(err);
    }
  },
);

publicBookingRouter.post(
  '/payment-order',
  validate({
    body: z.object({
      intentId: z.string().uuid(),
      patientId: z.string().uuid(),
      consultationTypeId: z.string().uuid(),
    }),
  }),
  async (req, res, next) => {
    try {
      const ctx = getWebsiteCtx(res);
      const b = getValidatedBody<{ intentId: string; patientId: string; consultationTypeId: string }>(req, res);
      const intent = await prisma.appointmentBookingIntent.findFirst({
        where: { id: b.intentId, organizationId: ctx.organizationId },
      });
      if (!intent) throw ApiError.notFound('Booking intent not found', 'INTENT_NOT_FOUND');

      const appt = await appointmentsService.createAppointment(
        null,
        ctx.organizationId,
        {
          branchId: intent.branchId,
          patientId: b.patientId,
          doctorId: intent.doctorId,
          consultationTypeId: b.consultationTypeId,
          consultationMode: intent.consultationMode as never,
          bookingSource: 'WEBSITE',
          slotHoldToken: intent.slotHoldToken ?? undefined,
          websiteReference: ctx.websiteId,
          idempotencyKey: `web:${intent.id}`,
          autoConfirmIfFreeOrPayAtClinic: false,
        },
        getAuditMeta(req, res),
      );

      const inv = await billingInvoicesService.createInvoice(
        null,
        ctx.organizationId,
        {
          branchId: intent.branchId,
          patientId: b.patientId,
          appointmentId: (appt as { id: string }).id,
          idempotencyKey: `web-inv:${intent.id}`,
          autoIssue: true,
        },
        getAuditMeta(req, res),
      );

      const order = await billingPaymentsService.createGatewayOrder(
        null,
        ctx.organizationId,
        { invoiceId: (inv as { id: string }).id, bookingIntentId: intent.id },
        getAuditMeta(req, res),
      );

      await prisma.appointmentBookingIntent.update({
        where: { id: intent.id },
        data: { appointmentId: (appt as { id: string }).id, status: 'PAYMENT_PENDING' },
      });

      sendSuccess(res, 201, 'Booking payment order created', { appointment: appt, invoice: inv, order });
    } catch (err) {
      next(err);
    }
  },
);

publicBookingRouter.post(
  '/payment-verify',
  validate({
    body: z.object({
      orderId: z.string().min(4),
      paymentId: z.string().min(4),
      signature: z.string().min(10),
    }),
  }),
  async (req, res, next) => {
    try {
      const ctx = getWebsiteCtx(res);
      const data = await billingPaymentsService.verifyAndSettleGatewayPayment(
        ctx.organizationId,
        getValidatedBody(req, res),
        null,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Booking payment verified', data);
    } catch (err) {
      next(err);
    }
  },
);

publicBookingRouter.get(
  '/status',
  validate({ query: z.object({ bookingReference: z.string().min(4).max(60) }) }),
  async (_req, res, next) => {
    try {
      const ctx = getWebsiteCtx(res);
      const q = getValidatedQuery<{ bookingReference: string }>(res);
      const appt = await prisma.appointment.findFirst({
        where: { organizationId: ctx.organizationId, bookingReference: q.bookingReference },
        select: {
          bookingReference: true,
          appointmentNumber: true,
          appointmentDate: true,
          startAt: true,
          appointmentStatus: true,
          paymentStatusProjection: true,
        },
      });
      if (!appt) throw ApiError.notFound('Booking not found', 'BOOKING_NOT_FOUND');
      sendSuccess(res, 200, 'Booking status fetched', appt);
    } catch (err) {
      next(err);
    }
  },
);
