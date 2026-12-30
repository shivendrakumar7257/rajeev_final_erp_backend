import type { AppointmentBookingSource, AppointmentWaitlistStatus } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { ApiError } from '../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../admins/admin.types.js';
import { auditService } from '../audit/audit.service.js';
import { appointmentAccessService } from './appointment-access.service.js';
import { formatDateOnly, parseIsoDateOnly } from './appointment.constants.js';

export class AppointmentWaitlistService {
  public async addToWaitlist(
    auth: AdminAuthorizationContext,
    input: {
      branchId: string;
      doctorId: string;
      patientId: string;
      consultationTypeId?: string;
      preferredDate: string;
      preferredTimeWindow?: 'MORNING' | 'AFTERNOON' | 'EVENING' | 'ANY';
      bookingSource?: AppointmentBookingSource;
      contactPreference?: string;
      notes?: string;
    },
    meta: RequestAuditMeta,
  ) {
    await appointmentAccessService.assertCapability(auth, 'APPOINTMENT_WAITLIST_MANAGE', 'WRITE', input.branchId);
    const entry = await prisma.appointmentWaitlist.create({
      data: {
        organizationId: auth.organizationId,
        branchId: input.branchId,
        doctorId: input.doctorId,
        patientId: input.patientId,
        consultationTypeId: input.consultationTypeId ?? null,
        preferredDate: parseIsoDateOnly(input.preferredDate),
        preferredTimeWindow: input.preferredTimeWindow ?? 'ANY',
        bookingSource: input.bookingSource ?? 'RECEPTION',
        contactPreference: input.contactPreference ?? 'WHATSAPP',
        status: 'ACTIVE',
        notes: input.notes?.trim() ?? null,
        createdBy: auth.userId,
      },
      include: {
        patient: { select: { id: true, uhid: true, displayName: true } },
        doctor: { select: { id: true, doctorCode: true, professionalDisplayName: true } },
      },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'WAITLIST_ENTRY_CREATED',
      entityType: 'AppointmentWaitlist',
      entityId: entry.id,
      requestId: meta.requestId,
    });
    return { ...entry, preferredDate: formatDateOnly(entry.preferredDate) };
  }

  public async listWaitlist(
    auth: AdminAuthorizationContext,
    query: { branchId?: string; doctorId?: string; status?: AppointmentWaitlistStatus },
  ) {
    await appointmentAccessService.assertCapability(auth, 'APPOINTMENT_WAITLIST_MANAGE', 'READ', query.branchId);
    const rows = await prisma.appointmentWaitlist.findMany({
      where: {
        organizationId: auth.organizationId,
        ...(query.branchId ? { branchId: query.branchId } : {}),
        ...(query.doctorId ? { doctorId: query.doctorId } : {}),
        ...(query.status ? { status: query.status } : {}),
      },
      include: {
        patient: { select: { id: true, uhid: true, displayName: true } },
        doctor: { select: { id: true, doctorCode: true, professionalDisplayName: true } },
        offers: { orderBy: { createdAt: 'desc' }, take: 5 },
      },
      orderBy: [{ preferredDate: 'asc' }, { createdAt: 'asc' }],
    });
    return rows.map((r) => ({ ...r, preferredDate: formatDateOnly(r.preferredDate) }));
  }

  public async offerSlot(
    auth: AdminAuthorizationContext,
    waitlistId: string,
    slotId: string,
    meta: RequestAuditMeta,
  ) {
    const config = await appointmentAccessService.requireConfiguration(auth.organizationId);
    const entry = await prisma.appointmentWaitlist.findFirst({
      where: { id: waitlistId, organizationId: auth.organizationId, status: 'ACTIVE' },
    });
    if (!entry) throw ApiError.notFound('Active waitlist entry not found', 'WAITLIST_NOT_FOUND');
    await appointmentAccessService.assertCapability(auth, 'APPOINTMENT_WAITLIST_MANAGE', 'WRITE', entry.branchId);

    const expiresAt = new Date(Date.now() + config.waitlistOfferExpiryMinutes * 60000);
    const offer = await prisma.$transaction(async (tx) => {
      const created = await tx.appointmentWaitlistOffer.create({
        data: { waitlistId, slotId, status: 'OFFERED', expiresAt },
      });
      await tx.appointmentWaitlist.update({ where: { id: waitlistId }, data: { status: 'OFFERED' } });
      return created;
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'WAITLIST_SLOT_OFFERED',
      entityType: 'AppointmentWaitlistOffer',
      entityId: offer.id,
      requestId: meta.requestId,
      metadata: { slotId, expiresAt: expiresAt.toISOString() },
    });
    return offer;
  }

  public async expireOffers(organizationId?: string): Promise<{ expiredCount: number }> {
    const now = new Date();
    const expired = await prisma.appointmentWaitlistOffer.findMany({
      where: {
        status: 'OFFERED',
        expiresAt: { lte: now },
        ...(organizationId ? { waitlist: { organizationId } } : {}),
      },
      select: { id: true, waitlistId: true },
    });
    for (const offer of expired) {
      await prisma.$transaction(async (tx) => {
        await tx.appointmentWaitlistOffer.update({
          where: { id: offer.id },
          data: { status: 'EXPIRED' },
        });
        await tx.appointmentWaitlist.updateMany({
          where: { id: offer.waitlistId, status: 'OFFERED' },
          data: { status: 'EXPIRED' },
        });
      });
    }
    return { expiredCount: expired.length };
  }
}

export const appointmentWaitlistService = new AppointmentWaitlistService();
