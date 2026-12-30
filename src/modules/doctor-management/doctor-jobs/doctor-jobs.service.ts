import os from 'node:os';
import { prisma } from '../../../config/database.js';
import { doctorAvailabilityService } from '../doctor-availability/doctor-availability.service.js';
import { doctorEventsService } from '../doctor-events.service.js';
import { doctorSlotsService } from '../doctor-slots/doctor-slots.service.js';
import {
  addDaysIso,
  formatDateOnly,
  getTodayIsoDateInTimezone,
  parseIsoDateOnly,
} from '../doctor.constants.js';

export interface JobRunResult {
  jobName: string;
  acquired: boolean;
  dryRun: boolean;
  summary: Record<string, unknown>;
}

/**
 * Database-backed idempotent scheduled job runner reusing existing ScheduledJobLock table.
 */
async function withJobLock(
  jobName: string,
  ttlSeconds: number,
  dryRun: boolean,
  fn: () => Promise<Record<string, unknown>>,
): Promise<JobRunResult> {
  const workerId = `${os.hostname()}:${process.pid}`;
  const now = new Date();
  const lockedUntil = new Date(now.getTime() + ttlSeconds * 1000);

  const acquired = await prisma.$transaction(async (tx) => {
    const existing = await tx.scheduledJobLock.findUnique({ where: { jobName } });
    if (existing && existing.lockedUntil > now) return false;
    await tx.scheduledJobLock.upsert({
      where: { jobName },
      create: { jobName, lockedUntil, lockedBy: workerId, lastStatus: 'RUNNING' },
      update: { lockedUntil, lockedBy: workerId, lastStatus: 'RUNNING' },
    });
    return true;
  });

  if (!acquired) {
    return { jobName, acquired: false, dryRun, summary: { skipped: 'LOCK_HELD_BY_ANOTHER_WORKER' } };
  }

  try {
    const summary = await fn();
    await prisma.scheduledJobLock.update({
      where: { jobName },
      data: { lockedUntil: new Date(), lastRunAt: new Date(), lastStatus: 'SUCCESS' },
    });
    return { jobName, acquired: true, dryRun, summary };
  } catch (err) {
    await prisma.scheduledJobLock.update({
      where: { jobName },
      data: { lockedUntil: new Date(), lastRunAt: new Date(), lastStatus: 'FAILED' },
    });
    throw err;
  }
}

export class DoctorJobsService {
  public async runRegistrationExpiryCheck(organizationId: string, daysAhead = 30, dryRun = false) {
    return withJobLock(`doctor:reg-expiry:${organizationId}`, 120, dryRun, async () => {
      const todayIso = getTodayIsoDateInTimezone();
      const cutoff = parseIsoDateOnly(addDaysIso(todayIso, daysAhead));
      const docs = await prisma.doctorProfile.findMany({
        where: {
          organizationId,
          archivedAt: null,
          registrationExpiryDate: { not: null, lte: cutoff },
        },
        include: { employee: { select: { userId: true } } },
      });

      if (!dryRun) {
        for (const d of docs) {
          await doctorEventsService.publish({
            organizationId,
            eventType: 'DOCTOR_REGISTRATION_EXPIRING',
            entityType: 'DoctorProfile',
            entityId: d.id,
            eventKey: `REG_EXPIRY:${d.id}:${todayIso}`,
            payload: {
              doctorId: d.id,
              doctorCode: d.doctorCode,
              expiryDate: d.registrationExpiryDate ? formatDateOnly(d.registrationExpiryDate) : null,
            },
            notifyUserIds: [d.employee.userId],
            notificationTitle: 'Medical Registration Expiry Approaching',
            notificationMessage: `Registration for ${d.doctorCode} expires on ${d.registrationExpiryDate ? formatDateOnly(d.registrationExpiryDate) : 'soon'}.`,
          });
        }
      }
      return { matchedDoctors: docs.length, remindersPublished: dryRun ? 0 : docs.length };
    });
  }

  public async runDocumentExpiryCheck(organizationId: string, daysAhead = 30, dryRun = false) {
    return withJobLock(`doctor:doc-expiry:${organizationId}`, 120, dryRun, async () => {
      const todayIso = getTodayIsoDateInTimezone();
      const cutoff = parseIsoDateOnly(addDaysIso(todayIso, daysAhead));
      const docs = await prisma.doctorProfessionalDocument.findMany({
        where: {
          organizationId,
          isLatestVersion: true,
          archivedAt: null,
          expiryDate: { not: null, lte: cutoff },
        },
        include: { doctor: { include: { employee: { select: { userId: true } } } } },
      });

      if (!dryRun) {
        for (const d of docs) {
          await doctorEventsService.publish({
            organizationId,
            eventType: 'DOCTOR_DOCUMENT_EXPIRING',
            entityType: 'DoctorProfessionalDocument',
            entityId: d.id,
            eventKey: `DOC_EXPIRY:${d.id}:${todayIso}`,
            payload: {
              doctorId: d.doctorId,
              documentCategory: d.documentCategory,
              expiryDate: d.expiryDate ? formatDateOnly(d.expiryDate) : null,
            },
            notifyUserIds: [d.doctor.employee.userId],
            notificationTitle: 'Professional Document Expiry Approaching',
            notificationMessage: `Document (${d.documentCategory}) expires on ${d.expiryDate ? formatDateOnly(d.expiryDate) : 'soon'}.`,
          });
        }
      }
      return { matchedDocuments: docs.length, remindersPublished: dryRun ? 0 : docs.length };
    });
  }

  public async runExpireSlotHolds(organizationId?: string, dryRun = false) {
    const key = organizationId ? `doctor:expire-holds:${organizationId}` : 'doctor:expire-holds:all';
    return withJobLock(key, 60, dryRun, async () => {
      if (dryRun) {
        const count = await prisma.doctorSlotHold.count({
          where: {
            ...(organizationId ? { organizationId } : {}),
            status: 'ACTIVE',
            expiresAt: { lte: new Date() },
          },
        });
        return { wouldExpire: count };
      }
      return doctorSlotsService.expireStaleHolds(organizationId);
    });
  }

  public async runLeaveSync(organizationId: string, actorId: string, daysAhead = 30, dryRun = false) {
    return withJobLock(`doctor:leave-sync:${organizationId}`, 120, dryRun, async () => {
      const todayIso = getTodayIsoDateInTimezone();
      const endIso = addDaysIso(todayIso, daysAhead);
      if (dryRun) {
        return { dryRun: true, fromDate: todayIso, toDate: endIso };
      }
      return doctorAvailabilityService.syncApprovedLeavesForOrganization(
        organizationId,
        actorId,
        todayIso,
        endIso,
      );
    });
  }
}

export const doctorJobsService = new DoctorJobsService();
