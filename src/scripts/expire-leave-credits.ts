import { connectDatabase, disconnectDatabase } from '../config/database.js';
import { logger } from '../config/logger.js';
import { leaveLedgerService } from '../modules/hrms/leaves/leave-ledger.service.js';
import { overtimeService } from '../modules/hrms/overtime/overtime.service.js';

async function main(): Promise<void> {
  const dryRun = process.argv.includes('--dry-run');
  await connectDatabase();
  try {
    const leaveRes = await leaveLedgerService.expireCredits({ dryRun });
    const compOffRes = dryRun ? { skippedDryRun: true } : await overtimeService.expireCompOffCredits();
    const out = { leaveRes, compOffRes };
    logger.info(out, 'HRMS leave and comp-off credit expiry finished');
    process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
  } finally {
    await disconnectDatabase();
  }
}

main().catch((err) => {
  logger.error({ err: err instanceof Error ? err.message : err }, 'Expire leave credits job failed');
  process.exitCode = 1;
});
