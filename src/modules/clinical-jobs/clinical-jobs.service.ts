import os from 'node:os';
import { prisma } from '../../config/database.js';
import { appointmentWaitlistService } from '../appointment-management/appointment-waitlist.service.js';
import { appointmentsService } from '../appointment-management/appointments.service.js';
import { communicationOutboxService } from '../communication-management/communication-outbox.service.js';
import { doctorSlotsService } from '../doctor-management/doctor-slots/doctor-slots.service.js';

async function withJobLock(
  jobName: string,
  ttlSeconds: number,
  fn: () => Promise<Record<string, unknown>>,
) {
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
  if (!acquired) return { jobName, acquired: false, skipped: 'LOCK_HELD' };

  try {
    const summary = await fn();
    await prisma.scheduledJobLock.update({
      where: { jobName },
      data: { lockedUntil: new Date(), lastRunAt: new Date(), lastStatus: 'SUCCESS' },
    });
    return { jobName, acquired: true, summary };
  } catch (err) {
    await prisma.scheduledJobLock.update({
      where: { jobName },
      data: { lockedUntil: new Date(), lastRunAt: new Date(), lastStatus: 'FAILED' },
    });
    throw err;
  }
}

export class ClinicalJobsService {
  public async runAll(organizationId: string, dryRun = false) {
    const results = [];
    results.push(
      await withJobLock(`clinical:expire-holds:${organizationId}`, 60, async () =>
        dryRun ? { dryRun: true } : await doctorSlotsService.expireStaleHolds(organizationId),
      ),
    );
    results.push(
      await withJobLock(`clinical:expire-waitlist:${organizationId}`, 60, async () =>
        dryRun ? { dryRun: true } : await appointmentWaitlistService.expireOffers(organizationId),
      ),
    );
    results.push(
      await withJobLock(`clinical:leave-affected:${organizationId}`, 120, async () =>
        dryRun ? { dryRun: true } : await appointmentsService.detectLeaveAffectedBookings(organizationId),
      ),
    );
    results.push(
      await withJobLock(`clinical:comm-outbox:${organizationId}`, 120, async () =>
        dryRun ? { dryRun: true } : await communicationOutboxService.processDueMessages(organizationId, 50),
      ),
    );
    return results;
  }
}

export const clinicalJobsService = new ClinicalJobsService();
