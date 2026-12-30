import { prisma, disconnectDatabase } from '../config/database.js';
import { websiteJobsService } from '../modules/website-hub/website-jobs.service.js';

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const orgs = await prisma.organization.findMany({ select: { id: true, name: true } });
  for (const org of orgs) {
    const res = await websiteJobsService.runAll(org.id, dryRun);
    process.stdout.write(`${JSON.stringify({ organizationId: org.id, dryRun, results: res }, null, 2)}\n`);
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => disconnectDatabase());
