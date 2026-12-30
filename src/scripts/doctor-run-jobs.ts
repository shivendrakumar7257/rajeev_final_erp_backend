import 'dotenv/config';
import { connectDatabase, disconnectDatabase, prisma } from '../config/database.js';
import { doctorJobsService } from '../modules/doctor-management/doctor-jobs/doctor-jobs.service.js';

/**
 * Manual / cron CLI runner for Doctor Management idempotent background jobs.
 * Usage:
 *   npm run doctor:run-jobs -- --job=expire-holds [--dry-run]
 *   npm run doctor:run-jobs -- --job=reg-expiry --orgId=<uuid> [--days=30] [--dry-run]
 *   npm run doctor:run-jobs -- --job=doc-expiry --orgId=<uuid> [--days=30] [--dry-run]
 *   npm run doctor:run-jobs -- --job=leave-sync --orgId=<uuid> --actorId=<uuid> [--days=30] [--dry-run]
 */
function parseArgs(argv: string[]) {
  const args = new Map<string, string>();
  for (const raw of argv) {
    if (!raw.startsWith('--')) continue;
    const [k, v] = raw.slice(2).split('=');
    if (k) args.set(k, v ?? 'true');
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const job = args.get('job');
  const dryRun = args.get('dry-run') === 'true';
  const days = Number(args.get('days') ?? '30');
  let orgId = args.get('orgId');
  const actorId = args.get('actorId');

  await connectDatabase();
  try {
    if (job === 'expire-holds') {
      const res = await doctorJobsService.runExpireSlotHolds(orgId, dryRun);
      process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
      return;
    }

    if (!orgId) {
      const org = await prisma.organization.findFirst({ select: { id: true } });
      orgId = org?.id;
    }
    if (!orgId) {
      throw new Error('No organization found. Pass --orgId=<uuid>.');
    }

    if (job === 'reg-expiry') {
      const res = await doctorJobsService.runRegistrationExpiryCheck(orgId, days, dryRun);
      process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
      return;
    }
    if (job === 'doc-expiry') {
      const res = await doctorJobsService.runDocumentExpiryCheck(orgId, days, dryRun);
      process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
      return;
    }
    if (job === 'leave-sync') {
      if (!actorId) throw new Error('--actorId=<uuid> is required for leave-sync');
      const res = await doctorJobsService.runLeaveSync(orgId, actorId, days, dryRun);
      process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
      return;
    }

    throw new Error('Unknown --job value. Expected: expire-holds | reg-expiry | doc-expiry | leave-sync');
  } finally {
    await disconnectDatabase();
  }
}

main().catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
