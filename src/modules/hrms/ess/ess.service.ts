import { prisma } from '../../../config/database.js';
import type { AdminAuthorizationContext } from '../../admins/admin.types.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import { getTodayIsoDateUtc, parseIsoDateOnly } from '../hrms.constants.js';
import { requireAuthenticatedEmployee } from '../phase10/phase10.helpers.js';

export class EssService {
  /**
   * Consolidated employee self-service dashboard.
   * Strictly excludes salary amounts — financial data is served only via dedicated authorized endpoints.
   */
  public async getMyDashboard(auth: AdminAuthorizationContext) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const today = parseIsoDateOnly(getTodayIsoDateUtc());

    const [
      unreadNotifications,
      pendingLeaves,
      assignedAssets,
      upcomingHolidays,
      pendingResignations,
      latestPayslipRef,
    ] = await Promise.all([
      prisma.hrNotification.count({ where: { userId: auth.userId, readAt: null } }),
      prisma.leaveRequest.count({ where: { organizationId: auth.organizationId, employeeProfileId: emp.id, status: { in: ['SUBMITTED', 'IN_REVIEW'] } } }),
      prisma.assetAssignment.count({ where: { organizationId: auth.organizationId, employeeProfileId: emp.id, returnedAt: null } }),
      prisma.holiday.findMany({
        where: { organizationId: auth.organizationId, startDate: { gte: today } },
        take: 5,
        orderBy: { startDate: 'asc' },
        select: { id: true, holidayName: true, startDate: true },
      }),
      prisma.employeeResignation.count({
        where: {
          organizationId: auth.organizationId,
          employeeProfileId: emp.id,
          status: { in: ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'SERVING_NOTICE'] },
        },
      }),
      prisma.payslip.findFirst({
        where: { organizationId: auth.organizationId, employeeProfileId: emp.id },
        orderBy: { createdAt: 'desc' },
        select: { id: true, payslipNumber: true, generatedAt: true },
      }),
    ]);

    return {
      identity: {
        employeeProfileId: emp.id,
        employeeCode: emp.employeeCode,
        fullName: emp.user.fullName,
        designation: emp.designation,
      },
      summary: {
        unreadNotifications,
        pendingLeaves,
        assignedAssets,
        pendingResignations,
      },
      latestPayslipReference: latestPayslipRef,
      upcomingHolidays,
    };
  }

  public async getMyNotifications(auth: AdminAuthorizationContext) {
    return prisma.hrNotification.findMany({
      where: { organizationId: auth.organizationId, userId: auth.userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  public async getMyUnreadNotificationCount(auth: AdminAuthorizationContext) {
    const count = await prisma.hrNotification.count({
      where: { organizationId: auth.organizationId, userId: auth.userId, readAt: null },
    });
    return { unreadCount: count };
  }

  public async markNotificationRead(auth: AdminAuthorizationContext, id: string) {
    await prisma.hrNotification.updateMany({
      where: { id, organizationId: auth.organizationId, userId: auth.userId, readAt: null },
      data: { readAt: new Date() },
    });
    return { read: true };
  }

  public async markAllNotificationsRead(auth: AdminAuthorizationContext) {
    const res = await prisma.hrNotification.updateMany({
      where: { organizationId: auth.organizationId, userId: auth.userId, readAt: null },
      data: { readAt: new Date() },
    });
    return { markedCount: res.count };
  }

  public async getMyRequestSummary(auth: AdminAuthorizationContext) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const [pendingLeaves, pendingReg, pendingOt, pendingLoans, pendingExpenses, openGrievances] =
      await Promise.all([
        prisma.leaveRequest.count({ where: { employeeProfileId: emp.id, status: { in: ['SUBMITTED', 'IN_REVIEW'] } } }),
        prisma.attendanceRegularizationRequest.count({ where: { employeeProfileId: emp.id, status: { in: ['SUBMITTED', 'IN_REVIEW'] } } }),
        prisma.overtimeRequest.count({ where: { employeeProfileId: emp.id, status: 'PENDING_APPROVAL' } }),
        prisma.employeeLoanApplication.count({ where: { employeeProfileId: emp.id, status: { in: ['SUBMITTED', 'UNDER_REVIEW'] } } }),
        prisma.expenseClaim.count({ where: { employeeProfileId: emp.id, status: 'SUBMITTED' } }),
        prisma.employeeGrievance.count({
          where: { employeeProfileId: emp.id, status: { notIn: ['CLOSED', 'RESOLVED'] } },
        }),
      ]);
    return { pendingLeaves, pendingRegularizations: pendingReg, pendingOvertime: pendingOt, pendingLoans, pendingExpenses, openGrievances };
  }

  /**
   * Permission-aware navigation metadata for frontend integration.
   * NOTE: Frontend visibility NEVER replaces backend authorization enforcement!
   */
  public async getMyNavigation(auth: AdminAuthorizationContext) {
    const items = [
      { key: 'dashboard', path: '/me/dashboard', enabled: true },
      { key: 'profile', path: '/me/profile', enabled: true },
      { key: 'attendance', path: '/me/attendance', enabled: true },
      { key: 'leaves', path: '/me/leaves', enabled: true },
      { key: 'payslips', path: '/me/payslips', enabled: true },
      { key: 'assets', path: '/me/assets', enabled: true },
      { key: 'trainings', path: '/me/trainings', enabled: true },
      { key: 'announcements', path: '/me/announcements', enabled: true },
      { key: 'grievances', path: '/me/grievances', enabled: true },
      { key: 'resignations', path: '/me/resignations', enabled: true },
    ];

    let canViewAnalytics = auth.isSuperAdmin;
    let canManageRecruitment = auth.isSuperAdmin;
    if (!auth.isSuperAdmin) {
      try {
        const analyticsScope = await hrmsAccessService.getAccessibleHrBranches(auth.userId, 'HR_ANALYTICS', 'READ');
        canViewAnalytics = analyticsScope.branchIds.length > 0;
        const recruitScope = await hrmsAccessService.getAccessibleHrBranches(auth.userId, 'HR_RECRUITMENT', 'READ');
        canManageRecruitment = recruitScope.branchIds.length > 0;
      } catch {
        // default false
      }
    }

    return {
      selfService: items,
      adminMenus: [
        ...(canViewAnalytics ? [{ key: 'hr_dashboard', path: '/dashboard', enabled: true }] : []),
        ...(canManageRecruitment ? [{ key: 'recruitment', path: '/jobs', enabled: true }] : []),
      ],
      securityNotice: 'Navigation flags are UI hints only; every backend API independently enforces authorization.',
    };
  }
}

export const essService = new EssService();
