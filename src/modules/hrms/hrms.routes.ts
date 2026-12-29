import { Router } from 'express';
import { hrmsAccessRouter } from './access/hrms-access.routes.js';
import { departmentRouter } from './departments/department.routes.js';
import { designationRouter } from './designations/designation.routes.js';
import {
  documentCategoryRouter,
  documentRouter,
  documentSelfRouter,
  employeeDocumentsNestedRouter,
} from './documents/document.routes.js';
import { employeeDepartmentAssignmentRouter } from './employee-assignments/assignment.routes.js';
import {
  employeeProfileHrRouter,
  employeeProfileSelfRouter,
} from './employee-profiles/profile.routes.js';
import {
  employeeIdCardsNestedRouter,
  idCardRouter,
  idCardSelfRouter,
  idCardSettingsRouter,
} from './id-cards/id-card.routes.js';
import {
  employeeLettersNestedRouter,
  letterRouter,
  letterSelfRouter,
  letterTemplateRouter,
} from './letters/letter.routes.js';
import {
  employeeOnboardingNestedRouter,
  onboardingRouter,
  onboardingSelfRouter,
  onboardingTemplateRouter,
} from './onboarding/onboarding.routes.js';
import { policyRouter } from './policies/policy.routes.js';
import { phase8SummaryRouter } from './summary/phase8-summary.routes.js';
// Phase 9 Routers
import {
  attendanceHrRouter,
  attendanceLocationsRouter,
  attendanceSelfRouter,
  attendanceSettingsRouter,
} from './attendance/attendance.routes.js';
import {
  breaksHrRouter,
  breaksSelfRouter,
  breakTypesRouter,
} from './breaks/break.routes.js';
import {
  rosterRouter,
  rosterSelfRouter,
  shiftSwapHrRouter,
} from './rosters/roster.routes.js';
import { shiftRouter } from './shifts/shift.routes.js';
// Phase 10 Routers
import {
  approvalInboxRouter,
  approvalSelfRouter,
  approvalWorkflowRouter,
} from './approvals/approval.routes.js';
import {
  holidayCalendarRouter,
  holidayHrRouter,
  holidaySelfRouter,
} from './holidays/holiday.routes.js';
import {
  leaveBalancesHrRouter,
  leaveEncashmentHrRouter,
  leaveHrRouter,
  leavePolicyRouter,
  leaveSelfRouter,
  leaveTypeRouter,
} from './leaves/leave.routes.js';
import {
  compOffHrRouter,
  overtimeHrRouter,
  overtimePolicyRouter,
  overtimeSelfRouter,
} from './overtime/overtime.routes.js';
import {
  payrollSummaryRouter,
  timeOffSelfSummaryRouter,
} from './phase10/phase10-summary.routes.js';
import {
  attendanceAdjustmentsNestedRouter,
  regularizationHrRouter,
  regularizationSelfRouter,
} from './regularization/regularization.routes.js';
// Phase 11 Routers
import {
  bankAccountsRouter,
  employeePayrollNestedRouter,
  payrollAdjustmentsRouter,
  payrollBankExportsRouter,
  payrollEmployeesRouter,
  payrollPaymentsRouter,
  payrollPeriodsRouter,
  payrollPoliciesRouter,
  payrollReportsRouter,
  payrollRunsRouter,
  payrollSelfRouter,
  payslipsRouter,
  salariesRouter,
  salaryComponentsRouter,
  salaryRevisionsRouter,
  salaryStructuresRouter,
} from './payroll/payroll.routes.js';
// Phase 12 Routers
import {
  bonusesHrRouter,
  bonusesSelfRouter,
  bonusPoliciesRouter,
  bonusTypesRouter,
  incentiveMetricsRouter,
} from './bonuses/bonus.routes.js';
import {
  expenseCategoriesRouter,
  expensePoliciesRouter,
  expensesHrRouter,
  expensesSelfRouter,
  reimbursementsRouter,
} from './expenses/expense.routes.js';
import {
  loanPoliciesRouter,
  loansHrRouter,
  loansSelfRouter,
  loanTypesRouter,
} from './loans/loan.routes.js';
import { financialSummaryRouter } from './phase12/financial-summary.routes.js';
import {
  complianceRouter,
  employeeStatutoryNestedRouter,
  statutoryRouter,
  statutorySelfRouter,
  taxDeclarationsHrRouter,
} from './statutory/statutory.routes.js';
// Phase 13 Routers
import {
  employeeHistoryNestedRouter,
  growthSelfRouter,
  incrementsRouter,
  promotionsRouter,
  transfersRouter,
} from './growth/growth.routes.js';
import {
  employeeGoalsNestedRouter,
  performanceCyclesRouter,
  performanceReviewsRouter,
  performanceSelfRouter,
  performanceTemplatesRouter,
  pipRouter,
} from './performance/performance.routes.js';
import {
  employeeProbationNestedRouter,
  probationRouter,
  probationSelfRouter,
} from './probation/probation.routes.js';
import {
  candidatesRouter,
  interviewsRouter,
  jobsRouter,
  offersRouter,
} from './recruitment/recruitment.routes.js';
// Phase 14 Routers
import {
  announcementsRouter,
  announcementsSelfRouter,
} from './announcements/announcement.routes.js';
import {
  assetCategoriesRouter,
  assetsRouter,
  assetsSelfRouter,
} from './assets/asset.routes.js';
import {
  disciplinaryRouter,
  grievancesRouter,
  grievancesSelfRouter,
} from './grievances/grievance.routes.js';
import {
  trainingCategoriesRouter,
  trainingsRouter,
  trainingsSelfRouter,
} from './training/training.routes.js';
// Phase 15 Routers
import { dashboardRouter, reportsRouter } from './analytics/analytics.routes.js';
import { essSelfRouter } from './ess/ess.routes.js';
import {
  exitsRouter,
  resignationsRouter,
  resignationsSelfRouter,
} from './exits/exit.routes.js';
import {
  finalSettlementPaymentsRouter,
  finalSettlementsRouter,
  settlementSelfRouter,
} from './settlements/settlement.routes.js';

export const hrmsRouter = Router();

// Self-service routes (static /me/* mounted FIRST)
hrmsRouter.use('/me', employeeProfileSelfRouter);
hrmsRouter.use('/me', documentSelfRouter);
hrmsRouter.use('/me', idCardSelfRouter);
hrmsRouter.use('/me', onboardingSelfRouter);
hrmsRouter.use('/me', letterSelfRouter);
hrmsRouter.use('/me', rosterSelfRouter);
hrmsRouter.use('/me', attendanceSelfRouter);
hrmsRouter.use('/me', breaksSelfRouter);
// Phase 10 Self-service
hrmsRouter.use('/me', approvalSelfRouter);
hrmsRouter.use('/me', regularizationSelfRouter);
hrmsRouter.use('/me', overtimeSelfRouter);
hrmsRouter.use('/me', leaveSelfRouter);
hrmsRouter.use('/me', holidaySelfRouter);
hrmsRouter.use('/me', timeOffSelfSummaryRouter);
// Phase 11 Self-service
hrmsRouter.use('/me', payrollSelfRouter);
// Phase 12 Self-service
hrmsRouter.use('/me', loansSelfRouter);
hrmsRouter.use('/me', expensesSelfRouter);
hrmsRouter.use('/me', bonusesSelfRouter);
hrmsRouter.use('/me', statutorySelfRouter);
// Phase 13 Self-service
hrmsRouter.use('/me', probationSelfRouter);
hrmsRouter.use('/me', performanceSelfRouter);
hrmsRouter.use('/me', growthSelfRouter);
// Phase 14 Self-service
hrmsRouter.use('/me', assetsSelfRouter);
hrmsRouter.use('/me', trainingsSelfRouter);
hrmsRouter.use('/me', announcementsSelfRouter);
hrmsRouter.use('/me', grievancesSelfRouter);
// Phase 15 Self-service
hrmsRouter.use('/me', resignationsSelfRouter);
hrmsRouter.use('/me', settlementSelfRouter);
hrmsRouter.use('/me', essSelfRouter);

// Phase 8 Operational Summary
hrmsRouter.use('/employee-management', phase8SummaryRouter);

// Dedicated Phase 7, Phase 8 & Phase 9 static resource routers
hrmsRouter.use('/departments', departmentRouter);
hrmsRouter.use('/designations', designationRouter);
hrmsRouter.use('/policies', policyRouter);
hrmsRouter.use('/document-categories', documentCategoryRouter);
hrmsRouter.use('/documents', documentRouter);
hrmsRouter.use('/id-card-settings', idCardSettingsRouter);
hrmsRouter.use('/id-cards', idCardRouter);
hrmsRouter.use('/onboarding-templates', onboardingTemplateRouter);
hrmsRouter.use('/onboarding', onboardingRouter);
hrmsRouter.use('/letter-templates', letterTemplateRouter);
hrmsRouter.use('/letters', letterRouter);
// Phase 9 & Phase 10 (mount static /attendance/payroll-summary & nested adjustments BEFORE Phase 9 /attendance/:id!)
hrmsRouter.use('/shifts', shiftRouter);
hrmsRouter.use('/rosters', rosterRouter);
hrmsRouter.use('/shift-swaps', shiftSwapHrRouter);
hrmsRouter.use('/attendance-settings', attendanceSettingsRouter);
hrmsRouter.use('/attendance-locations', attendanceLocationsRouter);
hrmsRouter.use('/attendance', payrollSummaryRouter);
hrmsRouter.use('/attendance', attendanceAdjustmentsNestedRouter);
hrmsRouter.use('/attendance', attendanceHrRouter);
hrmsRouter.use('/break-types', breakTypesRouter);
hrmsRouter.use('/breaks', breaksHrRouter);
// Phase 10
hrmsRouter.use('/approval-workflows', approvalWorkflowRouter);
hrmsRouter.use('/approvals', approvalInboxRouter);
hrmsRouter.use('/regularizations', regularizationHrRouter);
hrmsRouter.use('/overtime-policies', overtimePolicyRouter);
hrmsRouter.use('/overtime', overtimeHrRouter);
hrmsRouter.use('/comp-off', compOffHrRouter);
hrmsRouter.use('/leave-types', leaveTypeRouter);
hrmsRouter.use('/leave-policies', leavePolicyRouter);
hrmsRouter.use('/leave-balances', leaveBalancesHrRouter);
hrmsRouter.use('/leave-encashment', leaveEncashmentHrRouter);
hrmsRouter.use('/leaves', leaveHrRouter);
hrmsRouter.use('/holiday-calendars', holidayCalendarRouter);
hrmsRouter.use('/holidays', holidayHrRouter);
// Phase 11 Static resource routers
hrmsRouter.use('/salary-components', salaryComponentsRouter);
hrmsRouter.use('/salary-structures', salaryStructuresRouter);
hrmsRouter.use('/salaries', salariesRouter);
hrmsRouter.use('/salary-revisions', salaryRevisionsRouter);
hrmsRouter.use('/bank-accounts', bankAccountsRouter);
hrmsRouter.use('/payroll-policies', payrollPoliciesRouter);
hrmsRouter.use('/payroll-periods', payrollPeriodsRouter);
hrmsRouter.use('/payroll-runs', payrollRunsRouter);
hrmsRouter.use('/payroll-adjustments', payrollAdjustmentsRouter);
hrmsRouter.use('/payroll-employees', payrollEmployeesRouter);
hrmsRouter.use('/payroll-payments', payrollPaymentsRouter);
hrmsRouter.use('/payroll-bank-exports', payrollBankExportsRouter);
hrmsRouter.use('/payslips', payslipsRouter);
hrmsRouter.use('/payroll', payrollReportsRouter);
// Phase 12 Static resource routers
hrmsRouter.use('/loan-types', loanTypesRouter);
hrmsRouter.use('/loan-policies', loanPoliciesRouter);
hrmsRouter.use('/loans', loansHrRouter);
hrmsRouter.use('/expense-categories', expenseCategoriesRouter);
hrmsRouter.use('/expense-policies', expensePoliciesRouter);
hrmsRouter.use('/expenses', expensesHrRouter);
hrmsRouter.use('/reimbursements', reimbursementsRouter);
hrmsRouter.use('/bonus-types', bonusTypesRouter);
hrmsRouter.use('/bonus-policies', bonusPoliciesRouter);
hrmsRouter.use('/incentive-metrics', incentiveMetricsRouter);
hrmsRouter.use('/bonuses', bonusesHrRouter);
hrmsRouter.use('/statutory', statutoryRouter);
hrmsRouter.use('/tax-declarations', taxDeclarationsHrRouter);
hrmsRouter.use('/compliance', complianceRouter);
hrmsRouter.use('/', financialSummaryRouter);
// Phase 13 Static resource routers
hrmsRouter.use('/jobs', jobsRouter);
hrmsRouter.use('/candidates', candidatesRouter);
hrmsRouter.use('/interviews', interviewsRouter);
hrmsRouter.use('/offers', offersRouter);
hrmsRouter.use('/probations', probationRouter);
hrmsRouter.use('/performance-cycles', performanceCyclesRouter);
hrmsRouter.use('/performance-templates', performanceTemplatesRouter);
hrmsRouter.use('/performance-reviews', performanceReviewsRouter);
hrmsRouter.use('/performance-improvement-plans', pipRouter);
hrmsRouter.use('/promotions', promotionsRouter);
hrmsRouter.use('/increments', incrementsRouter);
hrmsRouter.use('/transfers', transfersRouter);
// Phase 14 Static resource routers
hrmsRouter.use('/asset-categories', assetCategoriesRouter);
hrmsRouter.use('/assets', assetsRouter);
hrmsRouter.use('/training-categories', trainingCategoriesRouter);
hrmsRouter.use('/trainings', trainingsRouter);
hrmsRouter.use('/announcements', announcementsRouter);
hrmsRouter.use('/grievances', grievancesRouter);
hrmsRouter.use('/disciplinary-cases', disciplinaryRouter);
// Phase 15 Static resource routers
hrmsRouter.use('/resignations', resignationsRouter);
hrmsRouter.use('/exits', exitsRouter);
hrmsRouter.use('/final-settlements', finalSettlementsRouter);
hrmsRouter.use('/final-settlement-payments', finalSettlementPaymentsRouter);
hrmsRouter.use('/dashboard', dashboardRouter);
hrmsRouter.use('/reports', reportsRouter);

// Mount nested employee sub-resource routers BEFORE /employees/:employeeId
hrmsRouter.use('/employees', employeeProfileHrRouter);
hrmsRouter.use('/employees', employeeDocumentsNestedRouter);
hrmsRouter.use('/employees', employeeIdCardsNestedRouter);
hrmsRouter.use('/employees', employeeOnboardingNestedRouter);
hrmsRouter.use('/employees', employeeLettersNestedRouter);
hrmsRouter.use('/employees', employeeDepartmentAssignmentRouter);
hrmsRouter.use('/employees', employeePayrollNestedRouter);
hrmsRouter.use('/employees', employeeStatutoryNestedRouter);
hrmsRouter.use('/employees', employeeProbationNestedRouter);
hrmsRouter.use('/employees', employeeGoalsNestedRouter);
hrmsRouter.use('/employees', employeeHistoryNestedRouter);

// HRMS configuration, my-access, user capability grants, and centralized HR employee directory
hrmsRouter.use('/', hrmsAccessRouter);
