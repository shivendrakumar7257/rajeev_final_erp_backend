import { prisma } from '../config/database.js';
import { payrollJobsService } from '../modules/hrms/payroll/payroll-jobs.service.js';

const dryRun = process.argv.includes('--dry-run');

payrollJobsService
  .processPayslipNotifications({ dryRun })
  .then((res) => {
    console.log(JSON.stringify(res, null, 2));
  })
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
