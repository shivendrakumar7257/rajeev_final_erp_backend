import os from 'node:os';
import { prisma } from '../../../config/database.js';
import { env } from '../../../config/env.js';
import { diffDaysBetweenIsoDates, formatDateOnly, getTodayIsoDateUtc } from '../hrms.constants.js';
import { loanService } from '../loans/loan.service.js';
import { runWithJobLock } from '../phase10/phase10.helpers.js';
import { phase12NotificationService } from './phase12-notification.service.js';
import { phase12PayrollIntegrationService } from './phase12-payroll-integration.service.js';

const WORKER_ID = `${os.hostname()}:${process.pid}`;

/**
 * Multi-worker safe, idempotent Phase 12 background job runners reusing `scheduled_job_locks`.
 * Strictly never auto-approves, auto-disburses, auto-pays, or auto-files statutory returns.
 */
export class Phase12JobsService {
  public async prepareLoanRecoveries(options: { dryRun?: boolean; organizationId?: string; payrollPeriodId?: string; actorId?: string } = {}) {
    return runWithJobLock('phase12:prepare-loan-recoveries', WORKER_ID, 5 * 60 * 1000, async () => {
      if (options.organizationId && options.payrollPeriodId) {
        return loanService.reserveDueInstallmentsForPeriod(
          options.organizationId,
          options.payrollPeriodId,
          options.actorId ?? '00000000-0000-0000-0000-000000000000',
          Boolean(options.dryRun),
        );
      }
      const periods = await prisma.payrollPeriod.findMany({
        where: { status: 'OPEN', ...(options.organizationId ? { organizationId: options.organizationId } : {}) },
        take: env.HRMS_FINANCIAL_JOB_BATCH_SIZE,
      });
      let totalReserved = 0;
      let totalEligible = 0;
      for (const p of periods) {
        const res = await loanService.reserveDueInstallmentsForPeriod(
          p.organizationId,
          p.id,
          options.actorId ?? p.createdBy,
          Boolean(options.dryRun),
        );
        totalReserved += res.reserved;
        totalEligible += res.eligibleInstallments;
      }
      return { dryRun: Boolean(options.dryRun), periodsInspected: periods.length, totalEligible, totalReserved };
    });
  }

  public async prepareReimbursements(options: { dryRun?: boolean } = {}) {
    return runWithJobLock('phase12:prepare-reimbursements', WORKER_ID, 5 * 60 * 1000, async () => {
      const claims = await prisma.expenseClaim.findMany({
        where: {
          reimbursementMethod: 'THROUGH_PAYROLL',
          status: { in: ['APPROVED', 'PARTIALLY_APPROVED'] },
          outstandingAmount: { gt: 0 },
        },
        take: env.HRMS_FINANCIAL_JOB_BATCH_SIZE,
        select: { id: true, claimNumber: true, outstandingAmount: true },
      });
      return { dryRun: Boolean(options.dryRun), pendingPayrollReimbursements: claims.length };
    });
  }

  public async processBonusEligibility(options: { dryRun?: boolean } = {}) {
    return runWithJobLock('phase12:process-bonus-eligibility', WORKER_ID, 5 * 60 * 1000, async () => {
      const activePolicies = await prisma.bonusPolicyVersion.count({ where: { status: 'PUBLISHED' } });
      const pendingAwards = await prisma.employeeBonusAward.count({ where: { status: 'DRAFT' } });
      return { dryRun: Boolean(options.dryRun), activePublishedPolicies: activePolicies, draftAwardsPendingReview: pendingAwards };
    });
  }

  public async prepareStatutoryInputs(options: { dryRun?: boolean } = {}) {
    return runWithJobLock('phase12:prepare-statutory-inputs', WORKER_ID, 5 * 60 * 1000, async () => {
      const blocked = await prisma.payrollExternalInput.count({
        where: { status: { in: ['MISSING_REQUIRED', 'PENDING_VERIFICATION'] } },
      });
      const verifiedRules = await prisma.statutoryRuleVersion.count({
        where: { status: 'PUBLISHED', verificationState: 'VERIFIED' },
      });
      return { dryRun: Boolean(options.dryRun), verifiedPublishedRules: verifiedRules, blockedInputs: blocked };
    });
  }

  public async processComplianceReminders(options: { dryRun?: boolean } = {}) {
    return runWithJobLock('phase12:process-compliance-reminders', WORKER_ID, 5 * 60 * 1000, async () => {
      const todayIso = getTodayIsoDateUtc();
      const obligations = await prisma.complianceObligation.findMany({
        where: {
          status: { in: ['UPCOMING', 'DUE', 'OVERDUE', 'PARTIALLY_PAID'] },
        },
        take: env.HRMS_FINANCIAL_JOB_BATCH_SIZE,
      });

      let remindersSent = 0;
      let overdueDetected = 0;
      for (const obl of obligations) {
        const dueIso = formatDateOnly(obl.dueDate);
        const daysRemaining = diffDaysBetweenIsoDates(todayIso, dueIso);
        if (daysRemaining < 0) {
          overdueDetected += 1;
          if (!options.dryRun && obl.status !== 'OVERDUE') {
            await prisma.complianceObligation.update({ where: { id: obl.id }, data: { status: 'OVERDUE' } });
          }
        }
        if (
          !options.dryRun &&
          obl.responsibleUserId &&
          (env.HRMS_COMPLIANCE_REMINDER_DAYS_LIST.includes(daysRemaining) || daysRemaining < 0)
        ) {
          const key = `comp-rem:${obl.id}:${daysRemaining < 0 ? 'overdue' : `d${daysRemaining}`}`;
          const exists = await prisma.complianceReminder.findUnique({ where: { idempotencyKey: key } });
          if (!exists) {
            await prisma.complianceReminder.create({
              data: {
                obligationId: obl.id,
                reminderDays: daysRemaining,
                idempotencyKey: key,
                sentToUserId: obl.responsibleUserId,
              },
            });
            await phase12NotificationService.notifyPostCommit({
              organizationId: obl.organizationId,
              recipientUserId: obl.responsibleUserId,
              eventType: daysRemaining < 0 ? 'COMPLIANCE_OVERDUE' : 'COMPLIANCE_DUE_REMINDER',
              title: daysRemaining < 0 ? 'Overdue Compliance Obligation' : 'Upcoming Compliance Deadline',
              message: `Compliance obligation (${obl.obligationType} for ${obl.periodKey}) is ${daysRemaining < 0 ? 'overdue' : `due in ${daysRemaining} day(s)`}.`,
              entityType: 'ComplianceObligation',
              entityId: obl.id,
              idempotencyKey: key,
            });
            remindersSent += 1;
          }
        }
      }
      return { dryRun: Boolean(options.dryRun), inspectedObligations: obligations.length, overdueDetected, remindersSent };
    });
  }

  public async reconcileFinancialInputs(options: { dryRun?: boolean; organizationId?: string } = {}) {
    return runWithJobLock('phase12:reconcile-financial-inputs', WORKER_ID, 5 * 60 * 1000, async () => {
      if (options.organizationId) {
        return {
          dryRun: Boolean(options.dryRun),
          ...(await phase12PayrollIntegrationService.reconcileFinancialInputs(options.organizationId)),
        };
      }
      const orgs = await prisma.organization.findMany({ select: { id: true } });
      const results = [];
      for (const o of orgs) {
        results.push({
          organizationId: o.id,
          ...(await phase12PayrollIntegrationService.reconcileFinancialInputs(o.id)),
        });
      }
      return { dryRun: Boolean(options.dryRun), organizationsChecked: results.length, results };
    });
  }
}

export const phase12JobsService = new Phase12JobsService();
