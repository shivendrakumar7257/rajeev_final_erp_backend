import { disconnectDatabase, prisma } from '../config/database.js';
import { clinicalJobsService } from '../modules/clinical-jobs/clinical-jobs.service.js';

async function main(): Promise<void> {
  const dryRun = process.argv.includes('--dry-run');
  const orgArg = process.argv.find((a) => a.startsWith('--org='));
  const specificOrgId = orgArg ? orgArg.slice('--org='.length).trim() : undefined;

  const orgs = specificOrgId
    ? [{ id: specificOrgId }]
    : await prisma.organization.findMany({ select: { id: true } });

  const allResults = [];
  for (const org of orgs) {
    allResults.push({ organizationId: org.id, jobs: await clinicalJobsService.runAll(org.id, dryRun) });
  }

  process.stdout.write(`${JSON.stringify({ dryRun, organizations: orgs.length, allResults }, null, 2)}\n`);
  await disconnectDatabase();
}

main().catch(async (err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  await disconnectDatabase().catch(() => {});
  process.exit(1);
});
