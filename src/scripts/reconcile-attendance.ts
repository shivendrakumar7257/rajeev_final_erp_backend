import { connectDatabase, disconnectDatabase, prisma } from '../config/database.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { formatDateOnly } from '../modules/hrms/hrms.constants.js';
import { effectiveAttendanceService } from '../modules/hrms/phase10/effective-attendance.service.js';
import { runWithJobLock } from '../modules/hrms/phase10/phase10.helpers.js';

async function main(): Promise<void> {
  await connectDatabase();
  try {
    const result = await runWithJobLock(
      'hrms_reconcile_attendance',
      `recon-worker:${process.pid}`,
      10 * 60 * 1000,
      async () => {
        const days = await prisma.attendanceDay.findMany({
          take: env.HRMS_RECONCILIATION_BATCH_SIZE,
          orderBy: { updatedAt: 'desc' },
          select: { organizationId: true, employeeProfileId: true, dutyDate: true },
        });
        let reconciled = 0;
        for (const d of days) {
          const res = await effectiveAttendanceService.resolveEmployeeDay(
            d.organizationId,
            d.employeeProfileId,
            formatDateOnly(d.dutyDate),
          );
          if (res) reconciled += 1;
        }
        return { scanned: days.length, reconciled };
      },
    );
    logger.info({ result }, 'HRMS attendance reconciliation finished');
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } finally {
    await disconnectDatabase();
  }
}

main().catch((err) => {
  logger.error({ err: err instanceof Error ? err.message : err }, 'Attendance reconciliation job failed');
  process.exitCode = 1;
});
