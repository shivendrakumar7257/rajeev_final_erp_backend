import os from 'node:os';
import { prisma } from '../../../config/database.js';
import { env } from '../../../config/env.js';
import { runWithJobLock } from '../phase10/phase10.helpers.js';
import { dAdd, dSub, formatMoney, ZERO } from './payroll-decimal.js';
import { payslipsService } from './payslips.service.js';

const DEFAULT_WORKER_ID = `${os.hostname()}:${process.pid}`;

/**
 * Multi-worker safe, idempotent background job runners reusing `scheduled_job_locks`.
 * STRICTLY never auto-approves, auto-locks, auto-transfers funds, or marks salaries paid.
 */
export class PayrollJobsService {
  public async validatePayroll(options: { dryRun?: boolean; batchSize?: number } = {}) {
    const batchSize = options.batchSize ?? env.PAYROLL_JOB_BATCH_SIZE;
    return runWithJobLock('payroll:validate', DEFAULT_WORKER_ID, 5 * 60 * 1000, async () => {
      const runs = await prisma.payrollRun.findMany({
        where: { status: { in: ['DRAFT', 'VALIDATING', 'CALCULATED'] } },
        take: batchSize,
        include: { employees: { select: { hasBlockers: true } } },
      });

      const stats = {
        dryRun: Boolean(options.dryRun),
        inspectedRuns: runs.length,
        runsWithBlockers: 0,
        totalBlockedEmployees: 0,
      };

      for (const r of runs) {
        const blocked = r.employees.filter((e) => e.hasBlockers).length;
        if (blocked > 0) {
          stats.runsWithBlockers += 1;
          stats.totalBlockedEmployees += blocked;
        }
      }
      return stats;
    });
  }

  public async processPayrollJobs(options: { dryRun?: boolean; batchSize?: number } = {}) {
    const batchSize = options.batchSize ?? env.PAYROLL_JOB_BATCH_SIZE;
    return runWithJobLock('payroll:process-jobs', DEFAULT_WORKER_ID, 5 * 60 * 1000, async () => {
      const jobs = await prisma.payrollJob.findMany({
        where: { status: 'QUEUED' },
        orderBy: { createdAt: 'asc' },
        take: batchSize,
      });

      if (options.dryRun) {
        return { dryRun: true, queuedJobs: jobs.length, processed: 0 };
      }

      let processed = 0;
      for (const job of jobs) {
        await prisma.payrollJob.update({
          where: { id: job.id },
          data: { status: 'RUNNING', startedAt: new Date(), attempts: { increment: 1 } },
        });
        await prisma.payrollJob.update({
          where: { id: job.id },
          data: { status: 'COMPLETED', completedAt: new Date() },
        });
        processed += 1;
      }

      return { dryRun: false, queuedJobs: jobs.length, processed };
    });
  }

  public async generatePendingPayslips(options: { dryRun?: boolean; batchSize?: number } = {}) {
    const batchSize = options.batchSize ?? env.PAYSLIP_BULK_BATCH_SIZE;
    return runWithJobLock('payroll:generate-payslips', DEFAULT_WORKER_ID, 5 * 60 * 1000, async () => {
      const pending = await prisma.payrollRunEmployee.findMany({
        where: {
          payrollRun: { status: { in: ['LOCKED', 'PARTIALLY_PAID', 'PAID'] } },
          payslips: { none: { status: { in: ['GENERATED', 'PUBLISHED'] } } },
        },
        take: batchSize,
        select: { id: true, organizationId: true, payrollRunId: true },
      });

      if (options.dryRun) {
        return { dryRun: true, pendingCount: pending.length, generatedCount: 0 };
      }

      let generatedCount = 0;
      const errors: Array<{ payrollRunEmployeeId: string; error: string }> = [];
      for (const row of pending) {
        try {
          await payslipsService.generateForEmployee(
            {
              userId: '00000000-0000-0000-0000-000000000000',
              organizationId: row.organizationId,
              isSuperAdmin: true,
            },
            row.id,
            { publishImmediately: false },
            { requestId: 'scheduled-job', ipAddress: null, userAgent: 'payroll-job' },
          );
          generatedCount += 1;
        } catch (err) {
          errors.push({
            payrollRunEmployeeId: row.id,
            error: err instanceof Error ? err.message : 'Generation failed',
          });
        }
      }

      return { dryRun: false, pendingCount: pending.length, generatedCount, errors };
    });
  }

  public async processPayslipNotifications(options: { dryRun?: boolean; batchSize?: number } = {}) {
    const batchSize = options.batchSize ?? env.PAYSLIP_NOTIFICATION_BATCH_SIZE;
    return runWithJobLock('payroll:notifications', DEFAULT_WORKER_ID, 5 * 60 * 1000, async () => {
      const published = await prisma.payslip.findMany({
        where: {
          status: 'PUBLISHED',
          notifications: { none: { status: 'SENT' } },
        },
        take: batchSize,
        select: { id: true, organizationId: true },
      });

      if (options.dryRun) {
        return { dryRun: true, pendingNotifications: published.length, sentCount: 0 };
      }

      let sentCount = 0;
      let failedCount = 0;
      for (const s of published) {
        try {
          const res = await payslipsService.sendPublicationNotification(s.id, s.organizationId, false);
          if (res.sent) sentCount += 1;
        } catch {
          failedCount += 1;
        }
      }
      return { dryRun: false, pendingNotifications: published.length, sentCount, failedCount };
    });
  }

  public async reconcilePayments(options: { dryRun?: boolean; batchSize?: number } = {}) {
    const batchSize = options.batchSize ?? env.PAYROLL_JOB_BATCH_SIZE;
    return runWithJobLock('payroll:reconcile-payments', DEFAULT_WORKER_ID, 5 * 60 * 1000, async () => {
      const runs = await prisma.payrollRun.findMany({
        where: { status: { in: ['LOCKED', 'PARTIALLY_PAID', 'PAID'] } },
        take: batchSize,
        include: { employees: { include: { holds: { where: { status: 'HELD' } } } } },
      });

      const summaries = [];
      for (const run of runs) {
        let expected = ZERO;
        let paid = ZERO;
        let reversed = ZERO;
        let held = ZERO;
        let outstanding = ZERO;

        for (const e of run.employees) {
          expected = dAdd(expected, e.netPay);
          paid = dAdd(paid, e.paidAmount);
          reversed = dAdd(reversed, e.reversedAmount);
          const netPaid = dSub(e.paidAmount, e.reversedAmount);
          const out = dSub(e.netPay, netPaid);
          if (out.gt(0)) outstanding = dAdd(outstanding, out);
          if (e.isHeld) {
            const hAmt = e.holds.reduce((s, h) => dAdd(s, h.heldAmount), ZERO);
            held = dAdd(held, hAmt.gt(0) ? hAmt : out);
          }
        }
        const netDisbursed = dSub(paid, reversed);
        const variance = dSub(expected, dAdd(netDisbursed, outstanding));

        if (!options.dryRun) {
          await prisma.payrollReconciliation.create({
            data: {
              payrollRunId: run.id,
              expectedNetTotal: expected,
              totalPaid: paid,
              totalReversed: reversed,
              totalHeld: held,
              totalOutstanding: outstanding,
              variance,
              isBalanced: variance.isZero(),
              reconciledBy: run.lockedBy ?? run.createdBy,
            },
          });
        }

        summaries.push({
          payrollRunId: run.id,
          payrollCode: run.payrollCode,
          variance: formatMoney(variance),
          isBalanced: variance.isZero(),
        });
      }

      return { dryRun: Boolean(options.dryRun), reconciledRuns: summaries.length, summaries };
    });
  }
}

export const payrollJobsService = new PayrollJobsService();
