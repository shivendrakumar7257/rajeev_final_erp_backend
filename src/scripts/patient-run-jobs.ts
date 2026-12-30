import { disconnectDatabase, prisma } from '../config/database.js';
import { patientJobsService } from '../modules/patient-management/patient-jobs/patient-jobs.service.js';

async function main(): Promise<void> {
  const dryRun = process.argv.includes('--dry-run');
  const orgArg = process.argv.find((a) => a.startsWith('--org='));
  const specificOrgId = orgArg ? orgArg.slice('--org='.length).trim() : undefined;

  const orgs = specificOrgId
    ? [{ id: specificOrgId }]
    : await prisma.patientConfiguration.findMany({ select: { organizationId: true } }).then((r) => r.map((x) => ({ id: x.organizationId })));

  const results = [];
  for (const org of orgs) {
    results.push(await patientJobsService.runVerificationExpiryCleanup(org.id, dryRun));
    results.push(await patientJobsService.runRepresentativeExpiryReview(org.id, dryRun));
    results.push(await patientJobsService.runMinorToAdultReview(org.id, dryRun));
    results.push(await patientJobsService.runConsentExpiryReview(org.id, dryRun));
    results.push(await patientJobsService.runDocumentExpiryReminders(org.id, 30, dryRun));
    results.push(await patientJobsService.runBookingIntentCleanup(org.id, dryRun));
  }

  process.stdout.write(`${JSON.stringify({ dryRun, organizations: orgs.length, results }, null, 2)}\n`);
  await disconnectDatabase();
}

main().catch(async (err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  await disconnectDatabase().catch(() => {});
  process.exit(1);
});
