import type {
  EmploymentType,
  OnboardingResponsibleParty,
  OnboardingStatus,
  OnboardingTaskType,
  Prisma,
} from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { emailService } from '../../../services/email/email.service.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import type { PrismaDbClient } from '../../audit/audit.repository.js';
import { auditService } from '../../audit/audit.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import { employeeProfileService } from '../employee-profiles/profile.service.js';
import {
  addDaysToIsoDate,
  formatDateOnly,
  getTodayIsoDateUtc,
  isPrismaUniqueError,
  parseIsoDateOnly,
} from '../hrms.constants.js';

const ACTIVE_ONBOARDING_STATUSES: OnboardingStatus[] = [
  'NOT_STARTED',
  'IN_PROGRESS',
  'SUBMITTED',
  'CHANGES_REQUESTED',
  'APPROVED',
];

function computeProgress(
  tasks: Array<{ status: string; isMandatory: boolean; dueDate: Date | null }>,
  todayIso = getTodayIsoDateUtc(),
) {
  const totalTasks = tasks.length;
  const completedTasks = tasks.filter((t) => t.status === 'COMPLETED' || t.status === 'SKIPPED').length;
  const rejectedTasks = tasks.filter((t) => t.status === 'REJECTED').length;
  const pendingTasks = tasks.filter(
    (t) => t.status === 'PENDING' || t.status === 'IN_PROGRESS',
  ).length;
  const overdueTasks = tasks.filter((t) => {
    if (t.status === 'COMPLETED' || t.status === 'SKIPPED' || !t.dueDate) return false;
    return formatDateOnly(t.dueDate) < todayIso;
  }).length;

  const mandatoryTasks = tasks.filter((t) => t.isMandatory);
  const mandatoryCompleted = mandatoryTasks.filter((t) => t.status === 'COMPLETED').length;
  const mandatoryTotal = mandatoryTasks.length;
  // Explicitly handle zero mandatory tasks (no division by zero!)
  const completionPercentage =
    mandatoryTotal === 0 ? 100 : Math.round((mandatoryCompleted / mandatoryTotal) * 100);

  return {
    totalTasks,
    completedTasks,
    pendingTasks,
    rejectedTasks,
    overdueTasks,
    mandatoryProgress: {
      completed: mandatoryCompleted,
      total: mandatoryTotal,
    },
    completionPercentage,
  };
}

function mapOnboardingDto(row: {
  id: string;
  organizationId: string;
  employeeProfileId: string;
  templateId: string;
  templateVersion: number;
  status: OnboardingStatus;
  startedAt: Date;
  dueDate: Date | null;
  submittedAt: Date | null;
  approvedAt: Date | null;
  approvedBy: string | null;
  completedAt: Date | null;
  rejectionReason: string | null;
  rowVersion: number;
  createdAt: Date;
  updatedAt: Date;
  tasks: Array<{
    id: string;
    taskName: string;
    description: string | null;
    taskType: OnboardingTaskType;
    isMandatory: boolean;
    responsibleParty: OnboardingResponsibleParty;
    displayOrder: number;
    requiredDocumentCategoryId: string | null;
    policyVersionId: string | null;
    requiresApproval: boolean;
    status: string;
    dueDate: Date | null;
    completedBy: string | null;
    completedAt: Date | null;
    reviewedBy: string | null;
    reviewedAt: Date | null;
    rejectionReason: string | null;
    notes: string | null;
    history: unknown;
  }>;
  employeeProfile?: {
    id: string;
    employeeCode: string;
    user: { fullName: string };
  };
}) {
  const todayIso = getTodayIsoDateUtc();
  return {
    id: row.id,
    employeeProfileId: row.employeeProfileId,
    ...(row.employeeProfile
      ? {
          employee: {
            id: row.employeeProfile.id,
            employeeCode: row.employeeProfile.employeeCode,
            fullName: row.employeeProfile.user.fullName,
          },
        }
      : {}),
    templateId: row.templateId,
    templateVersion: row.templateVersion,
    status: row.status,
    startedAt: row.startedAt.toISOString(),
    dueDate: row.dueDate ? formatDateOnly(row.dueDate) : null,
    submittedAt: row.submittedAt?.toISOString() ?? null,
    approvedAt: row.approvedAt?.toISOString() ?? null,
    approvedBy: row.approvedBy,
    completedAt: row.completedAt?.toISOString() ?? null,
    rejectionReason: row.rejectionReason,
    rowVersion: row.rowVersion,
    progress: computeProgress(row.tasks, todayIso),
    tasks: row.tasks.map((t) => ({
      ...t,
      dueDate: t.dueDate ? formatDateOnly(t.dueDate) : null,
      isOverdue:
        t.dueDate !== null &&
        t.status !== 'COMPLETED' &&
        t.status !== 'SKIPPED' &&
        formatDateOnly(t.dueDate) < todayIso,
      completedAt: t.completedAt?.toISOString() ?? null,
      reviewedAt: t.reviewedAt?.toISOString() ?? null,
    })),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class OnboardingService {
  // ============================================================================
  // Onboarding Templates
  // ============================================================================

  public async createTemplate(
    auth: AdminAuthorizationContext,
    input: {
      templateName: string;
      description?: string | null;
      isDefault: boolean;
      applicableBranchIds: string[];
      applicableDepartmentIds: string[];
      applicableDesignationIds: string[];
      applicableEmploymentTypes: EmploymentType[];
      isActive: boolean;
      items: Array<{
        itemName: string;
        description?: string | null;
        itemType: OnboardingTaskType;
        responsibleParty: OnboardingResponsibleParty;
        isMandatory: boolean;
        displayOrder: number;
        requiredDocumentCategoryId?: string | null;
        policyVersionId?: string | null;
        dueAfterDays?: number | null;
        requiresApproval: boolean;
      }>;
    },
    meta: RequestAuditMeta,
  ) {
    if (!auth.isSuperAdmin) {
      const scope = await hrmsAccessService.getAccessibleHrBranches(
        auth.userId,
        'HR_ONBOARDING',
        'WRITE',
      );
      if (scope.branchIds.length === 0) {
        throw ApiError.forbidden('HR_ONBOARDING WRITE permission required', 'FORBIDDEN');
      }
    } else {
      await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);
    }

    try {
      return await prisma.$transaction(async (tx) => {
        // Validate referenced doc categories & published policies
        for (const item of input.items) {
          if (item.requiredDocumentCategoryId) {
            const cat = await tx.employeeDocumentCategory.findFirst({
              where: {
                id: item.requiredDocumentCategoryId,
                organizationId: auth.organizationId,
                deletedAt: null,
              },
              select: { id: true },
            });
            if (!cat) {
              throw ApiError.validation([
                {
                  field: 'requiredDocumentCategoryId',
                  message: 'Referenced document category not found in organization',
                },
              ]);
            }
          }
          if (item.policyVersionId) {
            const pv = await tx.hrPolicyVersion.findFirst({
              where: {
                id: item.policyVersionId,
                organizationId: auth.organizationId,
                status: 'PUBLISHED',
              },
              select: { id: true },
            });
            if (!pv) {
              throw ApiError.validation([
                {
                  field: 'policyVersionId',
                  message: 'Referenced policy version must exist and be PUBLISHED',
                },
              ]);
            }
          }
        }

        const tpl = await tx.onboardingTemplate.create({
          data: {
            organizationId: auth.organizationId,
            templateName: input.templateName,
            description: input.description ?? null,
            isDefault: input.isDefault,
            applicableBranchIds: input.applicableBranchIds,
            applicableDepartmentIds: input.applicableDepartmentIds,
            applicableDesignationIds: input.applicableDesignationIds,
            applicableEmploymentTypes: input.applicableEmploymentTypes,
            isActive: input.isActive,
            versionNumber: 1,
            createdBy: auth.userId,
            items: {
              create: input.items.map((item, idx) => ({
                itemName: item.itemName,
                description: item.description ?? null,
                itemType: item.itemType,
                responsibleParty: item.responsibleParty,
                isMandatory: item.isMandatory,
                displayOrder: item.displayOrder ?? idx,
                requiredDocumentCategoryId: item.requiredDocumentCategoryId ?? null,
                policyVersionId: item.policyVersionId ?? null,
                dueAfterDays: item.dueAfterDays ?? null,
                requiresApproval: item.requiresApproval,
              })),
            },
          },
          include: { items: { orderBy: [{ displayOrder: 'asc' }] } },
        });

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'ONBOARDING_TEMPLATE_CREATED',
            entityType: 'OnboardingTemplate',
            entityId: tpl.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: {
              templateName: tpl.templateName,
              itemCount: tpl.items.length,
              isDefault: tpl.isDefault,
              isActive: tpl.isActive,
            },
          },
          tx,
        );
        return tpl;
      });
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict(
          'An active default onboarding template already exists for this organization',
          'DEFAULT_TEMPLATE_CONFLICT',
        );
      }
      throw err;
    }
  }

  public async listTemplates(auth: AdminAuthorizationContext) {
    await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);
    if (!auth.isSuperAdmin) {
      const scope = await hrmsAccessService.getAccessibleHrBranches(
        auth.userId,
        'HR_ONBOARDING',
        'READ',
      );
      if (scope.branchIds.length === 0) throw ApiError.forbidden('Forbidden', 'FORBIDDEN');
    }

    const templates = await prisma.onboardingTemplate.findMany({
      where: { organizationId: auth.organizationId },
      orderBy: [{ createdAt: 'desc' }],
      include: { items: { orderBy: [{ displayOrder: 'asc' }] } },
    });
    return { templates };
  }

  public async getTemplateById(auth: AdminAuthorizationContext, id: string) {
    await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);
    if (!auth.isSuperAdmin) {
      const scope = await hrmsAccessService.getAccessibleHrBranches(
        auth.userId,
        'HR_ONBOARDING',
        'READ',
      );
      if (scope.branchIds.length === 0) throw ApiError.forbidden('Forbidden', 'FORBIDDEN');
    }
    const tpl = await prisma.onboardingTemplate.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: { items: { orderBy: [{ displayOrder: 'asc' }] } },
    });
    if (!tpl) throw ApiError.notFound('Onboarding template not found', 'ONBOARDING_TEMPLATE_NOT_FOUND');
    return tpl;
  }

  public async updateTemplate(
    auth: AdminAuthorizationContext,
    id: string,
    input: Record<string, unknown>,
    meta: RequestAuditMeta,
  ) {
    if (!auth.isSuperAdmin) {
      const scope = await hrmsAccessService.getAccessibleHrBranches(
        auth.userId,
        'HR_ONBOARDING',
        'WRITE',
      );
      if (scope.branchIds.length === 0) throw ApiError.forbidden('Forbidden', 'FORBIDDEN');
    } else {
      await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);
    }

    try {
      return await prisma.$transaction(async (tx) => {
        const existing = await tx.onboardingTemplate.findFirst({
          where: { id, organizationId: auth.organizationId },
        });
        if (!existing) {
          throw ApiError.notFound('Onboarding template not found', 'ONBOARDING_TEMPLATE_NOT_FOUND');
        }

        const items = input.items as
          | Array<{
              itemName: string;
              description?: string | null;
              itemType: OnboardingTaskType;
              responsibleParty: OnboardingResponsibleParty;
              isMandatory: boolean;
              displayOrder: number;
              requiredDocumentCategoryId?: string | null;
              policyVersionId?: string | null;
              dueAfterDays?: number | null;
              requiresApproval: boolean;
            }>
          | undefined;

        if (items) {
          await tx.onboardingTemplateItem.deleteMany({ where: { templateId: id } });
          if (items.length > 0) {
            await tx.onboardingTemplateItem.createMany({
              data: items.map((item, idx) => ({
                templateId: id,
                itemName: item.itemName,
                description: item.description ?? null,
                itemType: item.itemType,
                responsibleParty: item.responsibleParty,
                isMandatory: item.isMandatory,
                displayOrder: item.displayOrder ?? idx,
                requiredDocumentCategoryId: item.requiredDocumentCategoryId ?? null,
                policyVersionId: item.policyVersionId ?? null,
                dueAfterDays: item.dueAfterDays ?? null,
                requiresApproval: item.requiresApproval,
              })),
            });
          }
        }

        const updated = await tx.onboardingTemplate.update({
          where: { id },
          data: {
            ...(input.templateName !== undefined ? { templateName: input.templateName as string } : {}),
            ...(input.description !== undefined
              ? { description: input.description as string | null }
              : {}),
            ...(input.isDefault !== undefined ? { isDefault: input.isDefault as boolean } : {}),
            ...(input.isActive !== undefined ? { isActive: input.isActive as boolean } : {}),
            ...(input.applicableBranchIds !== undefined
              ? { applicableBranchIds: input.applicableBranchIds as string[] }
              : {}),
            ...(input.applicableDepartmentIds !== undefined
              ? { applicableDepartmentIds: input.applicableDepartmentIds as string[] }
              : {}),
            ...(input.applicableDesignationIds !== undefined
              ? { applicableDesignationIds: input.applicableDesignationIds as string[] }
              : {}),
            ...(input.applicableEmploymentTypes !== undefined
              ? { applicableEmploymentTypes: input.applicableEmploymentTypes as EmploymentType[] }
              : {}),
            // Increment versionNumber so historical employee snapshots stay distinguishable
            versionNumber: { increment: 1 },
          },
          include: { items: { orderBy: [{ displayOrder: 'asc' }] } },
        });

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'ONBOARDING_TEMPLATE_UPDATED',
            entityType: 'OnboardingTemplate',
            entityId: id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { versionNumber: updated.versionNumber, updatedFields: Object.keys(input) },
          },
          tx,
        );

        return updated;
      });
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict(
          'An active default onboarding template already exists for this organization',
          'DEFAULT_TEMPLATE_CONFLICT',
        );
      }
      throw err;
    }
  }

  public async updateTemplateStatus(
    auth: AdminAuthorizationContext,
    id: string,
    isActive: boolean,
    meta: RequestAuditMeta,
  ) {
    return this.updateTemplate(auth, id, { isActive }, meta);
  }

  // ============================================================================
  // Template Resolution & Starting Onboarding
  // ============================================================================

  public async findApplicableTemplate(
    organizationId: string,
    employeeProfileId: string,
    db: PrismaDbClient = prisma,
  ) {
    const activeTemplates = await db.onboardingTemplate.findMany({
      where: { organizationId, isActive: true },
      include: { items: { orderBy: [{ displayOrder: 'asc' }] } },
    });
    if (activeTemplates.length === 0) return null;

    const emp = await db.employeeProfile.findFirst({
      where: { id: employeeProfileId, organizationId },
      select: { employmentType: true },
    });
    const branchIds = await hrmsAccessService.getEmployeeActiveBranchIds(
      organizationId,
      employeeProfileId,
      db,
    );
    const primary = await hrmsAccessService.getPrimaryBranchDepartmentDesignation(
      organizationId,
      employeeProfileId,
      db,
    );

    const specificMatches = activeTemplates.filter((tpl) => {
      if (tpl.isDefault) return false;
      const hasRules =
        tpl.applicableBranchIds.length > 0 ||
        tpl.applicableDepartmentIds.length > 0 ||
        tpl.applicableDesignationIds.length > 0 ||
        tpl.applicableEmploymentTypes.length > 0;
      if (!hasRules) return false;

      const branchOk =
        tpl.applicableBranchIds.length === 0 ||
        tpl.applicableBranchIds.some((b) => branchIds.includes(b));
      const deptOk =
        tpl.applicableDepartmentIds.length === 0 ||
        (primary.departmentId !== null &&
          tpl.applicableDepartmentIds.includes(primary.departmentId));
      const desigOk =
        tpl.applicableDesignationIds.length === 0 ||
        (primary.designationId !== null &&
          tpl.applicableDesignationIds.includes(primary.designationId));
      const typeOk =
        tpl.applicableEmploymentTypes.length === 0 ||
        (emp?.employmentType !== null &&
          emp?.employmentType !== undefined &&
          tpl.applicableEmploymentTypes.includes(emp.employmentType));
      return branchOk && deptOk && desigOk && typeOk;
    });

    if (specificMatches.length === 1) return specificMatches[0]!;
    if (specificMatches.length > 1) {
      // Conflicting automatic selection — require manual selection rather than guessing
      return null;
    }

    return activeTemplates.find((tpl) => tpl.isDefault) ?? null;
  }

  public async tryAutoStartOnboarding(
    auth: AdminAuthorizationContext,
    employeeProfileId: string,
    meta: RequestAuditMeta,
  ): Promise<{ started: boolean; onboardingId?: string; status: OnboardingStatus }> {
    const template = await this.findApplicableTemplate(auth.organizationId, employeeProfileId);
    if (!template) {
      return { started: false, status: 'NOT_STARTED' };
    }
    try {
      const ob = await this.startOnboarding(auth, employeeProfileId, template.id, meta, {
        skipScopeCheck: true,
      });
      return { started: true, onboardingId: ob.id, status: ob.status };
    } catch {
      return { started: false, status: 'NOT_STARTED' };
    }
  }

  public async startOnboarding(
    auth: AdminAuthorizationContext,
    employeeId: string,
    templateId: string | undefined,
    meta: RequestAuditMeta,
    options: { skipScopeCheck?: boolean } = {},
  ) {
    if (!options.skipScopeCheck) {
      await hrmsAccessService.assertEmployeeHrmsScope(auth, employeeId, 'HR_ONBOARDING', 'WRITE');
    }

    const template = templateId
      ? await prisma.onboardingTemplate.findFirst({
          where: { id: templateId, organizationId: auth.organizationId, isActive: true },
          include: { items: { orderBy: [{ displayOrder: 'asc' }] } },
        })
      : await this.findApplicableTemplate(auth.organizationId, employeeId);

    if (!template) {
      throw ApiError.notFound(
        'No active applicable onboarding template found. Provide a valid active templateId.',
        'ONBOARDING_TEMPLATE_NOT_FOUND',
      );
    }

    const todayIso = getTodayIsoDateUtc();
    const maxDueDays = template.items.reduce(
      (max, item) => Math.max(max, item.dueAfterDays ?? 0),
      0,
    );
    const overallDueDate = maxDueDays > 0 ? parseIsoDateOnly(addDaysToIsoDate(todayIso, maxDueDays)) : null;

    let onboarding;
    try {
      onboarding = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`
          SELECT "id" FROM "employee_profiles"
          WHERE "id" = ${employeeId}::uuid AND "organization_id" = ${auth.organizationId}::uuid
          FOR UPDATE
        `;

        const active = await tx.employeeHrOnboarding.findFirst({
          where: {
            employeeProfileId: employeeId,
            status: { in: ACTIVE_ONBOARDING_STATUSES },
          },
          select: { id: true },
        });
        if (active) {
          throw ApiError.conflict(
            'Employee already has an active HR onboarding workflow',
            'ACTIVE_ONBOARDING_EXISTS',
          );
        }

        const created = await tx.employeeHrOnboarding.create({
          data: {
            organizationId: auth.organizationId,
            employeeProfileId: employeeId,
            templateId: template.id,
            templateVersion: template.versionNumber,
            templateSnapshot: {
              id: template.id,
              templateName: template.templateName,
              versionNumber: template.versionNumber,
              items: template.items.map((item) => ({
                itemName: item.itemName,
                itemType: item.itemType,
                responsibleParty: item.responsibleParty,
                isMandatory: item.isMandatory,
                displayOrder: item.displayOrder,
                requiredDocumentCategoryId: item.requiredDocumentCategoryId,
                policyVersionId: item.policyVersionId,
                dueAfterDays: item.dueAfterDays,
                requiresApproval: item.requiresApproval,
              })),
            },
            status: 'IN_PROGRESS',
            startedAt: new Date(),
            dueDate: overallDueDate,
            tasks: {
              create: template.items.map((item, idx) => ({
                taskName: item.itemName,
                description: item.description,
                taskType: item.itemType,
                isMandatory: item.isMandatory,
                responsibleParty: item.responsibleParty,
                displayOrder: item.displayOrder ?? idx,
                requiredDocumentCategoryId: item.requiredDocumentCategoryId,
                policyVersionId: item.policyVersionId,
                requiresApproval: item.requiresApproval,
                status: 'PENDING',
                dueDate:
                  item.dueAfterDays !== null
                    ? parseIsoDateOnly(addDaysToIsoDate(todayIso, item.dueAfterDays))
                    : null,
              })),
            },
          },
          include: {
            tasks: { orderBy: [{ displayOrder: 'asc' }] },
            employeeProfile: {
              select: {
                id: true,
                employeeCode: true,
                user: { select: { fullName: true, email: true } },
              },
            },
          },
        });

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'ONBOARDING_STARTED',
            entityType: 'EmployeeHrOnboarding',
            entityId: created.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: {
              employeeProfileId: employeeId,
              templateId: template.id,
              templateVersion: template.versionNumber,
              taskCount: created.tasks.length,
            },
          },
          tx,
        );

        return created;
      });
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict(
          'Employee already has an active HR onboarding workflow',
          'ACTIVE_ONBOARDING_EXISTS',
        );
      }
      throw err;
    }

    // Notify employee safely (email failure never rolls back onboarding creation)
    await emailService
      .sendOnboardingStartedEmail(onboarding.employeeProfile.user.email, {
        fullName: onboarding.employeeProfile.user.fullName,
        employeeCode: onboarding.employeeProfile.employeeCode,
        templateName: template.templateName,
        taskCount: onboarding.tasks.length,
        dueDate: onboarding.dueDate ? formatDateOnly(onboarding.dueDate) : null,
      })
      .catch(() => undefined);

    return mapOnboardingDto(onboarding);
  }

  // ============================================================================
  // Task Evidence Validation (always DB-authoritative!)
  // ============================================================================

  private async verifyTaskEvidence(
    organizationId: string,
    employeeProfileId: string,
    task: {
      taskType: OnboardingTaskType;
      requiredDocumentCategoryId: string | null;
      policyVersionId: string | null;
    },
    db: PrismaDbClient,
  ): Promise<void> {
    const todayIso = getTodayIsoDateUtc();

    switch (task.taskType) {
      case 'PROFILE_COMPLETION': {
        const comp = await employeeProfileService.computeProfileCompletion(
          organizationId,
          employeeProfileId,
          db,
        );
        if (!comp.applicableSections.personalInformation || !comp.applicableSections.emergencyContacts) {
          throw ApiError.validation(
            comp.missingFields.map((f) => ({ field: f, message: `Missing required field: ${f}` })),
            'Complete required profile information and emergency contact first',
            'TASK_EVIDENCE_MISSING',
          );
        }
        return;
      }
      case 'DOCUMENT_UPLOAD': {
        if (!task.requiredDocumentCategoryId) return;
        const doc = await db.employeeDocument.findFirst({
          where: {
            organizationId,
            employeeProfileId,
            categoryId: task.requiredDocumentCategoryId,
            deletedAt: null,
            currentVersionId: { not: null },
          },
          include: { currentVersion: { select: { expiryDate: true } } },
        });
        if (!doc || !doc.currentVersion) {
          throw ApiError.validation(
            [{ field: 'document', message: 'Required document must be uploaded first' }],
            'Missing required document',
            'TASK_EVIDENCE_MISSING',
          );
        }
        if (doc.currentVersion.expiryDate && formatDateOnly(doc.currentVersion.expiryDate) < todayIso) {
          throw ApiError.validation(
            [{ field: 'document', message: 'Uploaded mandatory document is expired' }],
            'Expired mandatory document',
            'DOCUMENT_EXPIRED',
          );
        }
        return;
      }
      case 'DOCUMENT_VERIFICATION': {
        if (!task.requiredDocumentCategoryId) return;
        const doc = await db.employeeDocument.findFirst({
          where: {
            organizationId,
            employeeProfileId,
            categoryId: task.requiredDocumentCategoryId,
            deletedAt: null,
          },
          include: {
            currentVersion: { select: { verificationStatus: true, expiryDate: true } },
          },
        });
        if (!doc || !doc.currentVersion) {
          throw ApiError.validation(
            [{ field: 'document', message: 'Required document has not been uploaded' }],
            'Missing required document',
            'TASK_EVIDENCE_MISSING',
          );
        }
        if (doc.currentVersion.expiryDate && formatDateOnly(doc.currentVersion.expiryDate) < todayIso) {
          throw ApiError.validation(
            [{ field: 'document', message: 'Mandatory document is expired and cannot satisfy verification' }],
            'Expired mandatory document',
            'DOCUMENT_EXPIRED',
          );
        }
        if (doc.currentVersion.verificationStatus !== 'VERIFIED') {
          throw ApiError.validation(
            [
              {
                field: 'verificationStatus',
                message: `Current document version must be VERIFIED (current: ${doc.currentVersion.verificationStatus})`,
              },
            ],
            'Document verification incomplete',
            'DOCUMENT_NOT_VERIFIED',
          );
        }
        return;
      }
      case 'POLICY_ACKNOWLEDGMENT': {
        if (!task.policyVersionId) return;
        const ack = await db.employeePolicyAcknowledgment.findUnique({
          where: {
            employeeProfileId_policyVersionId: {
              employeeProfileId,
              policyVersionId: task.policyVersionId,
            },
          },
        });
        if (!ack) {
          throw ApiError.validation(
            [{ field: 'policyVersionId', message: 'Employee must acknowledge the required published policy first' }],
            'Policy acknowledgment missing',
            'TASK_EVIDENCE_MISSING',
          );
        }
        return;
      }
      case 'DEPARTMENT_ASSIGNMENT':
      case 'DESIGNATION_ASSIGNMENT': {
        const primary = await hrmsAccessService.getPrimaryBranchDepartmentDesignation(
          organizationId,
          employeeProfileId,
          db,
        );
        if (task.taskType === 'DEPARTMENT_ASSIGNMENT' && !primary.departmentId) {
          throw ApiError.validation(
            [{ field: 'departmentId', message: 'Employee must have an active department assignment' }],
            'Department assignment missing',
            'TASK_EVIDENCE_MISSING',
          );
        }
        if (task.taskType === 'DESIGNATION_ASSIGNMENT' && !primary.designationId) {
          throw ApiError.validation(
            [{ field: 'designationId', message: 'Employee must have an active designation assignment' }],
            'Designation assignment missing',
            'TASK_EVIDENCE_MISSING',
          );
        }
        return;
      }
      case 'REPORTING_MANAGER': {
        const emp = await db.employeeProfile.findUnique({
          where: { id: employeeProfileId },
          select: { reportingManagerId: true },
        });
        if (!emp?.reportingManagerId) {
          throw ApiError.validation(
            [{ field: 'reportingManagerId', message: 'Reporting manager must be assigned' }],
            'Reporting manager missing',
            'TASK_EVIDENCE_MISSING',
          );
        }
        return;
      }
      case 'APPOINTMENT_LETTER': {
        const letter = await db.employeeLetter.findFirst({
          where: {
            organizationId,
            employeeProfileId,
            letterType: 'APPOINTMENT_LETTER',
            status: 'ISSUED',
          },
          select: { id: true },
        });
        if (!letter) {
          throw ApiError.validation(
            [{ field: 'letter', message: 'An issued Appointment Letter is required' }],
            'Appointment letter missing',
            'TASK_EVIDENCE_MISSING',
          );
        }
        return;
      }
      case 'ID_CARD_ISSUANCE': {
        const card = await db.employeeIdCard.findFirst({
          where: { organizationId, employeeProfileId, status: 'ACTIVE' },
          select: { id: true },
        });
        if (!card) {
          throw ApiError.validation(
            [{ field: 'idCard', message: 'An active employee ID card is required' }],
            'ID card missing',
            'TASK_EVIDENCE_MISSING',
          );
        }
        return;
      }
      case 'MANUAL_TASK':
      default:
        return;
    }
  }

  // ============================================================================
  // Read & List Onboardings
  // ============================================================================

  public async getEmployeeOnboarding(
    auth: AdminAuthorizationContext,
    employeeId: string,
    mode: 'HR' | 'SELF',
  ) {
    if (mode === 'SELF') {
      const own = await hrmsAccessService.requireOwnEmployeeProfile(auth);
      if (own.id !== employeeId) throw ApiError.forbidden('Forbidden', 'FORBIDDEN');
    } else {
      await hrmsAccessService.assertEmployeeHrmsScope(auth, employeeId, 'HR_ONBOARDING', 'READ');
    }

    const row = await prisma.employeeHrOnboarding.findFirst({
      where: { organizationId: auth.organizationId, employeeProfileId: employeeId },
      orderBy: [{ createdAt: 'desc' }],
      include: { tasks: { orderBy: [{ displayOrder: 'asc' }] } },
    });

    if (!row) {
      return {
        status: 'NOT_STARTED' as const,
        onboarding: null,
      };
    }
    return {
      status: row.status,
      onboarding: mapOnboardingDto(row),
    };
  }

  public async getOnboardingById(auth: AdminAuthorizationContext, id: string) {
    const row = await prisma.employeeHrOnboarding.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: {
        tasks: { orderBy: [{ displayOrder: 'asc' }] },
        employeeProfile: {
          select: { id: true, employeeCode: true, user: { select: { fullName: true } } },
        },
      },
    });
    if (!row) throw ApiError.notFound('Onboarding record not found', 'ONBOARDING_NOT_FOUND');

    const own = await prisma.employeeProfile.findFirst({
      where: { userId: auth.userId, organizationId: auth.organizationId },
      select: { id: true },
    });
    if (own?.id !== row.employeeProfileId) {
      await hrmsAccessService.assertEmployeeHrmsScope(
        auth,
        row.employeeProfileId,
        'HR_ONBOARDING',
        'READ',
      );
    }
    return mapOnboardingDto(row);
  }

  public async listOnboardings(
    auth: AdminAuthorizationContext,
    query: { page: number; limit: number; status?: OnboardingStatus; branchId?: string },
  ) {
    const scope = await hrmsAccessService.getAccessibleHrBranches(
      auth.userId,
      'HR_ONBOARDING',
      'READ',
    );
    if (!scope.isSuperAdmin && scope.branchIds.length === 0) {
      throw ApiError.forbidden('HR_ONBOARDING READ permission required', 'FORBIDDEN');
    }
    if (query.branchId && !scope.isSuperAdmin && !scope.branchIds.includes(query.branchId)) {
      throw ApiError.forbidden('Branch outside authorized scope', 'FORBIDDEN');
    }

    const branchIds = query.branchId
      ? [query.branchId]
      : scope.isSuperAdmin
        ? null
        : scope.branchIds;
    const todayDate = parseIsoDateOnly(getTodayIsoDateUtc());

    const where: Prisma.EmployeeHrOnboardingWhereInput = {
      organizationId: auth.organizationId,
      ...(query.status ? { status: query.status } : {}),
      ...(branchIds !== null
        ? {
            employeeProfile: {
              OR: [
                { assignments: { some: { branchId: { in: branchIds }, revokedAt: null } } },
                { departmentAssignments: { some: { branchId: { in: branchIds }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: todayDate } }] } } },
              ],
            },
          }
        : {}),
    };

    const rows = await prisma.employeeHrOnboarding.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }],
      skip: (query.page - 1) * query.limit,
      take: query.limit,
      include: {
        tasks: { orderBy: [{ displayOrder: 'asc' }] },
        employeeProfile: {
          select: { id: true, employeeCode: true, user: { select: { fullName: true } } },
        },
      },
    });
    const totalRecords = await prisma.employeeHrOnboarding.count({ where });

    return {
      onboardings: rows.map(mapOnboardingDto),
      pagination: {
        page: query.page,
        limit: query.limit,
        totalRecords,
        totalPages: Math.max(1, Math.ceil(totalRecords / query.limit)),
      },
    };
  }

  // ============================================================================
  // Task Completion, Review & Workflow Transitions
  // ============================================================================

  public async completeTask(
    auth: AdminAuthorizationContext,
    onboardingId: string,
    taskId: string,
    notes: string | undefined,
    meta: RequestAuditMeta,
  ) {
    const ob = await prisma.employeeHrOnboarding.findFirst({
      where: { id: onboardingId, organizationId: auth.organizationId },
      include: { employeeProfile: { select: { userId: true } } },
    });
    if (!ob) throw ApiError.notFound('Onboarding not found', 'ONBOARDING_NOT_FOUND');

    if (ob.status !== 'IN_PROGRESS' && ob.status !== 'CHANGES_REQUESTED') {
      throw ApiError.conflict(
        `Tasks cannot be completed when onboarding status is ${ob.status}`,
        'INVALID_ONBOARDING_STATE',
      );
    }

    const task = await prisma.employeeOnboardingTask.findFirst({
      where: { id: taskId, onboardingId },
    });
    if (!task) throw ApiError.notFound('Onboarding task not found', 'ONBOARDING_TASK_NOT_FOUND');

    const isOwnerEmployee = ob.employeeProfile.userId === auth.userId;
    if (task.responsibleParty === 'EMPLOYEE') {
      if (!isOwnerEmployee && !auth.isSuperAdmin) {
        const hasHrWrite = await hrmsAccessService.canAccessEmployeeCapability(
          auth,
          ob.employeeProfileId,
          'HR_ONBOARDING',
          'WRITE',
        );
        if (!hasHrWrite) {
          throw ApiError.forbidden('You are not authorized to complete this task', 'FORBIDDEN');
        }
      }
    } else if (task.responsibleParty === 'HR') {
      if (!auth.isSuperAdmin) {
        await hrmsAccessService.assertEmployeeHrmsScope(
          auth,
          ob.employeeProfileId,
          'HR_ONBOARDING',
          'WRITE',
        );
      }
    } else if (task.responsibleParty === 'REPORTING_MANAGER') {
      const emp = await prisma.employeeProfile.findUnique({
        where: { id: ob.employeeProfileId },
        select: { reportingManager: { select: { userId: true } } },
      });
      const isManager = emp?.reportingManager?.userId === auth.userId;
      if (!isManager && !auth.isSuperAdmin) {
        await hrmsAccessService.assertEmployeeHrmsScope(
          auth,
          ob.employeeProfileId,
          'HR_ONBOARDING',
          'WRITE',
        );
      }
    }

    // DB-authoritative evidence validation!
    await this.verifyTaskEvidence(auth.organizationId, ob.employeeProfileId, task, prisma);

    return prisma.$transaction(async (tx) => {
      const prevHistory = Array.isArray(task.history) ? task.history : [];
      const updated = await tx.employeeOnboardingTask.update({
        where: { id: taskId },
        data: {
          status: 'COMPLETED',
          completedBy: auth.userId,
          completedAt: new Date(),
          notes: notes ?? task.notes,
          rejectionReason: null,
          history: [
            ...(prevHistory as Prisma.InputJsonValue[]),
            {
              action: 'COMPLETED',
              by: auth.userId,
              at: new Date().toISOString(),
              notes: notes ?? null,
            },
          ],
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'ONBOARDING_TASK_COMPLETED',
          entityType: 'EmployeeOnboardingTask',
          entityId: taskId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { onboardingId, taskType: task.taskType },
        },
        tx,
      );
      return updated;
    });
  }

  public async reviewTask(
    auth: AdminAuthorizationContext,
    onboardingId: string,
    taskId: string,
    decision: 'APPROVE' | 'REJECT',
    reason: string | undefined,
    meta: RequestAuditMeta,
  ) {
    const ob = await prisma.employeeHrOnboarding.findFirst({
      where: { id: onboardingId, organizationId: auth.organizationId },
      include: { employeeProfile: { select: { userId: true } } },
    });
    if (!ob) throw ApiError.notFound('Onboarding not found', 'ONBOARDING_NOT_FOUND');

    await hrmsAccessService.assertEmployeeHrmsScope(
      auth,
      ob.employeeProfileId,
      'HR_ONBOARDING_APPROVAL',
      'WRITE',
    );
    if (ob.employeeProfile.userId === auth.userId) {
      throw ApiError.forbidden('Employees cannot review their own onboarding tasks', 'SELF_APPROVAL_FORBIDDEN');
    }

    const task = await prisma.employeeOnboardingTask.findFirst({
      where: { id: taskId, onboardingId },
    });
    if (!task) throw ApiError.notFound('Onboarding task not found', 'ONBOARDING_TASK_NOT_FOUND');

    return prisma.$transaction(async (tx) => {
      const prevHistory = Array.isArray(task.history) ? task.history : [];
      const updated = await tx.employeeOnboardingTask.update({
        where: { id: taskId },
        data: {
          status: decision === 'APPROVE' ? 'COMPLETED' : 'REJECTED',
          reviewedBy: auth.userId,
          reviewedAt: new Date(),
          rejectionReason: decision === 'REJECT' ? (reason ?? null) : null,
          history: [
            ...(prevHistory as Prisma.InputJsonValue[]),
            {
              action: decision === 'APPROVE' ? 'REVIEW_APPROVED' : 'REVIEW_REJECTED',
              by: auth.userId,
              at: new Date().toISOString(),
              reason: reason ?? null,
            },
          ],
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'ONBOARDING_TASK_REVIEWED',
          entityType: 'EmployeeOnboardingTask',
          entityId: taskId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { onboardingId, decision },
        },
        tx,
      );
      return updated;
    });
  }

  public async submitOnboarding(
    auth: AdminAuthorizationContext,
    onboardingId: string,
    meta: RequestAuditMeta,
  ) {
    const ob = await prisma.employeeHrOnboarding.findFirst({
      where: { id: onboardingId, organizationId: auth.organizationId },
      include: {
        tasks: true,
        employeeProfile: { select: { userId: true } },
      },
    });
    if (!ob) throw ApiError.notFound('Onboarding not found', 'ONBOARDING_NOT_FOUND');

    if (ob.employeeProfile.userId !== auth.userId && !auth.isSuperAdmin) {
      await hrmsAccessService.assertEmployeeHrmsScope(
        auth,
        ob.employeeProfileId,
        'HR_ONBOARDING',
        'WRITE',
      );
    }

    if (ob.status !== 'IN_PROGRESS' && ob.status !== 'CHANGES_REQUESTED') {
      throw ApiError.conflict(
        `Cannot submit onboarding from status ${ob.status}`,
        'INVALID_ONBOARDING_TRANSITION',
      );
    }

    const incompleteMandatory = ob.tasks.filter(
      (t) => t.isMandatory && t.status !== 'COMPLETED',
    );
    if (incompleteMandatory.length > 0) {
      throw ApiError.validation(
        incompleteMandatory.map((t) => ({
          field: t.id,
          message: `Mandatory task incomplete: ${t.taskName} (${t.status})`,
        })),
        'All mandatory onboarding tasks must be completed before submission',
        'MANDATORY_TASKS_INCOMPLETE',
      );
    }

    // Re-verify automated evidence for all mandatory tasks before submission
    for (const task of ob.tasks) {
      if (task.isMandatory) {
        await this.verifyTaskEvidence(auth.organizationId, ob.employeeProfileId, task, prisma);
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.employeeHrOnboarding.update({
        where: { id: onboardingId },
        data: {
          status: 'SUBMITTED',
          submittedAt: new Date(),
          rejectionReason: null,
          rowVersion: { increment: 1 },
        },
        include: { tasks: { orderBy: [{ displayOrder: 'asc' }] } },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'ONBOARDING_SUBMITTED',
          entityType: 'EmployeeHrOnboarding',
          entityId: onboardingId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { employeeProfileId: ob.employeeProfileId },
        },
        tx,
      );
      return next;
    });

    return mapOnboardingDto(updated);
  }

  public async approveOnboarding(
    auth: AdminAuthorizationContext,
    onboardingId: string,
    expectedRowVersion: number | undefined,
    meta: RequestAuditMeta,
  ) {
    const ob = await prisma.employeeHrOnboarding.findFirst({
      where: { id: onboardingId, organizationId: auth.organizationId },
      include: { employeeProfile: { select: { userId: true } } },
    });
    if (!ob) throw ApiError.notFound('Onboarding not found', 'ONBOARDING_NOT_FOUND');

    await hrmsAccessService.assertEmployeeHrmsScope(
      auth,
      ob.employeeProfileId,
      'HR_ONBOARDING_APPROVAL',
      'WRITE',
    );
    if (ob.employeeProfile.userId === auth.userId) {
      throw ApiError.forbidden('Self-approval of onboarding is forbidden', 'SELF_APPROVAL_FORBIDDEN');
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id" FROM "employee_hr_onboardings" WHERE "id" = ${onboardingId}::uuid FOR UPDATE
      `;
      const fresh = await tx.employeeHrOnboarding.findUniqueOrThrow({
        where: { id: onboardingId },
        include: { tasks: { orderBy: [{ displayOrder: 'asc' }] } },
      });

      if (fresh.status !== 'SUBMITTED') {
        throw ApiError.conflict(
          `Only SUBMITTED onboardings can be approved (current: ${fresh.status})`,
          'INVALID_ONBOARDING_TRANSITION',
        );
      }
      if (expectedRowVersion !== undefined && fresh.rowVersion !== expectedRowVersion) {
        throw ApiError.conflict(
          'Onboarding was modified concurrently. Refresh and retry.',
          'CONCURRENCY_CONFLICT',
        );
      }

      const incompleteMandatory = fresh.tasks.filter(
        (t) => t.isMandatory && t.status !== 'COMPLETED',
      );
      if (incompleteMandatory.length > 0) {
        throw ApiError.conflict(
          'Cannot approve onboarding with incomplete mandatory tasks',
          'MANDATORY_TASKS_INCOMPLETE',
        );
      }

      const next = await tx.employeeHrOnboarding.update({
        where: { id: onboardingId },
        data: {
          status: 'APPROVED',
          approvedAt: new Date(),
          approvedBy: auth.userId,
          rejectionReason: null,
          rowVersion: { increment: 1 },
        },
        include: { tasks: { orderBy: [{ displayOrder: 'asc' }] } },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'ONBOARDING_APPROVED',
          entityType: 'EmployeeHrOnboarding',
          entityId: onboardingId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { employeeProfileId: ob.employeeProfileId },
        },
        tx,
      );
      return next;
    });

    return mapOnboardingDto(updated);
  }

  public async requestChanges(
    auth: AdminAuthorizationContext,
    onboardingId: string,
    reason: string,
    expectedRowVersion: number | undefined,
    meta: RequestAuditMeta,
  ) {
    const ob = await prisma.employeeHrOnboarding.findFirst({
      where: { id: onboardingId, organizationId: auth.organizationId },
      include: { employeeProfile: { select: { userId: true } } },
    });
    if (!ob) throw ApiError.notFound('Onboarding not found', 'ONBOARDING_NOT_FOUND');

    await hrmsAccessService.assertEmployeeHrmsScope(
      auth,
      ob.employeeProfileId,
      'HR_ONBOARDING_APPROVAL',
      'WRITE',
    );
    if (ob.employeeProfile.userId === auth.userId) {
      throw ApiError.forbidden('Self-review of onboarding is forbidden', 'SELF_APPROVAL_FORBIDDEN');
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id" FROM "employee_hr_onboardings" WHERE "id" = ${onboardingId}::uuid FOR UPDATE
      `;
      const fresh = await tx.employeeHrOnboarding.findUniqueOrThrow({
        where: { id: onboardingId },
      });
      if (fresh.status !== 'SUBMITTED') {
        throw ApiError.conflict(
          `Changes can only be requested for SUBMITTED onboardings (current: ${fresh.status})`,
          'INVALID_ONBOARDING_TRANSITION',
        );
      }
      if (expectedRowVersion !== undefined && fresh.rowVersion !== expectedRowVersion) {
        throw ApiError.conflict('Onboarding was modified concurrently', 'CONCURRENCY_CONFLICT');
      }

      const next = await tx.employeeHrOnboarding.update({
        where: { id: onboardingId },
        data: {
          status: 'CHANGES_REQUESTED',
          rejectionReason: reason,
          rowVersion: { increment: 1 },
        },
        include: { tasks: { orderBy: [{ displayOrder: 'asc' }] } },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'ONBOARDING_CHANGES_REQUESTED',
          entityType: 'EmployeeHrOnboarding',
          entityId: onboardingId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { employeeProfileId: ob.employeeProfileId },
        },
        tx,
      );
      return next;
    });

    return mapOnboardingDto(updated);
  }

  public async completeOnboarding(
    auth: AdminAuthorizationContext,
    onboardingId: string,
    meta: RequestAuditMeta,
  ) {
    const ob = await prisma.employeeHrOnboarding.findFirst({
      where: { id: onboardingId, organizationId: auth.organizationId },
    });
    if (!ob) throw ApiError.notFound('Onboarding not found', 'ONBOARDING_NOT_FOUND');

    await hrmsAccessService.assertEmployeeHrmsScope(
      auth,
      ob.employeeProfileId,
      'HR_ONBOARDING_APPROVAL',
      'WRITE',
    );

    const updated = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id" FROM "employee_hr_onboardings" WHERE "id" = ${onboardingId}::uuid FOR UPDATE
      `;
      const fresh = await tx.employeeHrOnboarding.findUniqueOrThrow({
        where: { id: onboardingId },
      });
      if (fresh.status !== 'APPROVED') {
        throw ApiError.conflict(
          `Only APPROVED onboardings can be marked COMPLETED (current: ${fresh.status})`,
          'INVALID_ONBOARDING_TRANSITION',
        );
      }

      const next = await tx.employeeHrOnboarding.update({
        where: { id: onboardingId },
        data: {
          status: 'COMPLETED',
          completedAt: new Date(),
          rowVersion: { increment: 1 },
        },
        include: { tasks: { orderBy: [{ displayOrder: 'asc' }] } },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'ONBOARDING_COMPLETED',
          entityType: 'EmployeeHrOnboarding',
          entityId: onboardingId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { employeeProfileId: ob.employeeProfileId },
        },
        tx,
      );
      return next;
    });

    return mapOnboardingDto(updated);
  }

  // ============================================================================
  // Employee Self-Service Policy Acknowledgment (Phase 7 policies)
  // ============================================================================

  public async listMyApplicablePolicies(auth: AdminAuthorizationContext) {
    const own = await hrmsAccessService.requireOwnEmployeeProfile(auth);
    const branchIds = await hrmsAccessService.getEmployeeActiveBranchIds(
      auth.organizationId,
      own.id,
    );

    const versions = await prisma.hrPolicyVersion.findMany({
      where: {
        organizationId: auth.organizationId,
        status: 'PUBLISHED',
        policy: {
          organizationId: auth.organizationId,
          OR: [
            { policyScope: 'ORGANIZATION' },
            ...(branchIds.length > 0 ? [{ policyScope: 'BRANCH' as const, branchId: { in: branchIds } }] : []),
          ],
        },
      },
      orderBy: [{ effectiveFrom: 'desc' }, { versionNumber: 'desc' }],
      include: {
        policy: {
          select: { id: true, policyName: true, description: true, policyScope: true, branchId: true },
        },
        policyAcknowledgments: {
          where: { employeeProfileId: own.id },
          select: { acknowledgedAt: true },
        },
      },
    });

    // Expose employee-appropriate summary without management-only configuration
    return {
      policies: versions.map((v) => ({
        versionId: v.id,
        policyId: v.policyId,
        policyName: v.policy.policyName,
        description: v.policy.description,
        policyScope: v.policy.policyScope,
        branchId: v.policy.branchId,
        versionNumber: v.versionNumber,
        effectiveFrom: formatDateOnly(v.effectiveFrom),
        effectiveTo: v.effectiveTo ? formatDateOnly(v.effectiveTo) : null,
        publishedAt: v.publishedAt?.toISOString() ?? null,
        acknowledged: v.policyAcknowledgments.length > 0,
        acknowledgedAt: v.policyAcknowledgments[0]?.acknowledgedAt.toISOString() ?? null,
      })),
    };
  }

  public async acknowledgePolicyVersion(
    auth: AdminAuthorizationContext,
    versionId: string,
    meta: RequestAuditMeta,
  ) {
    const own = await hrmsAccessService.requireOwnEmployeeProfile(auth);
    const branchIds = await hrmsAccessService.getEmployeeActiveBranchIds(
      auth.organizationId,
      own.id,
    );

    const version = await prisma.hrPolicyVersion.findFirst({
      where: {
        id: versionId,
        organizationId: auth.organizationId,
        status: 'PUBLISHED',
        policy: {
          OR: [
            { policyScope: 'ORGANIZATION' },
            ...(branchIds.length > 0 ? [{ policyScope: 'BRANCH' as const, branchId: { in: branchIds } }] : []),
          ],
        },
      },
      include: { policy: { select: { policyName: true } } },
    });

    if (!version) {
      throw ApiError.notFound(
        'Published applicable HR policy version not found',
        'POLICY_VERSION_NOT_FOUND',
      );
    }

    try {
      return await prisma.$transaction(async (tx) => {
        const ack = await tx.employeePolicyAcknowledgment.create({
          data: {
            employeeProfileId: own.id,
            policyVersionId: versionId,
            requestId: meta.requestId,
          },
        });
        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'HR_POLICY_ACKNOWLEDGED',
            entityType: 'EmployeePolicyAcknowledgment',
            entityId: ack.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: {
              employeeProfileId: own.id,
              policyVersionId: versionId,
              policyName: version.policy.policyName,
              versionNumber: version.versionNumber,
            },
          },
          tx,
        );
        return {
          id: ack.id,
          policyVersionId: ack.policyVersionId,
          acknowledgedAt: ack.acknowledgedAt.toISOString(),
        };
      });
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict(
          'You have already acknowledged this policy version',
          'POLICY_ALREADY_ACKNOWLEDGED',
        );
      }
      throw err;
    }
  }
}

export const onboardingService = new OnboardingService();
