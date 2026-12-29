import { connectDatabase, disconnectDatabase, prisma } from '../config/database.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { phase10NotificationService } from '../modules/hrms/phase10/phase10-notification.service.js';
import { runWithJobLock } from '../modules/hrms/phase10/phase10.helpers.js';

async function main(): Promise<void> {
  await connectDatabase();
  try {
    const now = new Date();
    const result = await runWithJobLock(
      'hrms_approval_reminders',
      `rem-worker:${process.pid}`,
      5 * 60 * 1000,
      async () => {
        const steps = await prisma.approvalRequestStep.findMany({
          where: {
            status: 'IN_REVIEW',
            assignedUserId: { not: null },
            reminderSentCount: { lt: 3 },
            OR: [{ escalateAt: { lte: now } }, { dueAt: { lte: now } }],
          },
          include: { approvalRequest: true },
          take: env.HRMS_APPROVAL_REMINDER_BATCH_SIZE,
        });
        let reminded = 0;
        for (const s of steps) {
          if (!s.assignedUserId) continue;
          await phase10NotificationService.notifyPostCommit({
            organizationId: s.approvalRequest.organizationId,
            recipientUserId: s.assignedUserId,
            eventType: 'APPROVAL_REMINDER',
            title: `Reminder: Approval Pending (${s.approvalRequest.requestType})`,
            message: `Action required on approval step "${s.stepName}".`,
            entityType: 'ApprovalRequest',
            entityId: s.approvalRequestId,
            idempotencyKey: `reminder:${s.id}:${s.reminderSentCount}`,
          });
          await prisma.approvalRequestStep.update({
            where: { id: s.id },
            data: { reminderSentCount: { increment: 1 }, lastReminderSentAt: now },
          });
          reminded += 1;
        }
        return { reminded };
      },
    );
    logger.info({ result }, 'HRMS approval reminder processing finished');
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } finally {
    await disconnectDatabase();
  }
}

main().catch((err) => {
  logger.error({ err: err instanceof Error ? err.message : err }, 'Approval reminder job failed');
  process.exitCode = 1;
});
