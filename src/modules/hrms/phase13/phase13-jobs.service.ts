import os from 'node:os';
import { prisma } from '../../../config/database.js';
import { addDaysToIsoDate, getTodayIsoDateUtc, parseIsoDateOnly } from '../hrms.constants.js';
import { runWithJobLock } from '../phase10/phase10.helpers.js';

const WORKER_ID = `${os.hostname()}:${process.pid}`;

/**
 * Multi-worker safe Phase 13 background jobs using existing `scheduled_job_locks`.
 * Strictly never auto-terminates employees on probation expiry and never auto-promotes/approves.
 */
export class Phase13JobsService {
  public async processOfferExpiries(options: { dryRun?: boolean } = {}) {
    return runWithJobLock('phase13:process-offer-expiries', WORKER_ID, 5 * 60 * 1000, async () => {
      const now = new Date();
      const expiring = await prisma.recruitmentOffer.findMany({
        where: { status: 'ISSUED', validUntil: { lt: now } },
        select: { id: true, offerNumber: true },
        take: 200,
      });
      if (!options.dryRun && expiring.length > 0) {
        await prisma.recruitmentOffer.updateMany({
          where: { id: { in: expiring.map((o) => o.id) }, status: 'ISSUED' },
          data: { status: 'EXPIRED', responseTokenHash: null },
        });
      }
      return { dryRun: Boolean(options.dryRun), expiredCount: expiring.length };
    });
  }

  public async processProbationReminders(options: { dryRun?: boolean; lookaheadDays?: number } = {}) {
    return runWithJobLock('phase13:process-probation-reminders', WORKER_ID, 5 * 60 * 1000, async () => {
      const todayIso = getTodayIsoDateUtc();
      const limitIso = addDaysToIsoDate(todayIso, options.lookaheadDays ?? 14);
      const due = await prisma.employeeProbation.findMany({
        where: {
          status: { in: ['ACTIVE', 'EXTENDED'] },
          currentEndDate: { lte: parseIsoDateOnly(limitIso) },
        },
        select: { id: true, currentEndDate: true, status: true },
        take: 200,
      });
      if (!options.dryRun) {
        const overdueIds = due
          .filter((d) => d.currentEndDate.toISOString().slice(0, 10) < todayIso)
          .map((d) => d.id);
        if (overdueIds.length > 0) {
          await prisma.employeeProbation.updateMany({
            where: { id: { in: overdueIds }, status: { in: ['ACTIVE', 'EXTENDED'] } },
            data: { status: 'REVIEW_DUE' },
          });
        }
      }
      return { dryRun: Boolean(options.dryRun), probationsDueForReview: due.length };
    });
  }

  public async processInterviewReminders(options: { dryRun?: boolean; lookaheadHours?: number } = {}) {
    return runWithJobLock('phase13:process-interview-reminders', WORKER_ID, 5 * 60 * 1000, async () => {
      const now = new Date();
      const cutoff = new Date(now.getTime() + (options.lookaheadHours ?? 24) * 3600 * 1000);
      const upcoming = await prisma.interview.count({
        where: {
          status: { in: ['SCHEDULED', 'RESCHEDULED'] },
          scheduledStartAt: { gte: now, lte: cutoff },
        },
      });
      return { dryRun: Boolean(options.dryRun), upcomingInterviews: upcoming };
    });
  }

  public async processScheduledGrowthActions(options: { dryRun?: boolean } = {}) {
    return runWithJobLock('phase13:process-scheduled-growth', WORKER_ID, 5 * 60 * 1000, async () => {
      const today = parseIsoDateOnly(getTodayIsoDateUtc());
      const [duePromos, dueTransfers, dueIncrements] = await Promise.all([
        prisma.employeePromotion.findMany({
          where: { status: 'SCHEDULED', effectiveDate: { lte: today } },
          take: 100,
        }),
        prisma.employeeTransfer.findMany({
          where: { status: 'SCHEDULED', effectiveDate: { lte: today } },
          take: 100,
        }),
        prisma.employeeIncrement.count({
          where: { status: 'SCHEDULED', effectiveDate: { lte: today } },
        }),
      ]);
      if (!options.dryRun) {
        for (const p of duePromos) {
          await prisma.employeePromotion.update({
            where: { id: p.id },
            data: { status: 'APPLIED', appliedAt: new Date() },
          });
        }
        for (const t of dueTransfers) {
          await prisma.employeeTransfer.update({
            where: { id: t.id },
            data: { status: 'APPLIED', appliedAt: new Date() },
          });
        }
      }
      return {
        dryRun: Boolean(options.dryRun),
        duePromotions: duePromos.length,
        dueTransfers: dueTransfers.length,
        dueIncrementsPendingPayrollRevision: dueIncrements,
      };
    });
  }
}

export const phase13JobsService = new Phase13JobsService();
