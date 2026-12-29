import os from 'node:os';
import { prisma } from '../../../config/database.js';
import { env } from '../../../config/env.js';
import { emailService } from '../../../services/email/email.service.js';
import { auditService } from '../../audit/audit.service.js';
import {
  diffDaysBetweenIsoDates,
  formatDateOnly,
  getIsoDateInTimezone,
  isPrismaUniqueError,
} from '../hrms.constants.js';

const JOB_NAME = 'hrms_document_expiry_reminders';
const LOCK_DURATION_MS = 10 * 60 * 1000;

export interface ReminderRunSummary {
  skippedDueToLock: boolean;
  referenceDate: string;
  reminderIntervals: number[];
  evaluatedDocuments: number;
  evaluatedRegistrations: number;
  sentCount: number;
  failedCount: number;
  duplicateSkippedCount: number;
}

/**
 * Multi-worker safe, idempotent document and professional registration expiry reminder processor.
 * Uses PostgreSQL `scheduled_job_locks` and `document_expiry_reminder_logs` unique constraints
 * so concurrent PM2 workers or repeated cron runs never emit duplicate emails.
 */
export class DocumentReminderService {
  private async acquireJobLock(workerId: string): Promise<boolean> {
    const now = new Date();
    const lockUntil = new Date(now.getTime() + LOCK_DURATION_MS);

    const rows = await prisma.$queryRaw<Array<{ locked_by: string }>>`
      INSERT INTO "scheduled_job_locks" ("job_name", "locked_until", "locked_by", "updated_at")
      VALUES (${JOB_NAME}, ${lockUntil}::timestamptz, ${workerId}, NOW())
      ON CONFLICT ("job_name") DO UPDATE
      SET "locked_until" = ${lockUntil}::timestamptz,
          "locked_by" = ${workerId},
          "updated_at" = NOW()
      WHERE "scheduled_job_locks"."locked_until" < ${now}::timestamptz
      RETURNING "locked_by"
    `;
    return rows.length > 0 && rows[0]?.locked_by === workerId;
  }

  private async releaseJobLock(workerId: string, status: string): Promise<void> {
    await prisma.scheduledJobLock.updateMany({
      where: { jobName: JOB_NAME, lockedBy: workerId },
      data: {
        lockedUntil: new Date(0),
        lastRunAt: new Date(),
        lastStatus: status,
      },
    });
  }

  public async processReminders(options: {
    referenceDate?: Date;
    reminderIntervals?: number[];
    organizationId?: string;
    workerId?: string;
  } = {}): Promise<ReminderRunSummary> {
    const workerId = options.workerId ?? `${os.hostname()}:${process.pid}`;
    const reminderIntervals = options.reminderIntervals ?? env.HRMS_DOCUMENT_REMINDER_DAYS_LIST;
    const referenceDate = options.referenceDate ?? new Date();
    const todayIso = getIsoDateInTimezone(referenceDate, env.HRMS_REMINDER_TIMEZONE);

    const summary: ReminderRunSummary = {
      skippedDueToLock: false,
      referenceDate: todayIso,
      reminderIntervals,
      evaluatedDocuments: 0,
      evaluatedRegistrations: 0,
      sentCount: 0,
      failedCount: 0,
      duplicateSkippedCount: 0,
    };

    const acquired = await this.acquireJobLock(workerId);
    if (!acquired) {
      summary.skippedDueToLock = true;
      return summary;
    }

    try {
      const intervalSet = new Set(reminderIntervals);

      // 1. Current active document versions with expiry dates
      const docs = await prisma.employeeDocument.findMany({
        where: {
          deletedAt: null,
          ...(options.organizationId ? { organizationId: options.organizationId } : {}),
          currentVersion: {
            expiryDate: { not: null },
          },
          employeeProfile: {
            user: { isActive: true },
          },
        },
        include: {
          category: { select: { categoryName: true } },
          currentVersion: {
            select: { id: true, expiryDate: true },
          },
          employeeProfile: {
            select: {
              id: true,
              employeeCode: true,
              organizationId: true,
              user: { select: { fullName: true, email: true } },
            },
          },
        },
      });

      summary.evaluatedDocuments = docs.length;

      for (const doc of docs) {
        if (!doc.currentVersion?.expiryDate) continue;
        const expiryIso = formatDateOnly(doc.currentVersion.expiryDate);
        const daysUntil = diffDaysBetweenIsoDates(todayIso, expiryIso);
        const matchedInterval = intervalSet.has(daysUntil)
          ? daysUntil
          : daysUntil < 0 && intervalSet.has(0)
            ? 0
            : null;
        if (matchedInterval === null) continue;

        await this.dispatchReminderOnce(summary, {
          organizationId: doc.employeeProfile.organizationId,
          entityType: 'DOCUMENT_VERSION',
          entityId: doc.currentVersion.id,
          employeeProfileId: doc.employeeProfile.id,
          employeeCode: doc.employeeProfile.employeeCode,
          fullName: doc.employeeProfile.user.fullName,
          recipientEmail: doc.employeeProfile.user.email,
          itemType: 'DOCUMENT',
          itemTitle: `${doc.category.categoryName}: ${doc.title}`,
          targetExpiryDate: doc.currentVersion.expiryDate,
          expiryIso,
          daysUntilExpiry: daysUntil,
          reminderDaysBefore: matchedInterval,
        });
      }

      // 2. Professional registrations with expiry dates
      const regs = await prisma.employeeProfessionalRegistration.findMany({
        where: {
          deletedAt: null,
          expiryDate: { not: null },
          ...(options.organizationId ? { organizationId: options.organizationId } : {}),
          employeeProfile: {
            user: { isActive: true },
          },
        },
        include: {
          employeeProfile: {
            select: {
              id: true,
              employeeCode: true,
              organizationId: true,
              user: { select: { fullName: true, email: true } },
            },
          },
        },
      });

      summary.evaluatedRegistrations = regs.length;

      for (const reg of regs) {
        if (!reg.expiryDate) continue;
        const expiryIso = formatDateOnly(reg.expiryDate);
        const daysUntil = diffDaysBetweenIsoDates(todayIso, expiryIso);
        const matchedInterval = intervalSet.has(daysUntil)
          ? daysUntil
          : daysUntil < 0 && intervalSet.has(0)
            ? 0
            : null;
        if (matchedInterval === null) continue;

        await this.dispatchReminderOnce(summary, {
          organizationId: reg.employeeProfile.organizationId,
          entityType: 'PROFESSIONAL_REGISTRATION',
          entityId: reg.id,
          employeeProfileId: reg.employeeProfile.id,
          employeeCode: reg.employeeProfile.employeeCode,
          fullName: reg.employeeProfile.user.fullName,
          recipientEmail: reg.employeeProfile.user.email,
          itemType: 'PROFESSIONAL_REGISTRATION',
          itemTitle: `${reg.registrationType} (${reg.registrationNumber})`,
          targetExpiryDate: reg.expiryDate,
          expiryIso,
          daysUntilExpiry: daysUntil,
          reminderDaysBefore: matchedInterval,
        });
      }

      await this.releaseJobLock(workerId, 'COMPLETED');
      return summary;
    } catch (err) {
      await this.releaseJobLock(workerId, 'FAILED').catch(() => undefined);
      throw err;
    }
  }

  private async dispatchReminderOnce(
    summary: ReminderRunSummary,
    params: {
      organizationId: string;
      entityType: 'DOCUMENT_VERSION' | 'PROFESSIONAL_REGISTRATION';
      entityId: string;
      employeeProfileId: string;
      employeeCode: string;
      fullName: string;
      recipientEmail: string;
      itemType: 'DOCUMENT' | 'PROFESSIONAL_REGISTRATION';
      itemTitle: string;
      targetExpiryDate: Date;
      expiryIso: string;
      daysUntilExpiry: number;
      reminderDaysBefore: number;
    },
  ): Promise<void> {
    let logId: string;
    try {
      const log = await prisma.documentExpiryReminderLog.create({
        data: {
          organizationId: params.organizationId,
          entityType: params.entityType,
          entityId: params.entityId,
          employeeProfileId: params.employeeProfileId,
          reminderDaysBefore: params.reminderDaysBefore,
          targetExpiryDate: params.targetExpiryDate,
          recipientEmail: params.recipientEmail,
          deliveryStatus: 'PENDING',
        },
        select: { id: true },
      });
      logId = log.id;
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        summary.duplicateSkippedCount += 1;
        return;
      }
      throw err;
    }

    const emailResult = await emailService.sendDocumentExpiryReminderEmail(params.recipientEmail, {
      fullName: params.fullName,
      employeeCode: params.employeeCode,
      itemType: params.itemType,
      itemTitle: params.itemTitle,
      expiryDate: params.expiryIso,
      daysUntilExpiry: params.daysUntilExpiry,
    });

    await prisma.documentExpiryReminderLog.update({
      where: { id: logId },
      data: {
        deliveryStatus: emailResult.accepted ? 'ACCEPTED' : 'FAILED',
        sanitizedFailureReason: emailResult.sanitizedFailureReason,
        sentAt: emailResult.accepted ? new Date() : null,
      },
    });

    if (emailResult.accepted) {
      summary.sentCount += 1;
    } else {
      summary.failedCount += 1;
    }

    await auditService.record({
      organizationId: params.organizationId,
      actorId: null,
      action: 'DOCUMENT_EXPIRY_REMINDER_SENT',
      entityType: params.entityType,
      entityId: params.entityId,
      metadata: {
        employeeProfileId: params.employeeProfileId,
        reminderDaysBefore: params.reminderDaysBefore,
        expiryDate: params.expiryIso,
        deliveryStatus: emailResult.accepted ? 'ACCEPTED' : 'FAILED',
      },
    });
  }
}

export const documentReminderService = new DocumentReminderService();
