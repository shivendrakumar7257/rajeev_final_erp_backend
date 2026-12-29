import { connectDatabase, disconnectDatabase } from '../config/database.js';
import { logger } from '../config/logger.js';
import { documentReminderService } from '../modules/hrms/documents/document-reminder.service.js';

async function main(): Promise<void> {
  await connectDatabase();
  try {
    const summary = await documentReminderService.processReminders();
    logger.info({ summary }, 'HRMS document expiry reminder job completed');
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  } finally {
    await disconnectDatabase();
  }
}

main().catch((err) => {
  logger.error(
    { err: err instanceof Error ? { name: err.name, message: err.message } : undefined },
    'HRMS document expiry reminder job failed',
  );
  process.exitCode = 1;
});
