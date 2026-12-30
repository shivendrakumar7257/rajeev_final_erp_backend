import type { DoctorConsultationMode } from '@prisma/client';
import type { Request, Response } from 'express';
import { Router as ExpressRouter } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/database.js';
import { env, parseDurationToMs } from '../../config/env.js';
import { validate } from '../../middlewares/validate.js';
import { ApiError } from '../../utils/apiError.js';
import { extractClientIp, extractUserAgent } from '../../utils/device.js';
import { sendSuccess } from '../../utils/response.js';
import { appointmentsService } from '../appointment-management/appointments.service.js';
import { billingPaymentsService } from '../billing-management/billing-payments.service.js';
import { generateInvoicePdf, generateReceiptPdf } from '../billing-management/billing-pdf.service.js';
import { formatDateOnly, formatMoney, isValidIsoCalendarDate } from '../billing-management/billing.constants.js';
import { generatePrescriptionPdf } from '../doctor-management/prescriptions/prescription.pdf.js';
import { labReportDocumentsService } from '../laboratory-management/lab-reports/lab-report-documents.service.js';
import { generatePatientIdCardCr80Pdf } from '../patient-management/patient-id-cards/patient-id-card.pdf.js';
import { portalAccessService, ALL_PORTAL_SCOPES } from './portal-accounts/portal-access.service.js';
import { portalAuthService } from './portal-auth/portal-auth.service.js';
import { authenticatePortal, type PortalAuthContext } from './portal-security/portal-auth.middleware.js';

const isoDate = z.string().refine((v) => isValidIsoCalendarDate(v), 'Invalid YYYY-MM-DD date');

function getPortalAuth(req: Request): PortalAuthContext {
  if (!req.portalAuth) {
    throw ApiError.unauthorized('Patient portal authentication required', 'PORTAL_UNAUTHORIZED');
  }
  return req.portalAuth;
}

function getMeta(req: Request, res: Response) {
  return {
    requestId: (res.locals as { requestId?: string }).requestId ?? 'unknown',
    ipAddress: extractClientIp(req.ip),
    userAgent: extractUserAgent(req.header('user-agent')),
  };
}

function getParam(req: Request, key: string): string {
  const v = (req.params as Record<string, string | undefined>)[key];
  if (!v) throw ApiError.validation([{ field: key, message: `${key} is required` }]);
  return v;
}

function getBody<T>(req: Request, res: Response): T {
  return ((res.locals as { validated?: { body?: T } }).validated?.body ?? req.body) as T;
}

function getQuery<T>(res: Response): T {
  return (res.locals as { validated?: { query?: T } }).validated?.query as T;
}

function setPortalRefreshCookie(res: Response, rawToken: string): void {
  res.cookie(env.PORTAL_COOKIE_NAME, rawToken, {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAME_SITE,
    path: env.PORTAL_COOKIE_PATH,
    maxAge: parseDurationToMs(env.PORTAL_REFRESH_TOKEN_EXPIRES_IN),
  });
}

function clearPortalRefreshCookie(res: Response): void {
  res.clearCookie(env.PORTAL_COOKIE_NAME, {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAME_SITE,
    path: env.PORTAL_COOKIE_PATH,
  });
}

async function resolvePublicOrgId(explicitOrgId?: string): Promise<string> {
  if (explicitOrgId) return explicitOrgId;
  const org = await prisma.organization.findFirst({ select: { id: true }, orderBy: { createdAt: 'asc' } });
  if (!org) throw ApiError.serviceUnavailable('Organization not initialized', 'ORG_NOT_INITIALIZED');
  return org.id;
}

export const patientPortalRouter = ExpressRouter();

// ============================================================================
// Public Auth Endpoints (OTP — NO staff login, NO plaintext OTP response)
// ============================================================================

patientPortalRouter.post(
  '/auth/request-otp',
  validate({
    body: z.object({
      organizationId: z.string().uuid().optional(),
      mobile: z.string().min(8).max(20),
      channel: z.enum(['MOBILE', 'WHATSAPP']).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const b = getBody<{ organizationId?: string; mobile: string; channel?: 'MOBILE' | 'WHATSAPP' }>(req, res);
      const organizationId = await resolvePublicOrgId(b.organizationId);
      const result = await portalAuthService.requestOtp({ organizationId, mobile: b.mobile, channel: b.channel }, getMeta(req, res));
      sendSuccess(res, 200, result.message, result);
    } catch (err) {
      next(err);
    }
  },
);

patientPortalRouter.post(
  '/auth/resend-otp',
  validate({
    body: z.object({ organizationId: z.string().uuid().optional(), challengeId: z.string().min(8).max(120) }),
  }),
  async (req, res, next) => {
    try {
      const b = getBody<{ organizationId?: string; challengeId: string }>(req, res);
      const organizationId = await resolvePublicOrgId(b.organizationId);
      const result = await portalAuthService.resendOtp({ organizationId, challengeId: b.challengeId }, getMeta(req, res));
      sendSuccess(res, 200, result.message, result);
    } catch (err) {
      next(err);
    }
  },
);

patientPortalRouter.post(
  '/auth/verify-otp',
  validate({
    body: z.object({
      organizationId: z.string().uuid().optional(),
      challengeId: z.string().min(8).max(120),
      otp: z.string().regex(/^\d{6}$/, 'OTP must be 6 digits'),
      deviceName: z.string().max(120).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const b = getBody<{ organizationId?: string; challengeId: string; otp: string; deviceName?: string }>(req, res);
      const organizationId = await resolvePublicOrgId(b.organizationId);
      const login = await portalAuthService.verifyOtpAndLogin(
        { organizationId, challengeId: b.challengeId, otp: b.otp, deviceName: b.deviceName },
        getMeta(req, res),
      );
      setPortalRefreshCookie(res, login.refreshToken);
      sendSuccess(res, 200, 'Patient portal login successful', {
        accessToken: login.accessToken,
        tokenType: login.tokenType,
        expiresIn: login.expiresIn,
        sessionId: login.sessionId,
        account: login.account,
      });
    } catch (err) {
      next(err);
    }
  },
);

patientPortalRouter.post('/auth/refresh', async (req, res, next) => {
  try {
    const cookies = req.cookies as Record<string, unknown> | undefined;
    const cookieToken = cookies?.[env.PORTAL_COOKIE_NAME];
    const body = req.body as Record<string, unknown> | undefined;
    const rawToken =
      (typeof cookieToken === 'string' ? cookieToken : undefined) ??
      (typeof body?.refreshToken === 'string' ? body.refreshToken : '');
    const rotated = await portalAuthService.rotateRefreshToken(rawToken, getMeta(req, res));
    setPortalRefreshCookie(res, rotated.refreshToken);
    sendSuccess(res, 200, 'Patient portal token refreshed', {
      accessToken: rotated.accessToken,
      tokenType: 'Bearer',
      expiresIn: rotated.expiresIn,
      sessionId: rotated.sessionId,
    });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// Protected Patient Portal Endpoints (authenticatePortal ONLY)
// ============================================================================

patientPortalRouter.use(authenticatePortal);

patientPortalRouter.post('/auth/logout', async (req, res, next) => {
  try {
    const pAuth = getPortalAuth(req);
    await portalAuthService.logoutSession(pAuth.accountId, pAuth.sessionId, pAuth.organizationId, getMeta(req, res));
    clearPortalRefreshCookie(res);
    sendSuccess(res, 200, 'Logged out from patient portal', { loggedOut: true });
  } catch (err) {
    next(err);
  }
});

patientPortalRouter.post('/auth/logout-all', async (req, res, next) => {
  try {
    const pAuth = getPortalAuth(req);
    const out = await portalAuthService.logoutAll(pAuth.accountId, pAuth.organizationId, getMeta(req, res));
    clearPortalRefreshCookie(res);
    sendSuccess(res, 200, 'Logged out from all patient portal sessions', out);
  } catch (err) {
    next(err);
  }
});

patientPortalRouter.get('/sessions', async (req, res, next) => {
  try {
    const pAuth = getPortalAuth(req);
    const items = await prisma.patientPortalSession.findMany({
      where: { accountId: pAuth.accountId, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true, deviceName: true, ipAddress: true, lastUsedAt: true, expiresAt: true, createdAt: true },
      orderBy: { lastUsedAt: 'desc' },
    });
    sendSuccess(res, 200, 'Active portal sessions fetched', {
      items: items.map((s) => ({ ...s, isCurrent: s.id === pAuth.sessionId })),
    });
  } catch (err) {
    next(err);
  }
});

patientPortalRouter.delete('/sessions/:id', validate({ params: z.object({ id: z.string().uuid() }) }), async (req, res, next) => {
  try {
    const pAuth = getPortalAuth(req);
    const sid = getParam(req, 'id');
    await portalAuthService.logoutSession(pAuth.accountId, sid, pAuth.organizationId, getMeta(req, res));
    sendSuccess(res, 200, 'Portal session revoked', { revoked: true });
  } catch (err) {
    next(err);
  }
});

patientPortalRouter.get('/login-history', async (req, res, next) => {
  try {
    const pAuth = getPortalAuth(req);
    const items = await prisma.patientPortalLoginHistory.findMany({
      where: { accountId: pAuth.accountId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    sendSuccess(res, 200, 'Portal login history fetched', { items });
  } catch (err) {
    next(err);
  }
});

// Dashboard
patientPortalRouter.get('/dashboard', async (req, res, next) => {
  try {
    const pAuth = getPortalAuth(req);
    const authorizedFamily = await portalAccessService.listAuthorizedPatients(pAuth);
    const patientId = pAuth.activePatientId ?? pAuth.primaryPatientId;

    if (!patientId) {
      sendSuccess(res, 200, 'Patient portal dashboard fetched', {
        linked: false,
        authorizedFamilyMembers: authorizedFamily,
        quickActions: ['LINK_PATIENT_PROFILE', 'MANAGE_PROFILE'],
      });
      return;
    }

    await portalAccessService.assertPatientAccess(pAuth, patientId);
    const today = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);

    const [patient, upcomingAppointments, todaysAppointments, followUps, prescriptions, labReports, invoices, unreadNotifications] =
      await Promise.all([
        prisma.patient.findFirst({
          where: { id: patientId, organizationId: pAuth.organizationId },
          select: { id: true, uhid: true, displayName: true, gender: true, dateOfBirth: true, bloodGroup: true, photographStorageKey: true },
        }),
        prisma.appointment.findMany({
          where: { organizationId: pAuth.organizationId, patientId, appointmentDate: { gte: today }, appointmentStatus: { notIn: ['CANCELLED', 'COMPLETED', 'NO_SHOW'] } },
          select: { id: true, appointmentNumber: true, appointmentDate: true, startAt: true, appointmentStatus: true, paymentStatusProjection: true, doctor: { select: { professionalDisplayName: true } }, branch: { select: { branchName: true } } },
          orderBy: { appointmentDate: 'asc' },
          take: 5,
        }),
        prisma.appointment.findMany({
          where: { organizationId: pAuth.organizationId, patientId, appointmentDate: today },
          select: { id: true, appointmentNumber: true, appointmentStatus: true, tokens: { select: { tokenNumber: true }, take: 1 } },
        }),
        prisma.doctorFollowUp.findMany({
          where: { organizationId: pAuth.organizationId, patientId, status: { in: ['RECOMMENDED', 'SCHEDULED'] } },
          select: { id: true, followUpNumber: true, recommendedDate: true, eligibilityStatus: true, status: true },
          orderBy: { recommendedDate: 'asc' },
          take: 5,
        }),
        prisma.doctorPrescription.findMany({
          where: { organizationId: pAuth.organizationId, patientId, status: { in: ['SIGNED', 'AMENDED'] } },
          select: { id: true, prescriptionNumber: true, prescriptionDate: true, status: true },
          orderBy: { prescriptionDate: 'desc' },
          take: 5,
        }),
        prisma.labReportDocument.findMany({
          where: { organizationId: pAuth.organizationId, patientId, status: 'RELEASED', isCurrent: true },
          select: { id: true, reportNumber: true, versionNumber: true, releasedAt: true, reportingOrganization: true },
          orderBy: { releasedAt: 'desc' },
          take: 5,
        }),
        prisma.billingInvoice.findMany({
          where: { organizationId: pAuth.organizationId, patientId, status: { notIn: ['DRAFT', 'VOID'] } },
          select: { id: true, invoiceNumber: true, invoiceDate: true, grandTotal: true, outstandingBalance: true, status: true },
          orderBy: { invoiceDate: 'desc' },
          take: 5,
        }),
        prisma.patientPortalNotification.count({ where: { accountId: pAuth.accountId, isRead: false } }),
      ]);

    const pendingAmount = invoices.reduce((sum, inv) => sum + Number(inv.outstandingBalance), 0);

    sendSuccess(res, 200, 'Patient portal dashboard fetched', {
      linked: true,
      patient: patient
        ? {
            ...patient,
            hasProfilePhoto: Boolean(patient.photographStorageKey),
            profileCompletionPercent: Math.round(
              ([patient.displayName, patient.gender, patient.dateOfBirth, patient.bloodGroup].filter(Boolean).length / 4) * 100,
            ),
          }
        : null,
      todaysAppointments,
      upcomingAppointments,
      nextFollowUp: followUps[0] ?? null,
      recentPrescriptions: prescriptions,
      availableLabReports: labReports,
      pendingPaymentTotal: pendingAmount.toFixed(2),
      recentInvoices: invoices.map((i) => ({
        ...i,
        grandTotal: formatMoney(i.grandTotal),
        outstandingBalance: formatMoney(i.outstandingBalance),
      })),
      unreadNotifications,
      authorizedFamilyMembers: authorizedFamily,
      quickActions: [
        'BOOK_APPOINTMENT',
        'VIEW_APPOINTMENTS',
        'DOWNLOAD_PRESCRIPTION',
        'VIEW_LAB_REPORTS',
        'PAY_OUTSTANDING',
        'DOWNLOAD_INVOICE',
        'DOWNLOAD_ID_CARD',
        'MANAGE_PROFILE',
      ],
    });
  } catch (err) {
    next(err);
  }
});

// Profile (Safe updates only; sensitive fields create review request!)
patientPortalRouter.get('/profile', async (req, res, next) => {
  try {
    const pAuth = getPortalAuth(req);
    const patientId = await portalAccessService.resolveTargetPatientId(pAuth);
    const [account, patient] = await Promise.all([
      prisma.patientPortalAccount.findUnique({
        where: { id: pAuth.accountId },
        select: { id: true, preferredLanguage: true, communicationPreferences: true, mobileVerifiedAt: true, emailVerifiedAt: true },
      }),
      prisma.patient.findFirst({
        where: { id: patientId, organizationId: pAuth.organizationId },
        select: {
          id: true,
          uhid: true,
          displayName: true,
          dateOfBirth: true,
          gender: true,
          bloodGroup: true,
          normalizedMobileNumber: true,
          normalizedEmail: true,
          preferredLanguage: true,
          addresses: { where: { isPrimary: true }, take: 1 },
          emergencyContacts: { where: { archivedAt: null } },
        },
      }),
    ]);
    sendSuccess(res, 200, 'Patient profile fetched', { account, patient });
  } catch (err) {
    next(err);
  }
});

patientPortalRouter.patch(
  '/profile',
  validate({
    body: z.object({
      preferredLanguage: z.enum(['en', 'hi']).optional(),
      communicationPreferences: z.record(z.string(), z.boolean()).optional(),
      requestedSensitiveChange: z
        .object({
          fieldName: z.enum(['mobile', 'email', 'name', 'dateOfBirth', 'gender', 'identity']),
          requestedValue: z.string().min(1).max(200),
          reason: z.string().max(500).optional(),
        })
        .optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const pAuth = getPortalAuth(req);
      const b = getBody<{
        preferredLanguage?: 'en' | 'hi';
        communicationPreferences?: Record<string, boolean>;
        requestedSensitiveChange?: { fieldName: string; requestedValue: string; reason?: string };
      }>(req, res);

      if (b.preferredLanguage || b.communicationPreferences) {
        await prisma.patientPortalAccount.update({
          where: { id: pAuth.accountId },
          data: {
            ...(b.preferredLanguage ? { preferredLanguage: b.preferredLanguage } : {}),
            ...(b.communicationPreferences ? { communicationPreferences: b.communicationPreferences } : {}),
          },
        });
      }

      let changeRequest = null;
      if (b.requestedSensitiveChange) {
        const patientId = await portalAccessService.resolveTargetPatientId(pAuth);
        changeRequest = await prisma.patientPortalProfileChangeRequest.create({
          data: {
            organizationId: pAuth.organizationId,
            accountId: pAuth.accountId,
            patientId,
            fieldName: b.requestedSensitiveChange.fieldName,
            requestedValue: b.requestedSensitiveChange.requestedValue.trim(),
            reason: b.requestedSensitiveChange.reason?.trim() ?? null,
          },
        });
      }

      sendSuccess(res, 200, 'Profile preferences updated', { updated: true, changeRequest });
    } catch (err) {
      next(err);
    }
  },
);

// Family Management & Context Switching
patientPortalRouter.get('/family', async (req, res, next) => {
  try {
    const pAuth = getPortalAuth(req);
    const items = await portalAccessService.listAuthorizedPatients(pAuth);
    sendSuccess(res, 200, 'Authorized family members fetched', {
      activePatientId: pAuth.activePatientId,
      items,
    });
  } catch (err) {
    next(err);
  }
});

patientPortalRouter.post(
  '/family/link-request',
  validate({
    body: z.object({
      patientId: z.string().uuid(),
      relationship: z.string().min(2).max(60),
      requestedScopes: z.array(z.enum(ALL_PORTAL_SCOPES as unknown as [string, ...string[]])).optional(),
      reason: z.string().max(500).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const pAuth = getPortalAuth(req);
      const b = getBody<{ patientId: string; relationship: string; requestedScopes?: string[]; reason?: string }>(req, res);
      const patient = await prisma.patient.findFirst({ where: { id: b.patientId, organizationId: pAuth.organizationId } });
      if (!patient) throw ApiError.notFound('Patient record not found', 'PATIENT_NOT_FOUND');

      const link = await prisma.patientPortalPatientLink.upsert({
        where: { accountId_patientId: { accountId: pAuth.accountId, patientId: b.patientId } },
        create: {
          organizationId: pAuth.organizationId,
          accountId: pAuth.accountId,
          patientId: b.patientId,
          linkType: 'GUARDIAN',
          relationship: b.relationship.trim(),
          scopes: b.requestedScopes ?? ['VIEW_APPOINTMENT', 'BOOK_APPOINTMENT'],
          status: 'PENDING', // Always requires authorized verification!
          requestedReason: b.reason?.trim() ?? null,
        },
        update: {},
      });
      sendSuccess(res, 201, 'Family link request submitted for verification', link);
    } catch (err) {
      next(err);
    }
  },
);

patientPortalRouter.post(
  '/family/switch',
  validate({ body: z.object({ patientId: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const pAuth = getPortalAuth(req);
      const { patientId } = getBody<{ patientId: string }>(req, res);
      await portalAccessService.assertPatientAccess(pAuth, patientId);
      await prisma.patientPortalSession.update({
        where: { id: pAuth.sessionId },
        data: { activePatientId: patientId },
      });
      sendSuccess(res, 200, 'Active patient context switched', { activePatientId: patientId });
    } catch (err) {
      next(err);
    }
  },
);

patientPortalRouter.delete('/family/:linkId', validate({ params: z.object({ linkId: z.string().uuid() }) }), async (req, res, next) => {
  try {
    const pAuth = getPortalAuth(req);
    const updated = await prisma.patientPortalPatientLink.updateMany({
      where: { id: getParam(req, 'linkId'), accountId: pAuth.accountId, organizationId: pAuth.organizationId },
      data: { status: 'REVOKED', revokedAt: new Date(), revocationReason: 'Revoked by portal account holder' },
    });
    if (updated.count === 0) throw ApiError.notFound('Family link not found', 'LINK_NOT_FOUND');
    sendSuccess(res, 200, 'Family authorization revoked', { revoked: true });
  } catch (err) {
    next(err);
  }
});

// Appointments (Reuses Phase 19 AppointmentsService)
patientPortalRouter.get('/appointments', async (req, res, next) => {
  try {
    const pAuth = getPortalAuth(req);
    const patientId = await portalAccessService.resolveTargetPatientId(pAuth, undefined, 'VIEW_APPOINTMENT');
    const items = await prisma.appointment.findMany({
      where: { organizationId: pAuth.organizationId, patientId },
      include: {
        doctor: { select: { id: true, doctorCode: true, professionalDisplayName: true } },
        branch: { select: { id: true, branchCode: true, branchName: true } },
        tokens: { select: { tokenNumber: true, queueStatus: true } },
      },
      orderBy: { appointmentDate: 'desc' },
      take: 100,
    });
    sendSuccess(res, 200, 'Patient appointments fetched', { items });
  } catch (err) {
    next(err);
  }
});

patientPortalRouter.get('/appointments/:id', validate({ params: z.object({ id: z.string().uuid() }) }), async (req, res, next) => {
  try {
    const pAuth = getPortalAuth(req);
    const patientId = await portalAccessService.resolveTargetPatientId(pAuth, undefined, 'VIEW_APPOINTMENT');
    const appt = await prisma.appointment.findFirst({
      where: { id: getParam(req, 'id'), organizationId: pAuth.organizationId, patientId },
      include: {
        doctor: { select: { id: true, doctorCode: true, professionalDisplayName: true } },
        branch: { select: { id: true, branchCode: true, branchName: true } },
        tokens: true,
        queueEntry: { select: { queueStatus: true, priorityCategory: true, cabinLabel: true } },
      },
    });
    if (!appt) throw ApiError.notFound('Appointment not found', 'APPOINTMENT_NOT_FOUND');
    sendSuccess(res, 200, 'Appointment details fetched', appt);
  } catch (err) {
    next(err);
  }
});

patientPortalRouter.post(
  '/appointments',
  validate({
    body: z.object({
      patientId: z.string().uuid().optional(),
      branchId: z.string().uuid(),
      doctorId: z.string().uuid(),
      consultationTypeId: z.string().uuid(),
      consultationMode: z.enum(['IN_CLINIC', 'VIDEO', 'AUDIO', 'HOME_VISIT', 'CHAT', 'FOLLOW_UP_ONLINE']).default('IN_CLINIC'),
      appointmentDate: isoDate.optional(),
      slotId: z.string().uuid().optional(),
      startAt: z.string().datetime().optional(),
      endAt: z.string().datetime().optional(),
      followUpReference: z.string().uuid().optional(),
      idempotencyKey: z.string().min(4).max(120).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const pAuth = getPortalAuth(req);
      const b = getBody<{
        patientId?: string;
        branchId: string;
        doctorId: string;
        consultationTypeId: string;
        consultationMode: DoctorConsultationMode;
        appointmentDate?: string;
        slotId?: string;
        startAt?: string;
        endAt?: string;
        followUpReference?: string;
        idempotencyKey?: string;
      }>(req, res);
      const patientId = await portalAccessService.resolveTargetPatientId(pAuth, b.patientId, 'BOOK_APPOINTMENT');
      const created = await appointmentsService.createAppointment(
        null,
        pAuth.organizationId,
        {
          branchId: b.branchId,
          patientId,
          doctorId: b.doctorId,
          consultationTypeId: b.consultationTypeId,
          consultationMode: b.consultationMode,
          bookingSource: 'PATIENT_PORTAL',
          appointmentDate: b.appointmentDate,
          slotId: b.slotId,
          startAt: b.startAt,
          endAt: b.endAt,
          followUpReference: b.followUpReference,
          idempotencyKey: b.idempotencyKey,
        },
        getMeta(req, res),
      );
      sendSuccess(res, 201, 'Appointment booked via patient portal', created);
    } catch (err) {
      next(err);
    }
  },
);

patientPortalRouter.post(
  '/appointments/:id/cancel',
  validate({ params: z.object({ id: z.string().uuid() }), body: z.object({ reason: z.string().min(3).max(500) }) }),
  async (req, res, next) => {
    try {
      const pAuth = getPortalAuth(req);
      const patientId = await portalAccessService.resolveTargetPatientId(pAuth, undefined, 'CANCEL_APPOINTMENT');
      const appt = await prisma.appointment.findFirst({
        where: { id: getParam(req, 'id'), organizationId: pAuth.organizationId, patientId },
        select: { id: true },
      });
      if (!appt) throw ApiError.notFound('Appointment not found', 'APPOINTMENT_NOT_FOUND');
      const b = getBody<{ reason: string }>(req, res);
      const updated = await appointmentsService.cancelAppointmentForPatient(
        pAuth.organizationId,
        patientId,
        appt.id,
        b.reason,
        getMeta(req, res),
      );
      sendSuccess(res, 200, 'Appointment cancelled', updated);
    } catch (err) {
      next(err);
    }
  },
);

patientPortalRouter.post(
  '/appointments/:id/reschedule',
  validate({
    params: z.object({ id: z.string().uuid() }),
    body: z.object({
      slotId: z.string().uuid().optional(),
      newDate: isoDate.optional(),
      newStartAt: z.string().datetime().optional(),
      newEndAt: z.string().datetime().optional(),
      reason: z.string().min(3).max(500),
    }),
  }),
  async (req, res, next) => {
    try {
      const pAuth = getPortalAuth(req);
      const patientId = await portalAccessService.resolveTargetPatientId(pAuth, undefined, 'BOOK_APPOINTMENT');
      const appt = await prisma.appointment.findFirst({
        where: { id: getParam(req, 'id'), organizationId: pAuth.organizationId, patientId },
        select: { id: true },
      });
      if (!appt) throw ApiError.notFound('Appointment not found', 'APPOINTMENT_NOT_FOUND');
      const b = getBody<{ slotId?: string; newDate?: string; newStartAt?: string; newEndAt?: string; reason: string }>(req, res);
      if (!b.slotId) {
        throw ApiError.validation([{ field: 'slotId', message: 'new slotId is required to reschedule' }]);
      }
      const updated = await appointmentsService.rescheduleAppointmentForPatient(
        pAuth.organizationId,
        patientId,
        appt.id,
        { newSlotId: b.slotId, reason: b.reason },
        getMeta(req, res),
      );
      sendSuccess(res, 200, 'Appointment rescheduled', updated);
    } catch (err) {
      next(err);
    }
  },
);

// Queue Status (Own token ONLY — never reveals other patients!)
patientPortalRouter.get('/queue', async (req, res, next) => {
  try {
    const pAuth = getPortalAuth(req);
    const patientId = await portalAccessService.resolveTargetPatientId(pAuth, undefined, 'VIEW_APPOINTMENT');
    const today = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);
    const entries = await prisma.appointmentQueueEntry.findMany({
      where: { organizationId: pAuth.organizationId, patientId, businessDate: today },
      select: {
        id: true,
        businessDate: true,
        queueStatus: true,
        cabinLabel: true,
        tokenNumber: true,
        doctor: { select: { professionalDisplayName: true } },
        branch: { select: { branchName: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    sendSuccess(res, 200, 'Own queue status fetched', { items: entries });
  } catch (err) {
    next(err);
  }
});

// Prescriptions (Strictly SIGNED/AMENDED — never draft or confidential doctor notes!)
patientPortalRouter.get('/prescriptions', async (req, res, next) => {
  try {
    const pAuth = getPortalAuth(req);
    const patientId = await portalAccessService.resolveTargetPatientId(pAuth, undefined, 'VIEW_PRESCRIPTION');
    const items = await prisma.doctorPrescription.findMany({
      where: { organizationId: pAuth.organizationId, patientId, status: { in: ['SIGNED', 'AMENDED'] } },
      select: {
        id: true,
        prescriptionNumber: true,
        prescriptionDate: true,
        status: true,
        generalAdvice: true,
        dietAdvice: true,
        lifestyleAdvice: true,
        precautions: true,
        doctor: { select: { professionalDisplayName: true } },
        branch: { select: { branchName: true } },
        items: true,
      },
      orderBy: { prescriptionDate: 'desc' },
      take: 100,
    });
    sendSuccess(res, 200, 'Prescriptions fetched', { items });
  } catch (err) {
    next(err);
  }
});

patientPortalRouter.get('/prescriptions/:id/pdf', validate({ params: z.object({ id: z.string().uuid() }) }), async (req, res, next) => {
  try {
    const pAuth = getPortalAuth(req);
    const patientId = await portalAccessService.resolveTargetPatientId(pAuth, undefined, 'VIEW_PRESCRIPTION');
    const rx = await prisma.doctorPrescription.findFirst({
      where: { id: getParam(req, 'id'), organizationId: pAuth.organizationId, patientId, status: { in: ['SIGNED', 'AMENDED'] } },
      include: {
        organization: { select: { name: true, address: true } },
        branch: { select: { branchName: true, branchAddress: true, branchMobile: true, branchEmail: true } },
        doctor: { select: { professionalDisplayName: true, qualifications: true, registrationNumber: true } },
        items: true,
      },
    });
    if (!rx) throw ApiError.notFound('Prescription not found', 'PRESCRIPTION_NOT_FOUND');
    const patient = await prisma.patient.findUnique({ where: { id: patientId }, select: { displayName: true, uhid: true, gender: true } });
    const pdf = await generatePrescriptionPdf({
      organizationName: rx.organization.name,
      organizationAddress: rx.organization.address,
      branchName: rx.branch.branchName,
      branchAddress: rx.branch.branchAddress,
      branchPhone: rx.branch.branchMobile,
      branchEmail: rx.branch.branchEmail,
      doctorName: rx.doctor.professionalDisplayName,
      doctorQualifications: rx.doctor.qualifications.map((q) => q.qualificationName).join(', ') || null,
      doctorRegistration: rx.doctor.registrationNumber,
      patientName: patient?.displayName ?? 'Patient',
      patientUhid: patient?.uhid ?? '',
      patientGender: patient?.gender ?? null,
      prescriptionNumber: rx.prescriptionNumber,
      prescriptionDate: formatDateOnly(rx.prescriptionDate),
      items: rx.items.map((it) => ({
        medicineNameSnapshot: it.medicineNameSnapshot,
        formulation: it.formulation,
        potency: it.potency,
        dosage: it.dosage,
        dosageUnit: it.dosageUnit,
        frequency: it.frequency,
        duration: it.duration,
        timing: it.timing,
        foodInstructions: it.foodInstructions,
        specialInstructions: it.specialInstructions,
      })),
      generalAdvice: rx.generalAdvice,
      dietAdvice: rx.dietAdvice,
      lifestyleAdvice: rx.lifestyleAdvice,
      precautions: rx.precautions,
      status: rx.status,
      verificationCode: rx.prescriptionNumber,
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Disposition', `attachment; filename="prescription-${rx.prescriptionNumber}.pdf"`);
    res.status(200).send(pdf);
  } catch (err) {
    next(err);
  }
});

// Lab Reports (Strictly RELEASED & current ONLY — never draft/rejected/superseded/withdrawn!)
patientPortalRouter.get('/lab-reports', async (req, res, next) => {
  try {
    const pAuth = getPortalAuth(req);
    const patientId = await portalAccessService.resolveTargetPatientId(pAuth, undefined, 'VIEW_LAB_REPORT');
    const [orders, releasedReports] = await Promise.all([
      prisma.labOrder.findMany({
        where: { organizationId: pAuth.organizationId, patientId },
        select: { id: true, orderNumber: true, status: true, priority: true, createdAt: true, items: { select: { itemCodeSnapshot: true, itemNameSnapshot: true } } },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      prisma.labReportDocument.findMany({
        where: { organizationId: pAuth.organizationId, patientId, status: 'RELEASED', isCurrent: true },
        select: { id: true, orderId: true, reportNumber: true, versionNumber: true, reportingOrganization: true, reportDate: true, releasedAt: true, mimeType: true, fileSize: true },
        orderBy: { releasedAt: 'desc' },
        take: 50,
      }),
    ]);
    sendSuccess(res, 200, 'Patient laboratory reports fetched', { orders, availableReports: releasedReports });
  } catch (err) {
    next(err);
  }
});

patientPortalRouter.get('/lab-reports/:id/pdf', validate({ params: z.object({ id: z.string().uuid() }) }), async (req, res, next) => {
  try {
    const pAuth = getPortalAuth(req);
    const patientId = await portalAccessService.resolveTargetPatientId(pAuth, undefined, 'VIEW_LAB_REPORT');
    const { report, stream } = await labReportDocumentsService.getReportStreamForAuthorizedPatient(
      pAuth.organizationId,
      patientId,
      getParam(req, 'id'),
      pAuth.accountId,
      getMeta(req, res),
    );
    res.setHeader('Content-Type', report.mimeType);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Disposition', `attachment; filename="${report.reportNumber}-v${report.versionNumber}.pdf"`);
    stream.pipe(res);
  } catch (err) {
    next(err);
  }
});

// Invoices, Payments & Refunds (Reuses Phase 20 Billing — NO second Razorpay implementation!)
patientPortalRouter.get('/invoices', async (req, res, next) => {
  try {
    const pAuth = getPortalAuth(req);
    const patientId = await portalAccessService.resolveTargetPatientId(pAuth, undefined, 'VIEW_INVOICE');
    const items = await prisma.billingInvoice.findMany({
      where: { organizationId: pAuth.organizationId, patientId, status: { notIn: ['DRAFT', 'VOID'] } },
      include: { items: true, receipts: { select: { id: true, receiptNumber: true, amount: true, issuedAt: true } } },
      orderBy: { invoiceDate: 'desc' },
      take: 100,
    });
    sendSuccess(res, 200, 'Invoices fetched', {
      items: items.map((i) => ({
        ...i,
        subtotal: formatMoney(i.subtotal),
        discountTotal: formatMoney(i.discountTotal),
        taxTotal: formatMoney(i.taxTotal),
        grandTotal: formatMoney(i.grandTotal),
        paidAmountProjection: formatMoney(i.paidAmountProjection),
        outstandingBalance: formatMoney(i.outstandingBalance),
      })),
    });
  } catch (err) {
    next(err);
  }
});

patientPortalRouter.get('/invoices/:id/pdf', validate({ params: z.object({ id: z.string().uuid() }) }), async (req, res, next) => {
  try {
    const pAuth = getPortalAuth(req);
    const patientId = await portalAccessService.resolveTargetPatientId(pAuth, undefined, 'VIEW_INVOICE');
    const inv = await prisma.billingInvoice.findFirst({
      where: { id: getParam(req, 'id'), organizationId: pAuth.organizationId, patientId, status: { notIn: ['DRAFT', 'VOID'] } },
      include: {
        organization: { select: { name: true, gstNumber: true } },
        branch: { select: { branchName: true, branchAddress: true } },
        doctor: { select: { professionalDisplayName: true } },
        items: true,
      },
    });
    if (!inv) throw ApiError.notFound('Invoice not found', 'INVOICE_NOT_FOUND');
    const pdf = await generateInvoicePdf({
      organizationName: inv.organization.name,
      branchName: inv.branch.branchName,
      branchAddress: inv.branch.branchAddress,
      gstNumber: inv.organization.gstNumber,
      invoiceNumber: inv.invoiceNumber,
      invoiceDate: formatDateOnly(inv.invoiceDate),
      patientName: inv.patientNameSnapshot,
      uhid: inv.patientUhidSnapshot,
      doctorName: inv.doctor?.professionalDisplayName,
      status: inv.status,
      currency: inv.currency,
      items: inv.items.map((it) => ({
        description: it.description,
        quantity: it.quantity.toFixed(0),
        unitPrice: formatMoney(it.unitPrice),
        discountAmount: formatMoney(it.discountAmount),
        taxAmount: formatMoney(it.taxAmount),
        lineTotal: formatMoney(it.lineTotal),
      })),
      subtotal: formatMoney(inv.subtotal),
      discountTotal: formatMoney(inv.discountTotal),
      taxTotal: formatMoney(inv.taxTotal),
      grandTotal: formatMoney(inv.grandTotal),
      paidAmount: formatMoney(inv.paidAmountProjection),
      outstandingBalance: formatMoney(inv.outstandingBalance),
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Disposition', `attachment; filename="invoice-${inv.invoiceNumber}.pdf"`);
    res.status(200).send(pdf);
  } catch (err) {
    next(err);
  }
});

patientPortalRouter.get('/payments', async (req, res, next) => {
  try {
    const pAuth = getPortalAuth(req);
    const patientId = await portalAccessService.resolveTargetPatientId(pAuth, undefined, 'VIEW_INVOICE');
    const items = await prisma.payment.findMany({
      where: { organizationId: pAuth.organizationId, patientId },
      include: { receipts: { select: { id: true, receiptNumber: true, issuedAt: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    sendSuccess(res, 200, 'Payment history fetched', { items });
  } catch (err) {
    next(err);
  }
});

patientPortalRouter.get('/payments/:id/receipt', validate({ params: z.object({ id: z.string().uuid() }) }), async (req, res, next) => {
  try {
    const pAuth = getPortalAuth(req);
    const patientId = await portalAccessService.resolveTargetPatientId(pAuth, undefined, 'VIEW_INVOICE');
    const receipt = await prisma.paymentReceipt.findFirst({
      where: { paymentId: getParam(req, 'id'), organizationId: pAuth.organizationId, invoice: { patientId } },
      include: { organization: { select: { name: true } }, invoice: { include: { branch: { select: { branchName: true } } } } },
    });
    if (!receipt) throw ApiError.notFound('Receipt not found', 'RECEIPT_NOT_FOUND');
    const pdf = await generateReceiptPdf(
      {
        organizationName: receipt.organization.name,
        branchName: receipt.invoice.branch.branchName,
        receiptNumber: receipt.receiptNumber,
        paymentDate: receipt.issuedAt.toISOString(),
        invoiceNumber: receipt.invoice.invoiceNumber,
        patientName: receipt.invoice.patientNameSnapshot,
        uhid: receipt.invoice.patientUhidSnapshot,
        amount: formatMoney(receipt.amount),
        paymentMode: receipt.paymentMode,
        maskedRef: receipt.maskedReference,
        outstandingBalance: formatMoney(receipt.invoice.outstandingBalance),
      },
      'a4',
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Disposition', `attachment; filename="receipt-${receipt.receiptNumber}.pdf"`);
    res.status(200).send(pdf);
  } catch (err) {
    next(err);
  }
});

patientPortalRouter.post(
  '/payments/order',
  validate({ body: z.object({ invoiceId: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const pAuth = getPortalAuth(req);
      const patientId = await portalAccessService.resolveTargetPatientId(pAuth, undefined, 'MAKE_PAYMENT');
      const { invoiceId } = getBody<{ invoiceId: string }>(req, res);
      // Verify invoice ownership before creating Razorpay order! NEVER accept amount from frontend!
      const inv = await prisma.billingInvoice.findFirst({
        where: { id: invoiceId, organizationId: pAuth.organizationId, patientId },
        select: { id: true },
      });
      if (!inv) throw ApiError.forbidden('Invoice does not belong to the authorized patient', 'PORTAL_INVOICE_FORBIDDEN');
      const order = await billingPaymentsService.createGatewayOrder(null, pAuth.organizationId, { invoiceId: inv.id }, getMeta(req, res));
      sendSuccess(res, 201, 'Payment order created', order);
    } catch (err) {
      next(err);
    }
  },
);

patientPortalRouter.post(
  '/payments/verify',
  validate({
    body: z.object({
      orderId: z.string().min(4).max(120),
      paymentId: z.string().min(4).max(120),
      signature: z.string().min(10).max(256),
    }),
  }),
  async (req, res, next) => {
    try {
      const pAuth = getPortalAuth(req);
      const b = getBody<{ orderId: string; paymentId: string; signature: string }>(req, res);
      const settled = await billingPaymentsService.verifyAndSettleGatewayPayment(pAuth.organizationId, b, null, getMeta(req, res));
      sendSuccess(res, 200, 'Payment verified and settled', settled);
    } catch (err) {
      next(err);
    }
  },
);

patientPortalRouter.get('/refunds', async (req, res, next) => {
  try {
    const pAuth = getPortalAuth(req);
    const patientId = await portalAccessService.resolveTargetPatientId(pAuth, undefined, 'VIEW_INVOICE');
    const items = await prisma.refund.findMany({
      where: { organizationId: pAuth.organizationId, patientId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    sendSuccess(res, 200, 'Refunds fetched', { items });
  } catch (err) {
    next(err);
  }
});

// Follow-ups, Documents, ID Card, Consents, Notifications
patientPortalRouter.get('/follow-ups', async (req, res, next) => {
  try {
    const pAuth = getPortalAuth(req);
    const patientId = await portalAccessService.resolveTargetPatientId(pAuth, undefined, 'VIEW_APPOINTMENT');
    const items = await prisma.doctorFollowUp.findMany({
      where: { organizationId: pAuth.organizationId, patientId },
      select: {
        id: true,
        followUpNumber: true,
        recommendedDate: true,
        recommendedEndDate: true,
        followUpReason: true,
        eligibilityStatus: true,
        status: true,
        doctor: { select: { professionalDisplayName: true } },
        branch: { select: { branchName: true } },
      },
      orderBy: { recommendedDate: 'desc' },
      take: 50,
    });
    sendSuccess(res, 200, 'Follow-ups fetched', { items });
  } catch (err) {
    next(err);
  }
});

patientPortalRouter.get('/documents', async (req, res, next) => {
  try {
    const pAuth = getPortalAuth(req);
    const patientId = await portalAccessService.resolveTargetPatientId(pAuth, undefined, 'VIEW_DOCUMENTS');
    const items = await prisma.patientDocument.findMany({
      where: { organizationId: pAuth.organizationId, patientId, archivedAt: null },
      select: { id: true, documentName: true, verificationStatus: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    sendSuccess(res, 200, 'Patient documents fetched', { items });
  } catch (err) {
    next(err);
  }
});

patientPortalRouter.get('/id-card/pdf', async (req, res, next) => {
  try {
    const pAuth = getPortalAuth(req);
    const patientId = await portalAccessService.resolveTargetPatientId(pAuth);
    const [org, patient, card] = await Promise.all([
      prisma.organization.findUnique({ where: { id: pAuth.organizationId }, select: { name: true, address: true, phone: true } }),
      prisma.patient.findFirst({ where: { id: patientId, organizationId: pAuth.organizationId }, include: { emergencyContacts: { where: { isPrimary: true, archivedAt: null }, take: 1 } } }),
      prisma.patientIdCard.findFirst({ where: { patientId, organizationId: pAuth.organizationId, status: 'ACTIVE' }, orderBy: { issuedAt: 'desc' } }),
    ]);
    if (!patient) throw ApiError.notFound('Patient not found', 'PATIENT_NOT_FOUND');
    // Public QR URL contains ONLY opaque verification token or non-PHI reference
    const verificationUrl = `${env.PATIENT_ID_CARD_VERIFICATION_BASE_URL}/${card?.verificationHash?.slice(0, 16) ?? 'inactive'}`;
    const pdf = await generatePatientIdCardCr80Pdf({
      organizationName: org?.name ?? "Dr. Rajeev's Abhi Healthcare",
      clinicAddress: org?.address ?? '',
      contactPhone: org?.phone ?? '',
      patientName: patient.displayName,
      uhid: patient.uhid,
      registrationDateIso: formatDateOnly(patient.registrationDate),
      cardNumber: card?.cardNumber ?? `UHID-${patient.uhid}`,
      verificationUrl,
      emergencyContactName: patient.emergencyContacts[0]?.name ?? null,
      emergencyContactPhone: patient.emergencyContacts[0]?.mobile ?? null,
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Disposition', `attachment; filename="patient-id-${patient.uhid}.pdf"`);
    res.status(200).send(pdf);
  } catch (err) {
    next(err);
  }
});

patientPortalRouter.get('/consents', async (req, res, next) => {
  try {
    const pAuth = getPortalAuth(req);
    const patientId = await portalAccessService.resolveTargetPatientId(pAuth);
    const items = await prisma.patientConsent.findMany({
      where: { organizationId: pAuth.organizationId, patientId },
      select: { id: true, consentType: true, status: true, grantedAt: true, withdrawnAt: true, branchId: true },
      orderBy: { grantedAt: 'desc' },
      take: 50,
    });
    sendSuccess(res, 200, 'Patient consents fetched', { items });
  } catch (err) {
    next(err);
  }
});

patientPortalRouter.get(
  '/notifications',
  validate({ query: z.object({ unreadOnly: z.coerce.boolean().optional(), limit: z.coerce.number().int().min(1).max(100).default(50) }) }),
  async (req, res, next) => {
    try {
      const pAuth = getPortalAuth(req);
      const q = getQuery<{ unreadOnly?: boolean; limit: number }>(res);
      const items = await prisma.patientPortalNotification.findMany({
        where: { accountId: pAuth.accountId, ...(q.unreadOnly ? { isRead: false } : {}) },
        orderBy: { createdAt: 'desc' },
        take: q.limit,
      });
      const unreadCount = await prisma.patientPortalNotification.count({ where: { accountId: pAuth.accountId, isRead: false } });
      sendSuccess(res, 200, 'Patient notifications fetched', { items, unreadCount });
    } catch (err) {
      next(err);
    }
  },
);

patientPortalRouter.post('/notifications/:id/read', validate({ params: z.object({ id: z.string().uuid() }) }), async (req, res, next) => {
  try {
    const pAuth = getPortalAuth(req);
    await prisma.patientPortalNotification.updateMany({
      where: { id: getParam(req, 'id'), accountId: pAuth.accountId },
      data: { isRead: true, readAt: new Date() },
    });
    sendSuccess(res, 200, 'Notification marked as read', { read: true });
  } catch (err) {
    next(err);
  }
});

patientPortalRouter.post('/notifications/read-all', async (req, res, next) => {
  try {
    const pAuth = getPortalAuth(req);
    const out = await prisma.patientPortalNotification.updateMany({
      where: { accountId: pAuth.accountId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    sendSuccess(res, 200, 'All notifications marked as read', { updatedCount: out.count });
  } catch (err) {
    next(err);
  }
});
