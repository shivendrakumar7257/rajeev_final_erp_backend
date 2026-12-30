import os from 'node:os';
import { prisma } from '../../config/database.js';
import { communicationOutboxService } from '../communication-management/communication-outbox.service.js';
import { storeCartService } from '../medicine-store/store-cart.service.js';
import { storeInventoryService } from '../medicine-store/store-inventory.service.js';
import { storeOrdersService } from '../medicine-store/store-orders.service.js';
import { academyEnrolmentsService } from '../wellness-academy/academy-enrolments.service.js';
import { websiteBlogsService } from './website-blogs.service.js';
import { websiteMediaService } from './website-media.service.js';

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

export class WebsiteJobsService {
  public async runAll(organizationId: string, dryRun = false) {
    const results = [];
    results.push(
      await withJobLock(`website:publish-scheduled-blogs:${organizationId}`, 60, async () =>
        dryRun ? { dryRun: true } : await websiteBlogsService.publishDueScheduledBlogs(),
      ),
    );
    results.push(
      await withJobLock(`website:cleanup-abandoned-media:${organizationId}`, 120, async () =>
        dryRun ? { dryRun: true } : await websiteMediaService.cleanupAbandonedUploads(organizationId),
      ),
    );
    results.push(
      await withJobLock(`store:expire-carts-guests:${organizationId}`, 60, async () =>
        dryRun ? { dryRun: true } : await storeCartService.expireStaleCartsAndGuests(),
      ),
    );
    results.push(
      await withJobLock(`store:release-reservations:${organizationId}`, 60, async () =>
        dryRun ? { dryRun: true } : await storeOrdersService.releaseExpiredReservations(),
      ),
    );
    results.push(
      await withJobLock(`store:review-expired-batches:${organizationId}`, 120, async () =>
        dryRun ? { dryRun: true } : await storeInventoryService.reviewExpiredBatches(),
      ),
    );
    results.push(
      await withJobLock(`academy:expire-enrolments:${organizationId}`, 60, async () =>
        dryRun ? { dryRun: true } : await academyEnrolmentsService.expireDueEnrolments(),
      ),
    );
    results.push(
      await withJobLock(`website:comm-outbox:${organizationId}`, 120, async () =>
        dryRun ? { dryRun: true } : await communicationOutboxService.processDueMessages(organizationId, 50),
      ),
    );
    return results;
  }
}

export const websiteJobsService = new WebsiteJobsService();
