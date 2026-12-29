import type { Prisma } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import { buildCsvBuffer, buildXlsxBuffer } from '../phase10/phase10.helpers.js';
import { dAdd, dSub, formatMoney, ZERO } from './payroll-decimal.js';
import { generatePayrollSummaryPdf } from './payslip.pdf.js';

export interface PayrollReportFilters {
  branchId?: string;
  departmentId?: string;
  designationId?: string;
  employeeId?: string;
  year?: number;
  month?: number;
  payrollRunId?: string;
  paymentStatus?: string;
  payrollStatus?: string;
}

export class PayrollReportsService {
  private async requireReportScope(
    auth: AdminAuthorizationContext,
    capability: 'HR_PAYROLL_REPORT_EXPORT' | 'HR_PAYROLL_REVIEW' = 'HR_PAYROLL_REPORT_EXPORT',
  ) {
    await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);
    if (auth.isSuperAdmin) return { isSuperAdmin: true as const, branchIds: [] as string[] };
    const scope = await hrmsAccessService.getAccessibleHrBranches(auth.userId, capability, 'READ');
    if (scope.branchIds.length === 0) {
      throw ApiError.forbidden(`Explicit ${capability} READ permission required`, 'FORBIDDEN');
    }
    return { isSuperAdmin: false as const, branchIds: scope.branchIds };
  }

  private buildRunEmployeeWhere(
    organizationId: string,
    filters: PayrollReportFilters,
    scope: { isSuperAdmin: boolean; branchIds: string[] },
  ): Prisma.PayrollRunEmployeeWhereInput {
    const where: Prisma.PayrollRunEmployeeWhereInput = {
      organizationId,
      ...(filters.payrollRunId ? { payrollRunId: filters.payrollRunId } : {}),
      ...(filters.employeeId ? { employeeProfileId: filters.employeeId } : {}),
      ...(filters.paymentStatus ? { paymentStatus: filters.paymentStatus as never } : {}),
      ...(filters.branchId ? { payrollBranchId: filters.branchId } : {}),
      ...(!scope.isSuperAdmin
        ? { payrollBranchId: { in: filters.branchId ? [filters.branchId] : scope.branchIds } }
        : {}),
      ...(filters.payrollStatus || filters.year || filters.month
        ? {
            payrollRun: {
              ...(filters.payrollStatus ? { status: filters.payrollStatus as never } : {}),
              ...(filters.year || filters.month
                ? {
                    payrollPeriod: {
                      ...(filters.year ? { year: filters.year } : {}),
                      ...(filters.month ? { month: filters.month } : {}),
                    },
                  }
                : {}),
            },
          }
        : {}),
      ...(filters.departmentId || filters.designationId
        ? {
            employeeProfile: {
              departmentAssignments: {
                some: {
                  effectiveTo: null,
                  ...(filters.departmentId ? { departmentId: filters.departmentId } : {}),
                  ...(filters.designationId ? { designationId: filters.designationId } : {}),
                },
              },
            },
          }
        : {}),
    };
    return where;
  }

  public async getDashboard(auth: AdminAuthorizationContext, filters: PayrollReportFilters) {
    const scope = await this.requireReportScope(auth, 'HR_PAYROLL_REPORT_EXPORT');
    if (!scope.isSuperAdmin && filters.branchId && !scope.branchIds.includes(filters.branchId)) {
      throw ApiError.forbidden('Branch access denied', 'FORBIDDEN');
    }

    const runEmpWhere = this.buildRunEmployeeWhere(auth.organizationId, filters, scope);

    const [
      eligibleEmployees,
      employeesWithSalary,
      pendingBankVerification,
      pendingApprovals,
      pendingPayslipRuns,
      runEmployees,
    ] = await Promise.all([
      prisma.employeeProfile.count({
        where: { organizationId: auth.organizationId, user: { isActive: true } },
      }),
      prisma.employeeSalaryAssignment.groupBy({
        by: ['employeeProfileId'],
        where: { organizationId: auth.organizationId, status: 'ACTIVE' },
      }),
      prisma.employeeBankAccount.count({
        where: { organizationId: auth.organizationId, verificationStatus: 'PENDING_VERIFICATION' },
      }),
      prisma.payrollRun.count({
        where: { organizationId: auth.organizationId, status: 'UNDER_REVIEW' },
      }),
      prisma.payrollRun.count({
        where: {
          organizationId: auth.organizationId,
          status: 'LOCKED',
          payslips: { none: {} },
        },
      }),
      prisma.payrollRunEmployee.findMany({
        where: runEmpWhere,
        include: { holds: { where: { status: 'HELD' } } },
      }),
    ]);

    let totalGross = ZERO;
    let totalEarnings = ZERO;
    let totalDeductions = ZERO;
    let totalNet = ZERO;
    let totalEmployerCost = ZERO;
    let totalOvertime = ZERO;
    let totalPaid = ZERO;
    let totalOutstanding = ZERO;
    let totalHeld = ZERO;
    let blockerCount = 0;

    for (const e of runEmployees) {
      totalGross = dAdd(totalGross, e.grossEarnings);
      totalEarnings = dAdd(totalEarnings, e.totalEarnings);
      totalDeductions = dAdd(totalDeductions, e.totalDeductions);
      totalNet = dAdd(totalNet, e.netPay);
      totalEmployerCost = dAdd(totalEmployerCost, e.employerCost);
      totalOvertime = dAdd(totalOvertime, e.overtimeAmount);
      const netPaid = dSub(e.paidAmount, e.reversedAmount);
      totalPaid = dAdd(totalPaid, netPaid);
      const out = dSub(e.netPay, netPaid);
      if (out.gt(0)) totalOutstanding = dAdd(totalOutstanding, out);
      if (e.isHeld) {
        const hAmt = e.holds.reduce((s, h) => dAdd(s, h.heldAmount), ZERO);
        totalHeld = dAdd(totalHeld, hAmt.gt(0) ? hAmt : out);
      }
      if (e.hasBlockers) blockerCount += 1;
    }

    return {
      eligibleEmployees,
      employeesWithoutSalaryAssignment: Math.max(0, eligibleEmployees - employeesWithSalary.length),
      pendingBankVerification,
      totalGrossPayroll: formatMoney(totalGross),
      totalEarnings: formatMoney(totalEarnings),
      totalDeductions: formatMoney(totalDeductions),
      totalNetPayroll: formatMoney(totalNet),
      totalEmployerCosts: formatMoney(totalEmployerCost),
      totalApprovedOvertimeAmount: formatMoney(totalOvertime),
      totalPaidSalary: formatMoney(totalPaid),
      totalOutstandingSalary: formatMoney(totalOutstanding),
      totalHeldSalary: formatMoney(totalHeld),
      pendingPayrollApprovals: pendingApprovals,
      pendingPayslipGeneration: pendingPayslipRuns,
      payrollBlockers: blockerCount,
    };
  }

  public async getSalaryRegister(auth: AdminAuthorizationContext, filters: PayrollReportFilters) {
    const scope = await this.requireReportScope(auth, 'HR_PAYROLL_REPORT_EXPORT');
    const where = this.buildRunEmployeeWhere(auth.organizationId, filters, scope);

    const rows = await prisma.payrollRunEmployee.findMany({
      where,
      include: {
        payrollRun: { include: { payrollPeriod: true } },
        payrollBranch: { select: { branchCode: true, branchName: true } },
        employeeProfile: {
          select: {
            employeeCode: true,
            designation: true,
            user: { select: { fullName: true } },
            departmentAssignments: {
              where: { effectiveTo: null },
              take: 1,
              include: { department: { select: { departmentName: true } } },
            },
          },
        },
      },
      orderBy: [{ employeeProfile: { employeeCode: 'asc' } }],
    });

    let totalGross = ZERO;
    let totalEarnings = ZERO;
    let totalDeductions = ZERO;
    let totalNet = ZERO;
    let totalEmployerCost = ZERO;

    const register = rows.map((r) => {
      totalGross = dAdd(totalGross, r.grossEarnings);
      totalEarnings = dAdd(totalEarnings, r.totalEarnings);
      totalDeductions = dAdd(totalDeductions, r.totalDeductions);
      totalNet = dAdd(totalNet, r.netPay);
      totalEmployerCost = dAdd(totalEmployerCost, r.employerCost);
      return {
        payrollCode: r.payrollRun.payrollCode,
        periodCode: r.payrollRun.payrollPeriod.periodCode,
        employeeCode: r.employeeProfile.employeeCode,
        employeeName: r.employeeProfile.user.fullName,
        branchName: r.payrollBranch.branchName,
        departmentName: r.employeeProfile.departmentAssignments[0]?.department?.departmentName ?? '',
        designation: r.employeeProfile.designation,
        grossEarnings: formatMoney(r.grossEarnings),
        overtimeAmount: formatMoney(r.overtimeAmount),
        totalEarnings: formatMoney(r.totalEarnings),
        totalDeductions: formatMoney(r.totalDeductions),
        netPay: formatMoney(r.netPay),
        employerCost: formatMoney(r.employerCost),
        paymentStatus: r.paymentStatus,
        payrollStatus: r.payrollStatus,
      };
    });

    return {
      count: register.length,
      totals: {
        totalGross: formatMoney(totalGross),
        totalEarnings: formatMoney(totalEarnings),
        totalDeductions: formatMoney(totalDeductions),
        totalNetPay: formatMoney(totalNet),
        totalEmployerCost: formatMoney(totalEmployerCost),
      },
      rows: register,
    };
  }

  public async exportSalaryRegister(
    auth: AdminAuthorizationContext,
    filters: PayrollReportFilters,
    format: 'csv' | 'xlsx' | 'pdf',
    meta: RequestAuditMeta,
  ) {
    const data = await this.getSalaryRegister(auth, filters);
    const org = await prisma.organization.findUnique({ where: { id: auth.organizationId }, select: { name: true } });

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'PAYROLL_REPORT_EXPORTED',
      entityType: 'SalaryRegister',
      entityId: filters.payrollRunId ?? 'filtered',
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { format, count: data.count },
    });

    if (format === 'pdf') {
      const pdf = await generatePayrollSummaryPdf({
        organizationName: org?.name ?? 'Organization',
        payrollCode: data.rows[0]?.payrollCode ?? 'FILTERED',
        periodLabel: data.rows[0]?.periodCode ?? 'Filtered Report',
        currency: 'INR',
        status: data.rows[0]?.payrollStatus ?? 'MIXED',
        employeeCount: data.count,
        totalGross: data.totals.totalGross,
        totalEarnings: data.totals.totalEarnings,
        totalDeductions: data.totals.totalDeductions,
        totalNetPay: data.totals.totalNetPay,
        totalEmployerCost: data.totals.totalEmployerCost,
        totalPaid: '0.00',
        totalHeld: '0.00',
        totalOutstanding: data.totals.totalNetPay,
        employees: data.rows.map((r) => ({
          employeeCode: r.employeeCode,
          employeeName: r.employeeName,
          grossEarnings: r.grossEarnings,
          totalDeductions: r.totalDeductions,
          netPay: r.netPay,
          paymentStatus: r.paymentStatus,
        })),
        generatedDateIso: new Date().toISOString().slice(0, 10),
      });
      return { buffer: pdf, filename: 'salary-register.pdf', mimeType: 'application/pdf' };
    }

    const columns = [
      { key: 'payrollCode' as const, header: 'Payroll Code', width: 18 },
      { key: 'periodCode' as const, header: 'Period', width: 14 },
      { key: 'employeeCode' as const, header: 'Employee Code', width: 16 },
      { key: 'employeeName' as const, header: 'Employee Name', width: 24 },
      { key: 'branchName' as const, header: 'Branch', width: 20 },
      { key: 'departmentName' as const, header: 'Department', width: 18 },
      { key: 'designation' as const, header: 'Designation', width: 18 },
      { key: 'grossEarnings' as const, header: 'Gross Earnings', width: 16 },
      { key: 'overtimeAmount' as const, header: 'Overtime Amount', width: 16 },
      { key: 'totalEarnings' as const, header: 'Total Earnings', width: 16 },
      { key: 'totalDeductions' as const, header: 'Total Deductions', width: 16 },
      { key: 'netPay' as const, header: 'Net Pay', width: 16 },
      { key: 'employerCost' as const, header: 'Employer Cost', width: 16 },
      { key: 'paymentStatus' as const, header: 'Payment Status', width: 16 },
    ];

    if (format === 'csv') {
      return {
        buffer: buildCsvBuffer(columns, data.rows as unknown as Array<Record<string, unknown>>),
        filename: 'salary-register.csv',
        mimeType: 'text/csv; charset=utf-8',
      };
    }

    return {
      buffer: await buildXlsxBuffer('Salary Register', columns, data.rows as unknown as Array<Record<string, unknown>>),
      filename: 'salary-register.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    };
  }

  public async getDeductionSummary(auth: AdminAuthorizationContext, filters: PayrollReportFilters) {
    const scope = await this.requireReportScope(auth, 'HR_PAYROLL_REPORT_EXPORT');
    const where = this.buildRunEmployeeWhere(auth.organizationId, filters, scope);
    const lines = await prisma.payrollEmployeeComponent.findMany({
      where: { componentType: 'DEDUCTION', payrollRunEmployee: where },
    });
    const grouped = new Map<string, { code: string; name: string; total: ReturnType<typeof dAdd>; count: number }>();
    for (const l of lines) {
      const existing = grouped.get(l.componentCode) ?? {
        code: l.componentCode,
        name: l.componentName,
        total: ZERO,
        count: 0,
      };
      existing.total = dAdd(existing.total, l.roundedAmount);
      existing.count += 1;
      grouped.set(l.componentCode, existing);
    }
    return Array.from(grouped.values()).map((g) => ({ ...g, total: formatMoney(g.total) }));
  }

  public async getOvertimeSummary(auth: AdminAuthorizationContext, filters: PayrollReportFilters) {
    const scope = await this.requireReportScope(auth, 'HR_PAYROLL_REPORT_EXPORT');
    const where = this.buildRunEmployeeWhere(auth.organizationId, filters, scope);
    const rows = await prisma.payrollRunEmployee.findMany({
      where: { ...where, approvedOvertimeSeconds: { gt: 0 } },
      include: { employeeProfile: { select: { employeeCode: true, user: { select: { fullName: true } } } } },
    });
    const totalAmount = rows.reduce((s, r) => dAdd(s, r.overtimeAmount), ZERO);
    const totalSeconds = rows.reduce((s, r) => s + r.approvedOvertimeSeconds, 0);
    return {
      totalEmployees: rows.length,
      totalOvertimeSeconds: totalSeconds,
      totalOvertimeAmount: formatMoney(totalAmount),
      rows: rows.map((r) => ({
        employeeCode: r.employeeProfile.employeeCode,
        employeeName: r.employeeProfile.user.fullName,
        approvedOvertimeSeconds: r.approvedOvertimeSeconds,
        overtimeAmount: formatMoney(r.overtimeAmount),
      })),
    };
  }

  public async getBranchSummary(auth: AdminAuthorizationContext, filters: PayrollReportFilters) {
    const scope = await this.requireReportScope(auth, 'HR_PAYROLL_REPORT_EXPORT');
    const where = this.buildRunEmployeeWhere(auth.organizationId, filters, scope);
    const rows = await prisma.payrollRunEmployee.findMany({
      where,
      include: { payrollBranch: { select: { id: true, branchCode: true, branchName: true } } },
    });
    const map = new Map<string, { branchId: string; branchCode: string; branchName: string; employeeCount: number; gross: typeof ZERO; deductions: typeof ZERO; netPay: typeof ZERO; employerCost: typeof ZERO }>();
    for (const r of rows) {
      const cur = map.get(r.payrollBranchId) ?? {
        branchId: r.payrollBranch.id,
        branchCode: r.payrollBranch.branchCode,
        branchName: r.payrollBranch.branchName,
        employeeCount: 0,
        gross: ZERO,
        deductions: ZERO,
        netPay: ZERO,
        employerCost: ZERO,
      };
      cur.employeeCount += 1;
      cur.gross = dAdd(cur.gross, r.grossEarnings);
      cur.deductions = dAdd(cur.deductions, r.totalDeductions);
      cur.netPay = dAdd(cur.netPay, r.netPay);
      cur.employerCost = dAdd(cur.employerCost, r.employerCost);
      map.set(r.payrollBranchId, cur);
    }
    return Array.from(map.values()).map((b) => ({
      branchId: b.branchId,
      branchCode: b.branchCode,
      branchName: b.branchName,
      employeeCount: b.employeeCount,
      grossEarnings: formatMoney(b.gross),
      totalDeductions: formatMoney(b.deductions),
      netPay: formatMoney(b.netPay),
      employerCost: formatMoney(b.employerCost),
    }));
  }

  public async getDepartmentSummary(auth: AdminAuthorizationContext, filters: PayrollReportFilters) {
    const scope = await this.requireReportScope(auth, 'HR_PAYROLL_REPORT_EXPORT');
    const where = this.buildRunEmployeeWhere(auth.organizationId, filters, scope);
    const rows = await prisma.payrollRunEmployee.findMany({
      where,
      include: {
        employeeProfile: {
          include: {
            departmentAssignments: {
              where: { effectiveTo: null },
              take: 1,
              include: { department: { select: { id: true, departmentName: true } } },
            },
          },
        },
      },
    });
    const map = new Map<string, { departmentId: string; departmentName: string; employeeCount: number; gross: typeof ZERO; netPay: typeof ZERO }>();
    for (const r of rows) {
      const dept = r.employeeProfile.departmentAssignments[0]?.department;
      const key = dept?.id ?? 'UNASSIGNED';
      const cur = map.get(key) ?? {
        departmentId: key,
        departmentName: dept?.departmentName ?? 'Unassigned',
        employeeCount: 0,
        gross: ZERO,
        netPay: ZERO,
      };
      cur.employeeCount += 1;
      cur.gross = dAdd(cur.gross, r.grossEarnings);
      cur.netPay = dAdd(cur.netPay, r.netPay);
      map.set(key, cur);
    }
    return Array.from(map.values()).map((d) => ({
      departmentId: d.departmentId,
      departmentName: d.departmentName,
      employeeCount: d.employeeCount,
      grossEarnings: formatMoney(d.gross),
      netPay: formatMoney(d.netPay),
    }));
  }

  public async getOutstandingPayments(auth: AdminAuthorizationContext, filters: PayrollReportFilters) {
    const scope = await this.requireReportScope(auth, 'HR_PAYROLL_REPORT_EXPORT');
    const where = this.buildRunEmployeeWhere(auth.organizationId, filters, scope);
    const rows = await prisma.payrollRunEmployee.findMany({
      where: { ...where, paymentStatus: { not: 'PAID' } },
      include: {
        payrollRun: { select: { payrollCode: true } },
        employeeProfile: { select: { employeeCode: true, user: { select: { fullName: true } } } },
      },
    });
    return rows.map((r) => {
      const netPaid = dSub(r.paidAmount, r.reversedAmount);
      const out = dSub(r.netPay, netPaid);
      return {
        payrollRunEmployeeId: r.id,
        payrollCode: r.payrollRun.payrollCode,
        employeeCode: r.employeeProfile.employeeCode,
        employeeName: r.employeeProfile.user.fullName,
        netPay: formatMoney(r.netPay),
        paidAmount: formatMoney(netPaid),
        outstandingAmount: formatMoney(out.gt(0) ? out : ZERO),
        isHeld: r.isHeld,
        paymentStatus: r.paymentStatus,
      };
    });
  }
}

export const payrollReportsService = new PayrollReportsService();
