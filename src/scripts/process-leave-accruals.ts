import { connectDatabase, disconnectDatabase } from '../config/database.js';
import { logger } from '../config/logger.js';
import { leaveLedgerService } from '../modules/hrms/leaves/leave-ledger.service.js';

async function main(): Promise<void> {
  const periodKey = process.argv[2] ?? new Date().toISOString().slice(0, 7);
  const dryRun = process.argv.includes('--dry-run');
  await connectDatabase();
  try {
    const result = await leaveLedgerService.processAccruals({ periodKey, dryRun });
    logger.info({ result }, 'HRMS leave accrual processing finished');
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } finally {
    await disconnectDatabase();
  }
}

main().catch((err) => {
  logger.error({ err: err instanceof Error ? err.message : err }, 'Leave accrual job failed');
  process.exitCode = 1;
});
