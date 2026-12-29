import { connectDatabase, disconnectDatabase, prisma } from '../config/database.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { overtimeService } from '../modules/hrms/overtime/overtime.service.js';
import { runWithJobLock } from '../modules/hrms/phase10/phase10.helpers.js';

async function main(): Promise<void> {
  await connectDatabase();
  try {
    const result = await runWithJobLock(
      'hrms_process_overtime',
      `ot-worker:${process.pid}`,
      10 * 60 * 1000,
      async () => {
        const days = await prisma.attendanceDay.findMany({
          where: { finalizedAt: { not: null } },
          take: env.HRMS_RECONCILIATION_BATCH_SIZE,
          orderBy: { finalizedAt: 'desc' },
          select: { id: true, organizationId: true },
        });
        let detected = 0;
        for (const d of days) {
          const r = await overtimeService.detectForAttendanceDay(d.organizationId, d.id);
          if (r) detected += 1;
        }
        return { scannedDays: days.length, detected };
      },
    );
    logger.info({ result }, 'HRMS overtime processing finished');
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } finally {
    await disconnectDatabase();
  }
}

main().catch((err) => {
  logger.error({ err: err instanceof Error ? err.message : err }, 'Overtime processing job failed');
  process.exitCode = 1;
});
