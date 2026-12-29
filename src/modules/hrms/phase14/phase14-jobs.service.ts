import os from 'node:os';
import { prisma } from '../../../config/database.js';
import { addDaysToIsoDate, getTodayIsoDateUtc, parseIsoDateOnly } from '../hrms.constants.js';
import { runWithJobLock } from '../phase10/phase10.helpers.js';

const WORKER_ID = `${os.hostname()}:${process.pid}`;

export class Phase14JobsService {
  public async processAssetWarrantyReminders(options: { dryRun?: boolean; lookaheadDays?: number } = {}) {
    return runWithJobLock('phase14:asset-warranty-reminders', WORKER_ID, 5 * 60 * 1000, async () => {
      const todayIso = getTodayIsoDateUtc();
      const limit = parseIsoDateOnly(addDaysToIsoDate(todayIso, options.lookaheadDays ?? 30));
      const expiring = await prisma.companyAsset.count({
        where: { warrantyExpiry: { gte: parseIsoDateOnly(todayIso), lte: limit } },
      });
      return { dryRun: Boolean(options.dryRun), expiringWarranties: expiring };
    });
  }

  public async processTrainingCertificateExpiries(options: { dryRun?: boolean; lookaheadDays?: number } = {}) {
    return runWithJobLock('phase14:training-cert-expiries', WORKER_ID, 5 * 60 * 1000, async () => {
      const todayIso = getTodayIsoDateUtc();
      const limit = parseIsoDateOnly(addDaysToIsoDate(todayIso, options.lookaheadDays ?? 30));
      const expiring = await prisma.trainingCertificate.count({
        where: { expiryDate: { gte: parseIsoDateOnly(todayIso), lte: limit } },
      });
      return { dryRun: Boolean(options.dryRun), expiringCertificates: expiring };
    });
  }

  public async processScheduledAnnouncements(options: { dryRun?: boolean } = {}) {
    return runWithJobLock('phase14:scheduled-announcements', WORKER_ID, 5 * 60 * 1000, async () => {
      const now = new Date();
      const due = await prisma.announcement.findMany({
        where: { status: 'SCHEDULED', publishAt: { lte: now } },
        select: { id: true },
        take: 100,
      });
      const expired = await prisma.announcement.findMany({
        where: { status: 'PUBLISHED', expiresAt: { lt: now } },
        select: { id: true },
        take: 100,
      });
      if (!options.dryRun) {
        if (due.length > 0) {
          await prisma.announcement.updateMany({
            where: { id: { in: due.map((a) => a.id) }, status: 'SCHEDULED' },
            data: { status: 'PUBLISHED', publishedAt: now },
          });
        }
        if (expired.length > 0) {
          await prisma.announcement.updateMany({
            where: { id: { in: expired.map((a) => a.id) }, status: 'PUBLISHED' },
            data: { status: 'EXPIRED' },
          });
        }
      }
      return { dryRun: Boolean(options.dryRun), published: due.length, expired: expired.length };
    });
  }

  public async processGrievanceEscalationReminders(options: { dryRun?: boolean } = {}) {
    return runWithJobLock('phase14:grievance-escalation-reminders', WORKER_ID, 5 * 60 * 1000, async () => {
      const today = parseIsoDateOnly(getTodayIsoDateUtc());
      const overdue = await prisma.employeeGrievance.count({
        where: {
          status: { in: ['SUBMITTED', 'ACKNOWLEDGED', 'UNDER_REVIEW', 'INVESTIGATING', 'WAITING_FOR_RESPONSE', 'REOPENED'] },
          resolutionDeadline: { lt: today },
        },
      });
      return { dryRun: Boolean(options.dryRun), overdueGrievances: overdue };
    });
  }
}

export const phase14JobsService = new Phase14JobsService();
