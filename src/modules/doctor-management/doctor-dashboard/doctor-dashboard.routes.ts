import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../../config/database.js';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { doctorAccessService } from '../doctor-access/doctor-access.service.js';
import {
  DEFAULT_DOCTOR_TIMEZONE,
  formatDateOnly,
  getTodayIsoDateInTimezone,
  getWeekdayForIsoDate,
  isValidIsoCalendarDate,
  parseIsoDateOnly,
} from '../doctor.constants.js';
import { getAuth, getValidatedQuery } from '../doctor.helpers.js';
import { doctorIntegrations } from '../integrations/doctor-integrations.registry.js';

export const doctorDashboardRouter = Router();
doctorDashboardRouter.use(authenticate, requireOnboardedUser);

doctorDashboardRouter.get(
  '/',
  validate({
    query: z.object({
      date: z.string().refine((v) => isValidIsoCalendarDate(v), 'Invalid YYYY-MM-DD date').optional(),
      branchId: z.string().uuid().optional(),
      doctorId: z.string().uuid().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const q = getValidatedQuery<{ date?: string; branchId?: string; doctorId?: string }>(res);
      const config = await doctorAccessService.requireConfiguration(auth.organizationId);

      // Resolve target doctor: self doctor profile by default; admins may specify doctorId if authorized
      let doctorId = q.doctorId;
      let employeeId: string | undefined;
      if (!doctorId) {
        const self = await doctorAccessService.resolveActiveDoctorForUser(auth.userId, auth.organizationId);
        if (self) {
          doctorId = self.doctorId;
          employeeId = self.employeeId;
        }
      }
      if (!doctorId) {
        await doctorAccessService.assertCapability(auth, 'DOCTOR_REPORT_VIEW', 'READ', q.branchId);
      } else {
        const doc = await prisma.doctorProfile.findFirst({
          where: { id: doctorId, organizationId: auth.organizationId },
          select: { id: true, employeeId: true },
        });
        if (doc) employeeId = doc.employeeId;
        const self = await doctorAccessService.resolveActiveDoctorForUser(auth.userId, auth.organizationId);
        if (!self || self.doctorId !== doctorId) {
          await doctorAccessService.assertCapability(auth, 'DOCTOR_REPORT_VIEW', 'READ', q.branchId);
        }
      }

      const businessDateIso = q.date ?? getTodayIsoDateInTimezone(config.defaultTimezone || DEFAULT_DOCTOR_TIMEZONE);
      const businessDate = parseIsoDateOnly(businessDateIso);
      const weekday = getWeekdayForIsoDate(businessDateIso, config.defaultTimezone);

      const scopeWhere = {
        organizationId: auth.organizationId,
        ...(doctorId ? { doctorId } : {}),
        ...(q.branchId ? { branchId: q.branchId } : {}),
      };

      const [
        queueCounts,
        pendingDrafts,
        completedConsultations,
        pendingLabReviews,
        followUpsDue,
        todaySchedules,
        upcomingLeaves,
        notifications,
        appointmentSummary,
      ] = await Promise.all([
        prisma.doctorQueueEntry.groupBy({
          by: ['status'],
          where: { ...scopeWhere, queueDate: businessDate },
          _count: { _all: true },
        }),
        prisma.clinicalEncounter.count({
          where: { ...scopeWhere, status: { in: ['DRAFT', 'IN_PROGRESS'] } },
        }),
        prisma.clinicalEncounter.count({
          where: { ...scopeWhere, consultationDate: businessDate, status: { in: ['FINALIZED', 'AMENDED'] } },
        }),
        prisma.doctorInvestigationItem.count({
          where: {
            request: scopeWhere,
            reviewedAt: null,
            NOT: { request: { status: 'CANCELLED' } },
          },
        }),
        prisma.doctorFollowUp.count({
          where: {
            ...scopeWhere,
            recommendedDate: { lte: businessDate },
            status: { in: ['RECOMMENDED', 'SCHEDULED'] },
          },
        }),
        prisma.doctorSchedule.findMany({
          where: {
            ...scopeWhere,
            status: 'PUBLISHED',
            archivedAt: null,
            effectiveFrom: { lte: businessDate },
            OR: [{ effectiveTo: null }, { effectiveTo: { gte: businessDate } }],
            AND: [
              {
                OR: [
                  { isRecurring: true, dayOfWeek: weekday },
                  { isRecurring: false, scheduleDate: businessDate },
                ],
              },
            ],
          },
          select: { id: true, branchId: true, startTime: true, endTime: true, consultationModes: true },
          orderBy: { startTime: 'asc' },
        }),
        employeeId
          ? prisma.leaveRequest.findMany({
              where: {
                organizationId: auth.organizationId,
                employeeProfileId: employeeId,
                status: 'APPROVED',
                toDate: { gte: businessDate },
              },
              select: { id: true, fromDate: true, toDate: true, durationType: true },
              orderBy: { fromDate: 'asc' },
              take: 5,
            })
          : Promise.resolve([]),
        prisma.hrNotification.findMany({
          where: { organizationId: auth.organizationId, userId: auth.userId, readAt: null, category: 'DOCTOR_MANAGEMENT' },
          select: { id: true, title: true, message: true, createdAt: true },
          orderBy: { createdAt: 'desc' },
          take: 10,
        }),
        doctorId && doctorIntegrations.appointment.isAvailable
          ? doctorIntegrations.appointment.countDoctorAppointmentsForDate(
              auth.organizationId,
              doctorId,
              businessDateIso,
              q.branchId,
            )
          : Promise.resolve(null),
      ]);

      const queueByStatus = new Map(queueCounts.map((c) => [c.status, c._count._all]));

      // Revenue summary returned ONLY when explicitly authorized with DOCTOR_REVENUE_VIEW
      const canViewRevenue = await doctorAccessService.hasCapability(
        auth.userId,
        'DOCTOR_REVENUE_VIEW',
        'READ',
        q.branchId,
      );
      let revenue: unknown = undefined;
      if (canViewRevenue) {
        if (doctorIntegrations.billing.isAvailable) {
          revenue = {
            available: true,
            summary: await doctorIntegrations.billing.getConsultationRevenue(auth.organizationId, {
              fromDate: businessDateIso,
              toDate: businessDateIso,
              branchId: q.branchId,
              doctorId,
            }),
          };
        } else {
          revenue = {
            available: false,
            status: 'BILLING_MODULE_UNAVAILABLE',
            message: 'Collected revenue requires the Billing & Payment module.',
          };
        }
      }

      sendSuccess(res, 200, 'Doctor dashboard fetched', {
        date: businessDateIso,
        timezone: config.defaultTimezone,
        doctorId: doctorId ?? null,
        appointments: appointmentSummary ?? {
          available: false,
          status: 'APPOINTMENT_MODULE_UNAVAILABLE',
        },
        queue: {
          waiting: queueByStatus.get('WAITING') ?? 0,
          called: queueByStatus.get('CALLED') ?? 0,
          inConsultation: queueByStatus.get('IN_CONSULTATION') ?? 0,
          onHold: queueByStatus.get('ON_HOLD') ?? 0,
          skipped: queueByStatus.get('SKIPPED') ?? 0,
          completed: queueByStatus.get('COMPLETED') ?? 0,
        },
        clinical: {
          completedConsultations,
          pendingClinicalDrafts: pendingDrafts,
          pendingLabReviews,
          followUpsDue,
        },
        todaySchedule: todaySchedules,
        upcomingLeave: upcomingLeaves.map((l) => ({
          id: l.id,
          fromDate: formatDateOnly(l.fromDate),
          toDate: formatDateOnly(l.toDate),
          durationType: l.durationType,
        })),
        notifications,
        ...(revenue !== undefined ? { revenue } : {}),
        note: 'Self-service HR profile, attendance, leave, salary, and payslips are served by existing /api/v1/hrms/me/* endpoints.',
      });
    } catch (err) {
      next(err);
    }
  },
);
