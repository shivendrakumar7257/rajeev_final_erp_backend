import { prisma } from '../../config/database.js';
import type {
  AppointmentPort,
  ExternalAppointmentSummary,
} from '../doctor-management/integrations/doctor-integrations.types.js';
import { formatDateOnly, parseIsoDateOnly, UUID_REGEX } from './appointment.constants.js';

/**
 * REAL Phase 19 Centralized Appointment Management Adapter for Phase 16 Doctor Management.
 * Replaces ONLY `doctorIntegrations.appointment`.
 */
export class AppointmentManagementDoctorAdapter implements AppointmentPort {
  public readonly isAvailable = true;

  public async getAppointmentById(
    organizationId: string,
    appointmentId: string,
  ): Promise<ExternalAppointmentSummary | null> {
    if (!UUID_REGEX.test(organizationId) || !UUID_REGEX.test(appointmentId)) return null;
    const appt = await prisma.appointment.findFirst({
      where: { id: appointmentId, organizationId },
      include: { tokens: { where: { isActive: true }, select: { tokenNumber: true }, take: 1 } },
    });
    if (!appt) return null;
    return {
      appointmentId: appt.id,
      organizationId: appt.organizationId,
      branchId: appt.branchId,
      doctorId: appt.doctorId,
      patientId: appt.patientId,
      appointmentDate: formatDateOnly(appt.appointmentDate),
      consultationTypeId: appt.consultationTypeId,
      consultationMode: appt.consultationMode,
      status: appt.appointmentStatus,
      tokenNumber: appt.tokens[0]?.tokenNumber ?? null,
      isNewPatient: appt.visitType === 'NEW',
    };
  }

  public async listFutureAppointmentsForDoctor(
    organizationId: string,
    doctorId: string,
    options: { branchId?: string; fromDate?: string; toDate?: string },
  ): Promise<ExternalAppointmentSummary[]> {
    const rows = await prisma.appointment.findMany({
      where: {
        organizationId,
        doctorId,
        ...(options.branchId ? { branchId: options.branchId } : {}),
        ...(options.fromDate || options.toDate
          ? {
              appointmentDate: {
                ...(options.fromDate ? { gte: parseIsoDateOnly(options.fromDate) } : {}),
                ...(options.toDate ? { lte: parseIsoDateOnly(options.toDate) } : {}),
              },
            }
          : {}),
        appointmentStatus: { in: ['PENDING_CONFIRMATION', 'CONFIRMED', 'CHECKED_IN', 'WAITING'] },
      },
      include: { tokens: { where: { isActive: true }, select: { tokenNumber: true }, take: 1 } },
      orderBy: { startAt: 'asc' },
      take: 200,
    });
    return rows.map((appt) => ({
      appointmentId: appt.id,
      organizationId: appt.organizationId,
      branchId: appt.branchId,
      doctorId: appt.doctorId,
      patientId: appt.patientId,
      appointmentDate: formatDateOnly(appt.appointmentDate),
      consultationTypeId: appt.consultationTypeId,
      consultationMode: appt.consultationMode,
      status: appt.appointmentStatus,
      tokenNumber: appt.tokens[0]?.tokenNumber ?? null,
      isNewPatient: appt.visitType === 'NEW',
    }));
  }

  public async countDoctorAppointmentsForDate(
    organizationId: string,
    doctorId: string,
    businessDate: string,
    branchId?: string,
  ) {
    const date = parseIsoDateOnly(businessDate);
    const rows = await prisma.appointment.findMany({
      where: {
        organizationId,
        doctorId,
        appointmentDate: date,
        ...(branchId ? { branchId } : {}),
      },
      select: { appointmentStatus: true, visitType: true },
    });
    return {
      total: rows.length,
      newPatients: rows.filter((r) => r.visitType === 'NEW').length,
      followUps: rows.filter((r) => r.visitType === 'FOLLOW_UP').length,
      cancelled: rows.filter((r) => r.appointmentStatus === 'CANCELLED').length,
      noShow: rows.filter((r) => r.appointmentStatus === 'NO_SHOW').length,
      checkedIn: rows.filter((r) => ['CHECKED_IN', 'WAITING', 'IN_CONSULTATION', 'COMPLETED'].includes(r.appointmentStatus)).length,
    };
  }
}

export const appointmentDoctorAdapter = new AppointmentManagementDoctorAdapter();
