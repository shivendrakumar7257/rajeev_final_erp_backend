import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database.js';
import type { AdminAuthorizationContext } from '../admins/admin.types.js';
import { receptionAccessService } from './reception-access.service.js';
import {
  DEFAULT_RECEPTION_TIMEZONE,
  formatMoney,
  getTodayIsoDateInTimezone,
  parseIsoDateOnly,
} from './reception.constants.js';

export class ReceptionDashboardService {
  /**
   * Real database-derived Receptionist dashboard metrics.
   * Never fabricates numbers; financial metrics are returned ONLY when explicitly authorized.
   */
  public async getDashboard(
    auth: AdminAuthorizationContext,
    filters: {
      date?: string;
      fromDate?: string;
      toDate?: string;
      branchId?: string;
      doctorId?: string;
      counterId?: string;
      consultationTypeId?: string;
      bookingSource?: string;
      appointmentStatus?: string;
      paymentStatus?: string;
    },
  ) {
    await receptionAccessService.assertCapability(auth, 'RECEPTION_DASHBOARD_READ', 'READ', filters.branchId);
    const config = await receptionAccessService.getConfiguration(auth.organizationId);
    const tz = config?.defaultTimezone ?? DEFAULT_RECEPTION_TIMEZONE;
    const todayIso = filters.date ?? getTodayIsoDateInTimezone(tz);
    const fromDate = parseIsoDateOnly(filters.fromDate ?? todayIso);
    const toDate = parseIsoDateOnly(filters.toDate ?? todayIso);

    const apptWhere: Prisma.AppointmentWhereInput = {
      organizationId: auth.organizationId,
      appointmentDate: { gte: fromDate, lte: toDate },
      ...(filters.branchId ? { branchId: filters.branchId } : {}),
      ...(filters.doctorId ? { doctorId: filters.doctorId } : {}),
      ...(filters.consultationTypeId ? { consultationTypeId: filters.consultationTypeId } : {}),
      ...(filters.bookingSource ? { bookingSource: filters.bookingSource as Prisma.AppointmentWhereInput['bookingSource'] } : {}),
      ...(filters.appointmentStatus
        ? { appointmentStatus: filters.appointmentStatus as Prisma.AppointmentWhereInput['appointmentStatus'] }
        : {}),
      ...(filters.paymentStatus
        ? { paymentStatusProjection: filters.paymentStatus as Prisma.AppointmentWhereInput['paymentStatusProjection'] }
        : {}),
    };

    const [
      totalAppointments,
      bySource,
      byStatus,
      byVisitType,
      byPaymentProj,
      newPatientsRegistered,
      availableDoctors,
      unavailableDoctors,
      availableSlots,
      leaveAffectedBookings,
      pendingReminders,
      activeQueueCounts,
    ] = await Promise.all([
      prisma.appointment.count({ where: apptWhere }),
      prisma.appointment.groupBy({ by: ['bookingSource'], where: apptWhere, _count: { _all: true } }),
      prisma.appointment.groupBy({ by: ['appointmentStatus'], where: apptWhere, _count: { _all: true } }),
      prisma.appointment.groupBy({ by: ['visitType'], where: apptWhere, _count: { _all: true } }),
      prisma.appointment.groupBy({ by: ['paymentStatusProjection'], where: apptWhere, _count: { _all: true } }),
      prisma.patient.count({
        where: {
          organizationId: auth.organizationId,
          registrationDate: { gte: fromDate, lte: toDate },
          ...(filters.branchId ? { registrationBranchId: filters.branchId } : {}),
        },
      }),
      prisma.doctorProfile.count({
        where: {
          organizationId: auth.organizationId,
          profileStatus: 'ACTIVE',
          archivedAt: null,
          ...(filters.branchId
            ? {
                OR: [
                  { primaryBranchId: filters.branchId },
                  { branchAssignments: { some: { branchId: filters.branchId, status: 'ACTIVE' } } },
                ],
              }
            : {}),
        },
      }),
      prisma.doctorProfile.count({
        where: {
          organizationId: auth.organizationId,
          profileStatus: { in: ['INACTIVE', 'SUSPENDED'] },
          archivedAt: null,
        },
      }),
      prisma.doctorSlot.count({
        where: {
          organizationId: auth.organizationId,
          businessDate: { gte: fromDate, lte: toDate },
          status: 'AVAILABLE',
          startAt: { gt: new Date() },
          ...(filters.branchId ? { branchId: filters.branchId } : {}),
          ...(filters.doctorId ? { doctorId: filters.doctorId } : {}),
        },
      }),
      prisma.appointmentAffectedBooking.count({
        where: {
          organizationId: auth.organizationId,
          status: { in: ['PENDING_REVIEW', 'NOTIFIED'] },
          ...(filters.branchId ? { appointment: { branchId: filters.branchId } } : {}),
        },
      }),
      prisma.communicationReminder.count({
        where: {
          organizationId: auth.organizationId,
          status: 'SCHEDULED',
        },
      }),
      prisma.appointmentQueueEntry.groupBy({
        by: ['queueStatus'],
        where: {
          organizationId: auth.organizationId,
          businessDate: { gte: fromDate, lte: toDate },
          ...(filters.branchId ? { branchId: filters.branchId } : {}),
          ...(filters.doctorId ? { doctorId: filters.doctorId } : {}),
        },
        _count: { _all: true },
      }),
    ]);

    const srcMap = new Map(bySource.map((s) => [s.bookingSource, s._count._all]));
    const stMap = new Map(byStatus.map((s) => [s.appointmentStatus, s._count._all]));
    const vtMap = new Map(byVisitType.map((s) => [s.visitType, s._count._all]));
    const payMap = new Map(byPaymentProj.map((s) => [s.paymentStatusProjection, s._count._all]));
    const qMap = new Map(activeQueueCounts.map((s) => [s.queueStatus, s._count._all]));

    const canViewFinance =
      auth.isSuperAdmin ||
      (await receptionAccessService.hasCapability(
        auth.userId,
        auth.organizationId,
        'RECEPTION_PAYMENT_HISTORY_READ',
        'READ',
        filters.branchId,
      ));

    let financials: Record<string, unknown> | undefined;
    if (canViewFinance) {
      const sessions = await prisma.receptionCounterSession.findMany({
        where: {
          organizationId: auth.organizationId,
          businessDate: { gte: fromDate, lte: toDate },
          ...(filters.branchId ? { branchId: filters.branchId } : {}),
          ...(filters.counterId ? { counterId: filters.counterId } : {}),
        },
        include: { counter: { select: { id: true, counterCode: true, counterName: true } } },
      });

      const cashTotal = sessions.reduce((acc, s) => acc.add(s.cashCollected), new Prisma.Decimal(0));
      const digitalTotal = sessions.reduce(
        (acc, s) =>
          acc.add(s.upiCollected).add(s.cardCollected).add(s.onlineCollected).add(s.bankTransferCollected),
        new Prisma.Decimal(0),
      );
      const refundTotal = sessions.reduce(
        (acc, s) => acc.add(s.cashRefunded).add(s.nonCashRefunded),
        new Prisma.Decimal(0),
      );

      financials = {
        todayCashCollection: formatMoney(cashTotal),
        todayDigitalCollection: formatMoney(digitalTotal),
        todayRefunds: formatMoney(refundTotal),
        counterWiseCollection: sessions.map((s) => ({
          sessionId: s.id,
          counterCode: s.counter.counterCode,
          counterName: s.counter.counterName,
          status: s.status,
          cashCollected: formatMoney(s.cashCollected),
          digitalCollected: formatMoney(
            s.upiCollected.add(s.cardCollected).add(s.onlineCollected).add(s.bankTransferCollected),
          ),
          refunded: formatMoney(s.cashRefunded.add(s.nonCashRefunded)),
        })),
      };
    }

    return {
      dateRange: { fromDate: filters.fromDate ?? todayIso, toDate: filters.toDate ?? todayIso, timezone: tz },
      appointments: {
        total: totalAppointments,
        website: srcMap.get('WEBSITE') ?? 0,
        walkIn: srcMap.get('WALK_IN') ?? 0,
        phone: srcMap.get('PHONE_CALL') ?? 0,
        reception: srcMap.get('RECEPTION') ?? 0,
        followUp: (vtMap.get('FOLLOW_UP') ?? 0) + (srcMap.get('FOLLOW_UP') ?? 0),
        confirmed: stMap.get('CONFIRMED') ?? 0,
        pendingConfirmation: stMap.get('PENDING_CONFIRMATION') ?? 0,
        pendingPayment: stMap.get('PENDING_PAYMENT') ?? 0,
        checkedIn: stMap.get('CHECKED_IN') ?? 0,
        waiting: qMap.get('WAITING') ?? stMap.get('WAITING') ?? 0,
        inConsultation: qMap.get('IN_CONSULTATION') ?? stMap.get('IN_CONSULTATION') ?? 0,
        completed: stMap.get('COMPLETED') ?? 0,
        cancelled: stMap.get('CANCELLED') ?? 0,
        rescheduled: stMap.get('RESCHEDULED') ?? 0,
        noShow: stMap.get('NO_SHOW') ?? 0,
        requiresReview: stMap.get('REQUIRES_REVIEW') ?? 0,
      },
      patients: {
        newPatients: newPatientsRegistered,
        existingPatientVisits: Math.max(0, totalAppointments - (vtMap.get('NEW') ?? 0)),
      },
      payments: {
        pendingPayments: (payMap.get('UNPAID') ?? 0) + (payMap.get('PENDING') ?? 0),
        partiallyPaidAppointments: payMap.get('PARTIALLY_PAID') ?? 0,
        paidAppointments: payMap.get('PAID') ?? 0,
      },
      doctors: {
        availableDoctors,
        unavailableDoctors,
        availableSlots,
        leaveAffectedBookings,
      },
      notifications: {
        pendingReminders,
      },
      ...(financials ? { financials } : {}),
    };
  }
}

export const receptionDashboardService = new ReceptionDashboardService();
