import ExcelJS from 'exceljs';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext } from '../../admins/admin.types.js';
import { sanitizeSpreadsheetCell } from '../attendance/attendance-export.service.js';
import { requirePhase15Scope } from '../exits/exit.service.js';
import { addDaysToIsoDate, getTodayIsoDateUtc, parseIsoDateOnly } from '../hrms.constants.js';

export const REPORT_CATALOG = [
  { code: 'employee-master', name: 'Employee Master Report', category: 'CORE' },
  { code: 'headcount', name: 'Headcount Report', category: 'CORE' },
  { code: 'branch-wise-employees', name: 'Branch-wise Employee Report', category: 'CORE' },
  { code: 'department-wise-employees', name: 'Department-wise Employee Report', category: 'CORE' },
  { code: 'joining-report', name: 'Joining Report', category: 'LIFECYCLE' },
  { code: 'exit-report', name: 'Exit Report', category: 'LIFECYCLE' },
  { code: 'turnover-attrition', name: 'Employee Turnover & Retention', category: 'LIFECYCLE' },
  { code: 'attendance-summary', name: 'Attendance Summary', category: 'ATTENDANCE' },
  { code: 'leave-usage', name: 'Leave Usage Report', category: 'LEAVE' },
  { code: 'payroll-summary', name: 'Payroll Summary', category: 'FINANCE', requiresFinance: true },
  { code: 'employee-loans', name: 'Employee Loans Report', category: 'FINANCE', requiresFinance: true },
  { code: 'reimbursements', name: 'Reimbursements Report', category: 'FINANCE', requiresFinance: true },
  { code: 'recruitment-funnel', name: 'Recruitment Funnel', category: 'GROWTH' },
  { code: 'probation-review', name: 'Probation Review Report', category: 'GROWTH' },
  { code: 'performance-distribution', name: 'Performance Distribution', category: 'GROWTH' },
  { code: 'promotion-history', name: 'Promotion History', category: 'GROWTH' },
  { code: 'transfer-history', name: 'Transfer History', category: 'GROWTH' },
  { code: 'asset-allocation', name: 'Asset Allocation Register', category: 'ADMIN' },
  { code: 'training-completion', name: 'Training Completion Report', category: 'ADMIN' },
  { code: 'resignation-report', name: 'Resignation Report', category: 'EXIT' },
  { code: 'final-settlement-report', name: 'Final Settlement Report', category: 'EXIT', requiresFinance: true },
  { code: 'employee-lifecycle', name: 'Employee Lifecycle History', category: 'LIFECYCLE' },
] as const;

const ALLOWED_REPORT_CODES = new Set<string>(REPORT_CATALOG.map((r) => r.code));

export class AnalyticsService {
  public async getOverviewDashboard(auth: AdminAuthorizationContext) {
    const scope = await requirePhase15Scope(auth, ['HR_ANALYTICS'], 'READ');
    const orgId = auth.organizationId;
    const todayIso = getTodayIsoDateUtc();
    const today = parseIsoDateOnly(todayIso);
    const next30 = parseIsoDateOnly(addDaysToIsoDate(todayIso, 30));

    const branchFilter = !scope.isOrgWide ? { branchId: { in: scope.allowedBranchIds } } : {};

    const [
      totalBranches,
      totalEmployees,
      activeEmployees,
      openJobs,
      upcomingInterviews,
      activeProbations,
      upcomingConfirmations,
      totalAssets,
      unreturnedAssets,
      pendingResignations,
      pendingSettlements,
    ] = await Promise.all([
      prisma.branch.count({ where: { organizationId: orgId, deletedAt: null } }),
      prisma.employeeProfile.count({ where: { organizationId: orgId } }),
      prisma.employeeProfile.count({ where: { organizationId: orgId, user: { isActive: true } } }),
      prisma.jobOpening.count({ where: { organizationId: orgId, status: 'OPEN' } }),
      prisma.interview.count({ where: { organizationId: orgId, status: { in: ['SCHEDULED', 'RESCHEDULED'] }, scheduledStartAt: { gte: new Date() } } }),
      prisma.employeeProbation.count({ where: { organizationId: orgId, ...branchFilter, status: { in: ['ACTIVE', 'EXTENDED', 'REVIEW_DUE'] } } }),
      prisma.employeeProbation.count({ where: { organizationId: orgId, ...branchFilter, status: { in: ['ACTIVE', 'EXTENDED'] }, currentEndDate: { gte: today, lte: next30 } } }),
      prisma.companyAsset.count({ where: { organizationId: orgId, ...branchFilter } }),
      prisma.assetAssignment.count({ where: { organizationId: orgId, ...branchFilter, returnedAt: null } }),
      prisma.employeeResignation.count({ where: { organizationId: orgId, ...branchFilter, status: { in: ['SUBMITTED', 'UNDER_REVIEW', 'SERVING_NOTICE'] } } }),
      prisma.finalSettlement.count({ where: { organizationId: orgId, ...branchFilter, status: { in: ['DRAFT', 'CALCULATED', 'SUBMITTED'] } } }),
    ]);

    // Strictly NEVER return confidential grievance details or unauthorized salary totals!
    return {
      generatedAt: new Date().toISOString(),
      scope: scope.isOrgWide ? 'ORGANIZATION' : 'BRANCH_SCOPED',
      headcount: {
        totalBranches,
        totalEmployees,
        activeEmployees,
        inactiveEmployees: totalEmployees - activeEmployees,
        activeProbations,
        upcomingConfirmations,
      },
      recruitment: { openVacancies: openJobs, upcomingInterviews },
      assets: { totalAssets, assignedUnreturnedAssets: unreturnedAssets },
      exits: { pendingResignations, pendingSettlements },
      ...(auth.isSuperAdmin
        ? {
            financial: {
              pendingLoans: await prisma.employeeLoan.count({ where: { organizationId: orgId, status: 'ACTIVE' } }),
              pendingExpenseClaims: await prisma.expenseClaim.count({ where: { organizationId: orgId, status: 'SUBMITTED' } }),
              payrollRunsCount: await prisma.payrollRun.count({ where: { organizationId: orgId } }),
            },
          }
        : {}),
    };
  }

  public async getHeadcountAnalytics(auth: AdminAuthorizationContext) {
    await requirePhase15Scope(auth, ['HR_ANALYTICS'], 'READ');
    const [branches, depts, assignments] = await Promise.all([
      prisma.branch.findMany({ where: { organizationId: auth.organizationId, deletedAt: null }, select: { id: true, branchName: true } }),
      prisma.department.findMany({ where: { organizationId: auth.organizationId, deletedAt: null }, select: { id: true, departmentName: true } }),
      prisma.employeeDepartmentAssignment.findMany({
        where: { organizationId: auth.organizationId, isPrimary: true, effectiveTo: null },
        select: { branchId: true, departmentId: true },
      }),
    ]);

    const byBranch = new Map<string, number>();
    const byDept = new Map<string, number>();
    for (const a of assignments) {
      byBranch.set(a.branchId, (byBranch.get(a.branchId) ?? 0) + 1);
      byDept.set(a.departmentId, (byDept.get(a.departmentId) ?? 0) + 1);
    }

    return {
      labels: branches.map((b) => b.branchName),
      datasets: [{ label: 'Primary Headcount', data: branches.map((b) => byBranch.get(b.id) ?? 0) }],
      departmentBreakdown: depts.map((d) => ({ departmentId: d.id, departmentName: d.departmentName, count: byDept.get(d.id) ?? 0 })),
      period: { asOfDate: getTodayIsoDateUtc() },
      appliedFilters: {},
    };
  }

  public async getAttritionAnalytics(auth: AdminAuthorizationContext) {
    await requirePhase15Scope(auth, ['HR_ANALYTICS'], 'READ');
    const [totalEmployees, separatedCount] = await Promise.all([
      prisma.employeeProfile.count({ where: { organizationId: auth.organizationId } }),
      prisma.employeeSeparation.count({ where: { organizationId: auth.organizationId, status: 'EXIT_COMPLETED' } }),
    ]);
    // Explicitly return null when denominator is zero — never present undefined ratio as 0!
    const turnoverRatePct = totalEmployees > 0 ? Number(((separatedCount / totalEmployees) * 100).toFixed(2)) : null;
    const retentionRatePct = turnoverRatePct !== null ? Number((100 - turnoverRatePct).toFixed(2)) : null;
    return {
      formula: 'turnoverRatePct = (completedSeparations / totalEmployeeProfiles) * 100',
      denominator: totalEmployees,
      completedSeparations: separatedCount,
      turnoverRatePct,
      retentionRatePct,
      labels: ['Active/Retained', 'Separated'],
      datasets: [{ label: 'Employees', data: [totalEmployees - separatedCount, separatedCount] }],
      period: { asOfDate: getTodayIsoDateUtc() },
      appliedFilters: {},
    };
  }

  public async getSectionMetrics(auth: AdminAuthorizationContext, section: string) {
    await requirePhase15Scope(auth, ['HR_ANALYTICS'], 'READ');
    const orgId = auth.organizationId;
    if (section === 'attendance') {
      const today = parseIsoDateOnly(getTodayIsoDateUtc());
      const [present, punchesToday] = await Promise.all([
        prisma.attendanceDay.count({ where: { organizationId: orgId, dutyDate: today, attendanceStatus: 'PRESENT' } }),
        prisma.attendancePunch.count({ where: { organizationId: orgId } }),
      ]);
      return { presentToday: present, totalPunchesRecorded: punchesToday };
    }
    if (section === 'leaves') {
      const [pending, approved] = await Promise.all([
        prisma.leaveRequest.count({ where: { organizationId: orgId, status: { in: ['SUBMITTED', 'IN_REVIEW'] } } }),
        prisma.leaveRequest.count({ where: { organizationId: orgId, status: 'APPROVED' } }),
      ]);
      return { pendingLeaves: pending, approvedLeaves: approved };
    }
    if (section === 'payroll') {
      if (!auth.isSuperAdmin) {
        await requirePhase15Scope(auth, ['HR_PAYROLL_VIEW' as never, 'HR_PAYROLL_REPORT_EXPORT'], 'READ');
      }
      const runs = await prisma.payrollRun.count({ where: { organizationId: orgId } });
      return { totalPayrollRuns: runs };
    }
    if (section === 'recruitment') {
      const [jobs, apps, interviews] = await Promise.all([
        prisma.jobOpening.count({ where: { organizationId: orgId, status: 'OPEN' } }),
        prisma.jobApplication.count({ where: { organizationId: orgId } }),
        prisma.interview.count({ where: { organizationId: orgId } }),
      ]);
      return { openJobs: jobs, totalApplications: apps, totalInterviews: interviews };
    }
    if (section === 'performance') {
      const [cycles, reviews, pips] = await Promise.all([
        prisma.performanceCycle.count({ where: { organizationId: orgId } }),
        prisma.performanceReview.count({ where: { organizationId: orgId } }),
        prisma.performanceImprovementPlan.count({ where: { organizationId: orgId, status: 'ACTIVE' } }),
      ]);
      return { cycles, reviews, activePips: pips };
    }
    if (section === 'assets') {
      const [available, assigned, maintenance, lost] = await Promise.all([
        prisma.companyAsset.count({ where: { organizationId: orgId, status: 'AVAILABLE' } }),
        prisma.companyAsset.count({ where: { organizationId: orgId, status: 'ASSIGNED' } }),
        prisma.companyAsset.count({ where: { organizationId: orgId, status: 'UNDER_MAINTENANCE' } }),
        prisma.companyAsset.count({ where: { organizationId: orgId, status: 'LOST' } }),
      ]);
      return { available, assigned, maintenance, lost };
    }
    if (section === 'compliance') {
      const [openObl, overdueObl] = await Promise.all([
        prisma.complianceObligation.count({ where: { organizationId: orgId, status: { not: 'COMPLETED' } } }),
        prisma.complianceObligation.count({ where: { organizationId: orgId, status: { not: 'COMPLETED' }, dueDate: { lt: parseIsoDateOnly(getTodayIsoDateUtc()) } } }),
      ]);
      return { openObligations: openObl, overdueObligations: overdueObl };
    }
    if (section === 'employee-growth') {
      const [promos, incs, trfs] = await Promise.all([
        prisma.employeePromotion.count({ where: { organizationId: orgId } }),
        prisma.employeeIncrement.count({ where: { organizationId: orgId } }),
        prisma.employeeTransfer.count({ where: { organizationId: orgId } }),
      ]);
      return { promotions: promos, increments: incs, transfers: trfs };
    }
    if (section === 'pending-approvals') {
      const [leaves, resignations, settlements] = await Promise.all([
        prisma.leaveRequest.count({ where: { organizationId: orgId, status: { in: ['SUBMITTED', 'IN_REVIEW'] } } }),
        prisma.employeeResignation.count({ where: { organizationId: orgId, status: 'SUBMITTED' } }),
        prisma.finalSettlement.count({ where: { organizationId: orgId, status: 'SUBMITTED' } }),
      ]);
      return { pendingLeaves: leaves, pendingResignations: resignations, pendingSettlements: settlements };
    }
    if (section === 'upcoming-events') {
      const holidays = await prisma.holiday.findMany({
        where: { organizationId: orgId, startDate: { gte: parseIsoDateOnly(getTodayIsoDateUtc()) } },
        take: 10,
        orderBy: { startDate: 'asc' },
      });
      return { upcomingHolidays: holidays };
    }
    return this.getOverviewDashboard(auth);
  }

  public getReportCatalog() {
    return REPORT_CATALOG;
  }

  public async runReport(auth: AdminAuthorizationContext, reportCode: string) {
    if (!ALLOWED_REPORT_CODES.has(reportCode)) {
      throw ApiError.notFound(`Unknown report code: ${reportCode}`, 'INVALID_REPORT_CODE');
    }
    await requirePhase15Scope(auth, ['HR_ANALYTICS', 'HR_REPORT_EXPORT'], 'READ');
    const orgId = auth.organizationId;

    if (reportCode === 'employee-master') {
      const emps = await prisma.employeeProfile.findMany({
        where: { organizationId: orgId },
        include: { user: { select: { fullName: true, email: true, isActive: true } } },
        orderBy: { employeeCode: 'asc' },
        take: 500,
      });
      return {
        reportCode,
        columns: ['employeeCode', 'fullName', 'email', 'designation', 'isActive'],
        rows: emps.map((e) => ({
          employeeCode: e.employeeCode,
          fullName: e.user.fullName,
          email: e.user.email,
          designation: e.designation,
          isActive: e.user.isActive,
        })),
      };
    }

    if (reportCode === 'asset-allocation') {
      const assets = await prisma.companyAsset.findMany({ where: { organizationId: orgId }, take: 500 });
      return {
        reportCode,
        columns: ['assetCode', 'name', 'status', 'condition'],
        rows: assets.map((a) => ({ assetCode: a.assetCode, name: a.name, status: a.status, condition: a.condition })),
      };
    }

    if (reportCode === 'recruitment-funnel') {
      const grouped = await prisma.jobApplication.groupBy({
        by: ['stage'],
        where: { organizationId: orgId },
        _count: { _all: true },
      });
      return {
        reportCode,
        columns: ['stage', 'count'],
        rows: grouped.map((g) => ({ stage: g.stage, count: g._count._all })),
      };
    }

    if (reportCode === 'exit-report' || reportCode === 'resignation-report') {
      const rows = await prisma.employeeResignation.findMany({ where: { organizationId: orgId }, take: 500 });
      return {
        reportCode,
        columns: ['id', 'employeeProfileId', 'status', 'resignationDate', 'expectedLwd'],
        rows: rows.map((r) => ({
          id: r.id,
          employeeProfileId: r.employeeProfileId,
          status: r.status,
          resignationDate: r.resignationDate.toISOString().slice(0, 10),
          expectedLwd: r.expectedLwd.toISOString().slice(0, 10),
        })),
      };
    }

    const headcount = await this.getHeadcountAnalytics(auth);
    return {
      reportCode,
      columns: ['label', 'count'],
      rows: headcount.labels.map((label, idx) => ({ label, count: headcount.datasets[0]?.data[idx] ?? 0 })),
    };
  }

  public async exportReport(
    auth: AdminAuthorizationContext,
    reportCode: string,
    format: 'csv' | 'xlsx',
  ): Promise<{ buffer: Buffer; mimeType: string; filename: string }> {
    await requirePhase15Scope(auth, ['HR_REPORT_EXPORT'], 'READ');
    const data = await this.runReport(auth, reportCode);

    await prisma.hrReportExportLog.create({
      data: {
        organizationId: auth.organizationId,
        reportCode,
        format: format.toUpperCase(),
        rowCount: data.rows.length,
        exportedBy: auth.userId,
      },
    });

    const cellText = (row: object, col: string): string => {
      const val = (row as Record<string, unknown>)[col];
      if (val === null || val === undefined) return '';
      if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') return String(val);
      if (val instanceof Date) return val.toISOString();
      return JSON.stringify(val);
    };

    if (format === 'csv') {
      const header = data.columns.join(',');
      const lines = data.rows.map((row) =>
        data.columns
          .map((c) => {
            const safe = String(sanitizeSpreadsheetCell(cellText(row, c)));
            return `"${safe.replace(/"/g, '""')}"`;
          })
          .join(','),
      );
      return {
        buffer: Buffer.from([header, ...lines].join('\n'), 'utf8'),
        mimeType: 'text/csv; charset=utf-8',
        filename: `${reportCode}.csv`,
      };
    }

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(reportCode.slice(0, 31));
    ws.addRow([...data.columns]);
    for (const row of data.rows) {
      ws.addRow(data.columns.map((c) => sanitizeSpreadsheetCell(cellText(row, c))));
    }
    const buf = await wb.xlsx.writeBuffer();
    return {
      buffer: Buffer.from(buf),
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      filename: `${reportCode}.xlsx`,
    };
  }
}

export const analyticsService = new AnalyticsService();
