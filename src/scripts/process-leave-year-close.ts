import { connectDatabase, disconnectDatabase, prisma } from '../config/database.js';
import { logger } from '../config/logger.js';
import { leaveLedgerService } from '../modules/hrms/leaves/leave-ledger.service.js';

async function main(): Promise<void> {
  const closingYearKey = process.argv[2] ?? String(new Date().getUTCFullYear() - 1);
  const nextYearKey = process.argv[3] ?? String(Number(closingYearKey) + 1);
  const dryRun = process.argv.includes('--dry-run');
  await connectDatabase();
  try {
    const orgs = await prisma.organization.findMany({ select: { id: true } });
    const results = [];
    for (const org of orgs) {
      results.push(
        await leaveLedgerService.processYearClose({
          organizationId: org.id,
          closingYearKey,
          nextYearKey,
          dryRun,
        }),
      );
    }
    logger.info({ results }, 'HRMS leave year close finished');
    process.stdout.write(`${JSON.stringify(results, null, 2)}\n`);
  } finally {
    await disconnectDatabase();
  }
}

main().catch((err) => {
  logger.error({ err: err instanceof Error ? err.message : err }, 'Leave year close job failed');
  process.exitCode = 1;
});
