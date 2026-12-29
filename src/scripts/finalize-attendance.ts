import { connectDatabase, disconnectDatabase } from '../config/database.js';
import { logger } from '../config/logger.js';
import { attendanceFinalizationService } from '../modules/hrms/attendance/attendance-finalization.service.js';

async function main(): Promise<void> {
  await connectDatabase();
  try {
    const summary = await attendanceFinalizationService.finalize();
    logger.info({ summary }, 'HRMS attendance finalization job completed');
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  } finally {
    await disconnectDatabase();
  }
}

main().catch((err) => {
  logger.error(
    { err: err instanceof Error ? { name: err.name, message: err.message } : undefined },
    'HRMS attendance finalization job failed',
  );
  process.exitCode = 1;
});
