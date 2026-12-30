import { prisma } from '../../config/database.js';
import type { AdminAuthorizationContext } from '../admins/admin.types.js';
import { appointmentAccessService } from './appointment-access.service.js';
import { addDaysIso, formatDateOnly, getTodayIsoDateInTimezone, parseIsoDateOnly } from './appointment.constants.js';

export class AppointmentReportsService {
  public async getSummaryReport(
    auth: AdminAuthorizationContext,
    filters: { fromDate?: string; toDate?: string; branchId?: string; doctorId?: string },
  ) {
    await appointmentAccessService.assertCapability(auth, 'APPOINTMENT_REPORT_READ', 'READ', filters.branchId);
    const today = getTodayIsoDateInTimezone();
    const fromD = parseIsoDateOnly(filters.fromDate ?? addDaysIso(today, -30));
    const toD = parseIsoDateOnly(filters.toDate ?? today);

    const where = {
      organizationId: auth.organizationId,
      appointmentDate: { gte: fromD, lte: toD },
      ...(filters.branchId ? { branchId: filters.branchId } : {}),
      ...(filters.doctorId ? { doctorId: filters.doctorId } : {}),
    };

    const [
      appointments,
      queueEntries,
      slots,
      waitlistTotal,
      waitlistAccepted,
      leaveAffected,
    ] = await Promise.all([
      prisma.appointment.findMany({
        where,
        include: {
          branch: { select: { branchCode: true, branchName: true } },
          doctor: { select: { doctorCode: true, professionalDisplayName: true } },
        },
      }),
      prisma.appointmentQueueEntry.findMany({
        where: {
          organizationId: auth.organizationId,
          businessDate: { gte: fromD, lte: toD },
          ...(filters.branchId ? { branchId: filters.branchId } : {}),
          ...(filters.doctorId ? { doctorId: filters.doctorId } : {}),
        },
        select: { checkedInAt: true, consultationStartAt: true, consultationEndAt: true },
      }),
      prisma.doctorSlot.findMany({
        where: {
          organizationId: auth.organizationId,
          businessDate: { gte: fromD, lte: toD },
          ...(filters.branchId ? { branchId: filters.branchId } : {}),
          ...(filters.doctorId ? { doctorId: filters.doctorId } : {}),
        },
        select: { capacity: true, bookedCount: true, status: true },
      }),
      prisma.appointmentWaitlist.count({ where: { organizationId: auth.organizationId, preferredDate: { gte: fromD, lte: toD } } }),
      prisma.appointmentWaitlist.count({ where: { organizationId: auth.organizationId, preferredDate: { gte: fromD, lte: toD }, status: 'ACCEPTED' } }),
      prisma.appointmentAffectedBooking.count({ where: { organizationId: auth.organizationId } }),
    ]);

    const byStatus: Record<string, number> = {};
    const bySource: Record<string, number> = {};
    const byDoctor: Record<string, number> = {};
    const byBranch: Record<string, number> = {};
    const byPaymentStatus: Record<string, number> = {};

    for (const a of appointments) {
      byStatus[a.appointmentStatus] = (byStatus[a.appointmentStatus] ?? 0) + 1;
      bySource[a.bookingSource] = (bySource[a.bookingSource] ?? 0) + 1;
      byDoctor[a.doctor.professionalDisplayName] = (byDoctor[a.doctor.professionalDisplayName] ?? 0) + 1;
      byBranch[a.branch.branchName] = (byBranch[a.branch.branchName] ?? 0) + 1;
      byPaymentStatus[a.paymentStatusProjection] = (byPaymentStatus[a.paymentStatusProjection] ?? 0) + 1;
    }

    const waitSamples = queueEntries
      .filter((q) => q.consultationStartAt)
      .map((q) => Math.max(0, Math.round((q.consultationStartAt!.getTime() - q.checkedInAt.getTime()) / 60000)));
    const avgWaitingMinutes =
      waitSamples.length > 0 ? Math.round((waitSamples.reduce((a, b) => a + b, 0) / waitSamples.length) * 10) / 10 : 0;

    const durSamples = queueEntries
      .filter((q) => q.consultationStartAt && q.consultationEndAt)
      .map((q) => Math.max(0, Math.round((q.consultationEndAt!.getTime() - q.consultationStartAt!.getTime()) / 60000)));
    const avgConsultationMinutes =
      durSamples.length > 0 ? Math.round((durSamples.reduce((a, b) => a + b, 0) / durSamples.length) * 10) / 10 : 0;

    const totalCapacity = slots.reduce((acc, s) => acc + s.capacity, 0);
    const totalBooked = slots.reduce((acc, s) => acc + s.bookedCount, 0);
    const slotUtilizationPercent = totalCapacity > 0 ? Math.round((totalBooked / totalCapacity) * 1000) / 10 : 0;

    return {
      dateRange: { fromDate: formatDateOnly(fromD), toDate: formatDateOnly(toD) },
      totalAppointments: appointments.length,
      byStatus,
      bySource,
      byDoctor,
      byBranch,
      byPaymentStatus,
      avgWaitingMinutes,
      avgConsultationMinutes,
      slotUtilization: { totalSlots: slots.length, totalCapacity, totalBooked, utilizationPercent: slotUtilizationPercent },
      waitlistConversion: {
        total: waitlistTotal,
        accepted: waitlistAccepted,
        conversionPercent: waitlistTotal > 0 ? Math.round((waitlistAccepted / waitlistTotal) * 1000) / 10 : 0,
      },
      leaveAffectedBookings: leaveAffected,
    };
  }
}

export const appointmentReportsService = new AppointmentReportsService();
