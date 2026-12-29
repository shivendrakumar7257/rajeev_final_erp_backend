import { Router, type NextFunction, type Request, type Response } from 'express';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../../config/database.js';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { ApiError } from '../../../utils/apiError.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import { employeeProfileService } from '../employee-profiles/profile.service.js';
import { addDaysToIsoDate, getTodayIsoDateUtc, parseIsoDateOnly } from '../hrms.constants.js';

const summaryQuerySchema = z
  .object({
    branchId: z.uuid().optional(),
    departmentId: z.uuid().optional(),
  })
  .strict();

export const phase8SummaryRouter = Router();
phase8SummaryRouter.use(authenticate, requireOnboardedUser);

phase8SummaryRouter.get(
  '/summary',
  validate({ query: summaryQuerySchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const auth = req.auth!;
      const query = res.locals.validated!.query as { branchId?: string; departmentId?: string };

      const dirScope = await hrmsAccessService.getAccessibleHrBranches(
        auth.userId,
        'HR_EMPLOYEE_DIRECTORY',
        'READ',
      );
      if (!dirScope.isSuperAdmin && dirScope.branchIds.length === 0) {
        throw ApiError.forbidden('HR access required to view Phase 8 summary', 'FORBIDDEN');
      }
      if (query.branchId && !dirScope.isSuperAdmin && !dirScope.branchIds.includes(query.branchId)) {
        throw ApiError.forbidden('Requested branch is outside your authorized scope', 'FORBIDDEN');
      }

      const branchIds = query.branchId
        ? [query.branchId]
        : dirScope.isSuperAdmin
          ? null
          : dirScope.branchIds;

      const todayIso = getTodayIsoDateUtc();
      const todayDate = parseIsoDateOnly(todayIso);
      const expiringSoonDate = parseIsoDateOnly(addDaysToIsoDate(todayIso, 30));

      const empWhere: Prisma.EmployeeProfileWhereInput = {
        organizationId: auth.organizationId,
        user: { isActive: true },
        ...(branchIds !== null
          ? {
              OR: [
                { assignments: { some: { branchId: { in: branchIds }, revokedAt: null } } },
                {
                  departmentAssignments: {
                    some: {
                      branchId: { in: branchIds },
                      OR: [{ effectiveTo: null }, { effectiveTo: { gte: todayDate } }],
                    },
                  },
                },
              ],
            }
          : {}),
        ...(query.departmentId
          ? {
              departmentAssignments: {
                some: {
                  departmentId: query.departmentId,
                  OR: [{ effectiveTo: null }, { effectiveTo: { gte: todayDate } }],
                },
              },
            }
          : {}),
      };

      const employees = await prisma.employeeProfile.findMany({
        where: empWhere,
        select: { id: true },
      });
      const employeeIds = employees.map((e) => e.id);

      let completeProfiles = 0;
      let incompleteProfiles = 0;
      for (const emp of employees) {
        const comp = await employeeProfileService.computeProfileCompletion(auth.organizationId, emp.id);
        if (comp.percentage === 100) completeProfiles += 1;
        else incompleteProfiles += 1;
      }

      const sensScope = auth.isSuperAdmin
        ? { isSuperAdmin: true, branchIds: [] as string[] }
        : await hrmsAccessService.getAccessibleHrBranches(
            auth.userId,
            'HR_SENSITIVE_DOCUMENTS',
            'READ',
          );
      const includeSensitive = sensScope.isSuperAdmin || sensScope.branchIds.length > 0;

      const docFilter: Prisma.EmployeeDocumentWhereInput = {
        organizationId: auth.organizationId,
        employeeProfileId: { in: employeeIds },
        deletedAt: null,
        ...(includeSensitive ? {} : { category: { isSensitive: false } }),
      };

      const [
        pendingDocumentVerifications,
        verifiedDocuments,
        rejectedDocuments,
        expiringDocuments,
        expiredDocuments,
        activeIdCards,
        lostIdCards,
        pendingOnboarding,
        submittedOnboarding,
        completedOnboarding,
        overdueOnboardingTasks,
      ] = await (async () => {
        if (employeeIds.length === 0) {
          return [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] as const;
        }
        // Sequential queries to remain safe on Prisma adapter-pg single-client contexts
        const pendingDocs = await prisma.employeeDocument.count({
          where: { ...docFilter, currentVersion: { verificationStatus: 'PENDING' } },
        });
        const verifiedDocs = await prisma.employeeDocument.count({
          where: { ...docFilter, currentVersion: { verificationStatus: 'VERIFIED' } },
        });
        const rejectedDocs = await prisma.employeeDocument.count({
          where: {
            ...docFilter,
            currentVersion: { verificationStatus: { in: ['REJECTED', 'REUPLOAD_REQUIRED'] } },
          },
        });
        const expiringDocs = await prisma.employeeDocument.count({
          where: {
            ...docFilter,
            currentVersion: { expiryDate: { gte: todayDate, lte: expiringSoonDate } },
          },
        });
        const expiredDocs = await prisma.employeeDocument.count({
          where: { ...docFilter, currentVersion: { expiryDate: { lt: todayDate } } },
        });
        const actCards = await prisma.employeeIdCard.count({
          where: {
            organizationId: auth.organizationId,
            employeeProfileId: { in: employeeIds },
            status: 'ACTIVE',
          },
        });
        const lstCards = await prisma.employeeIdCard.count({
          where: {
            organizationId: auth.organizationId,
            employeeProfileId: { in: employeeIds },
            status: 'LOST',
          },
        });
        const pendOb = await prisma.employeeHrOnboarding.count({
          where: {
            organizationId: auth.organizationId,
            employeeProfileId: { in: employeeIds },
            status: { in: ['NOT_STARTED', 'IN_PROGRESS', 'CHANGES_REQUESTED'] },
          },
        });
        const subOb = await prisma.employeeHrOnboarding.count({
          where: {
            organizationId: auth.organizationId,
            employeeProfileId: { in: employeeIds },
            status: 'SUBMITTED',
          },
        });
        const compOb = await prisma.employeeHrOnboarding.count({
          where: {
            organizationId: auth.organizationId,
            employeeProfileId: { in: employeeIds },
            status: 'COMPLETED',
          },
        });
        const overdueTasks = await prisma.employeeOnboardingTask.count({
          where: {
            onboarding: {
              organizationId: auth.organizationId,
              employeeProfileId: { in: employeeIds },
              status: { in: ['IN_PROGRESS', 'CHANGES_REQUESTED', 'SUBMITTED'] },
            },
            status: { in: ['PENDING', 'IN_PROGRESS', 'REJECTED'] },
            dueDate: { lt: todayDate },
          },
        });
        return [
          pendingDocs,
          verifiedDocs,
          rejectedDocs,
          expiringDocs,
          expiredDocs,
          actCards,
          lstCards,
          pendOb,
          subOb,
          compOb,
          overdueTasks,
        ] as const;
      })();

      sendSuccess(res, 200, 'Phase 8 employee management summary fetched successfully', {
        totalEligibleEmployees: employeeIds.length,
        completeEmployeeProfiles: completeProfiles,
        incompleteEmployeeProfiles: incompleteProfiles,
        pendingDocumentVerifications,
        verifiedDocuments,
        rejectedDocuments,
        expiringDocuments,
        expiredDocuments,
        activeIdCards,
        pendingIdCards: Math.max(0, employeeIds.length - activeIdCards),
        lostIdCards,
        pendingOnboarding,
        submittedOnboarding,
        completedOnboarding,
        overdueOnboardingTasks,
      });
    } catch (err) {
      next(err);
    }
  },
);
