import { disconnectDatabase } from '../config/database.js';
import { phase12JobsService } from '../modules/hrms/phase12/phase12-jobs.service.js';

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  try {
    const res = await phase12JobsService.processComplianceReminders({ dryRun });
    process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
  } finally {
    await disconnectDatabase();
  }
}
void main();
