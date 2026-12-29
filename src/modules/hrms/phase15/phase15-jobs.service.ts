import os from 'node:os';
import { prisma } from '../../../config/database.js';
import { addDaysToIsoDate, getTodayIsoDateUtc, parseIsoDateOnly } from '../hrms.constants.js';
import { runWithJobLock } from '../phase10/phase10.helpers.js';

const WORKER_ID = `${os.hostname()}:${process.pid}`;

export class Phase15JobsService {
  public async processNoticePeriodReminders(options: { dryRun?: boolean; lookaheadDays?: number } = {}) {
    return runWithJobLock('phase15:notice-period-reminders', WORKER_ID, 5 * 60 * 1000, async () => {
      const todayIso = getTodayIsoDateUtc();
      const limit = parseIsoDateOnly(addDaysToIsoDate(todayIso, options.lookaheadDays ?? 7));
      const count = await prisma.employeeResignation.count({
        where: { status: 'SERVING_NOTICE', expectedLwd: { gte: parseIsoDateOnly(todayIso), lte: limit } },
      });
      return { dryRun: Boolean(options.dryRun), noticeEndingSoon: count };
    });
  }

  public async processSettlementReminders(options: { dryRun?: boolean } = {}) {
    return runWithJobLock('phase15:settlement-reminders', WORKER_ID, 5 * 60 * 1000, async () => {
      const pending = await prisma.finalSettlement.count({
        where: { status: { in: ['DRAFT', 'CALCULATED', 'SUBMITTED', 'APPROVED', 'LOCKED', 'PARTIALLY_PAID'] } },
      });
      return { dryRun: Boolean(options.dryRun), pendingSettlements: pending };
    });
  }
}

export const phase15JobsService = new Phase15JobsService();
