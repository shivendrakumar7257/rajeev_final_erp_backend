import type { Prisma } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { maskAadhaarLastFour } from '../../../utils/aadhaar.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import type { PrismaDbClient } from '../../audit/audit.repository.js';
import { auditService } from '../../audit/audit.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import {
  formatDateOnly,
  getTodayIsoDateUtc,
  isPrismaUniqueError,
  parseIsoDateOnly,
} from '../hrms.constants.js';

export interface WorkInterval {
  joiningDate: Date;
  relievingDate: Date | null;
  isCurrentEmployment: boolean;
}

/**
 * Calculates total previous work experience in days, months, and years
 * by merging overlapping employment periods (never double-counting overlaps).
 */
export function calculateNonOverlappingExperience(
  records: WorkInterval[],
  referenceDateIso: string = getTodayIsoDateUtc(),
): { totalDays: number; totalMonths: number; totalYears: number; periodCount: number } {
  if (records.length === 0) {
    return { totalDays: 0, totalMonths: 0, totalYears: 0, periodCount: 0 };
  }

  const refMs = parseIsoDateOnly(referenceDateIso).getTime();
  const intervals = records
    .map((rec) => {
      const start = rec.joiningDate.getTime();
      const end = rec.relievingDate
        ? rec.relievingDate.getTime()
        : rec.isCurrentEmployment
          ? refMs
          : start;
      return { start, end: Math.max(start, end) };
    })
    .sort((a, b) => a.start - b.start || a.end - b.end);

  const merged: Array<{ start: number; end: number }> = [];
  for (const current of intervals) {
    const last = merged[merged.length - 1];
    if (!last || current.start > last.end) {
      merged.push({ ...current });
    } else if (current.end > last.end) {
      last.end = current.end;
    }
  }

  const msPerDay = 24 * 60 * 60 * 1000;
  let totalDays = 0;
  for (const interval of merged) {
    totalDays += Math.floor((interval.end - interval.start) / msPerDay) + 1;
  }

  const totalMonths = Math.round((totalDays / 30.4375) * 10) / 10;
  const totalYears = Math.round((totalDays / 365.25) * 100) / 100;

  return {
    totalDays,
    totalMonths,
    totalYears,
    periodCount: merged.length,
  };
}

export function deriveExpiryMeta(expiryDate: Date | null, todayIso = getTodayIsoDateUtc()) {
  if (!expiryDate) {
    return { expiryDate: null, isExpired: false, isExpiringSoon: false, daysUntilExpiry: null };
  }
  const expIso = formatDateOnly(expiryDate);
  const diffDays = Math.round(
    (parseIsoDateOnly(expIso).getTime() - parseIsoDateOnly(todayIso).getTime()) /
      (24 * 60 * 60 * 1000),
  );
  return {
    expiryDate: expIso,
    isExpired: diffDays < 0,
    isExpiringSoon: diffDays >= 0 && diffDays <= 30,
    daysUntilExpiry: diffDays,
  };
}

export interface ProfileCompletionResult {
  percentage: number;
  completedCount: number;
  totalRequiredCount: number;
  missingFields: string[];
  applicableSections: {
    personalInformation: boolean;
    emergencyContacts: boolean;
    requiredDocuments: boolean;
  };
}

export class EmployeeProfileService {
  private async assertValidDocumentRef(
    tx: PrismaDbClient,
    organizationId: string,
    employeeProfileId: string,
    documentId: string | null | undefined,
    fieldName: string,
  ): Promise<void> {
    if (!documentId) return;
    const doc = await tx.employeeDocument.findFirst({
      where: {
        id: documentId,
        organizationId,
        employeeProfileId,
        deletedAt: null,
      },
      select: { id: true },
    });
    if (!doc) {
      throw ApiError.validation(
        [{ field: fieldName, message: 'Referenced employee document not found' }],
        'Invalid document reference',
      );
    }
  }

  public async computeProfileCompletion(
    organizationId: string,
    employeeProfileId: string,
    db: PrismaDbClient = prisma,
  ): Promise<ProfileCompletionResult> {
    const emp = await db.employeeProfile.findFirst({
      where: { id: employeeProfileId, organizationId },
      include: {
        user: { select: { fullName: true, email: true, mobile: true } },
        emergencyContacts: { where: { deletedAt: null }, select: { id: true, isPrimary: true } },
        documents: {
          where: { deletedAt: null },
          include: {
            currentVersion: {
              select: { verificationStatus: true, expiryDate: true },
            },
          },
        },
        departmentAssignments: {
          where: {
            branch: { isActive: true, deletedAt: null },
            effectiveFrom: { lte: parseIsoDateOnly(getTodayIsoDateUtc()) },
            OR: [{ effectiveTo: null }, { effectiveTo: { gte: parseIsoDateOnly(getTodayIsoDateUtc()) } }],
          },
          select: { branchId: true, departmentId: true, designationId: true },
        },
      },
    });

    if (!emp) {
      throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');
    }

    const checks: Array<{ key: string; filled: boolean }> = [
      { key: 'fullName', filled: Boolean(emp.user.fullName?.trim()) },
      { key: 'email', filled: Boolean(emp.user.email?.trim()) },
      { key: 'mobile', filled: Boolean(emp.user.mobile?.trim()) },
      { key: 'gender', filled: Boolean(emp.gender) },
      { key: 'dateOfBirth', filled: Boolean(emp.dateOfBirth) },
      { key: 'currentAddress', filled: Boolean((emp.currentAddress ?? emp.address)?.trim()) },
      {
        key: 'permanentAddress',
        filled: emp.sameAsCurrentAddress
          ? Boolean((emp.currentAddress ?? emp.address)?.trim())
          : Boolean(emp.permanentAddress?.trim()),
      },
      { key: 'profilePhoto', filled: Boolean(emp.profilePhotoKey?.trim()) },
      { key: 'designation', filled: Boolean(emp.designation?.trim()) },
      { key: 'joiningDate', filled: Boolean(emp.joiningDate) },
      { key: 'emergencyContact', filled: emp.emergencyContacts.length > 0 },
    ];

    // Add applicable mandatory document categories (only those actually configured & applicable)
    const branchIds = new Set(emp.departmentAssignments.map((a) => a.branchId));
    const deptIds = new Set(emp.departmentAssignments.map((a) => a.departmentId));
    const desigIds = new Set(emp.departmentAssignments.map((a) => a.designationId));

    const requiredCategories = await db.employeeDocumentCategory.findMany({
      where: { organizationId, isActive: true, deletedAt: null, isRequired: true },
      select: {
        id: true,
        categoryCode: true,
        applicableBranchIds: true,
        applicableDepartmentIds: true,
        applicableDesignationIds: true,
        applicableEmploymentTypes: true,
      },
    });

    let allRequiredDocsMet = true;
    const todayIso = getTodayIsoDateUtc();
    for (const cat of requiredCategories) {
      const branchOk =
        cat.applicableBranchIds.length === 0 ||
        cat.applicableBranchIds.some((id) => branchIds.has(id));
      const deptOk =
        cat.applicableDepartmentIds.length === 0 ||
        cat.applicableDepartmentIds.some((id) => deptIds.has(id));
      const desigOk =
        cat.applicableDesignationIds.length === 0 ||
        cat.applicableDesignationIds.some((id) => desigIds.has(id));
      const empTypeOk =
        cat.applicableEmploymentTypes.length === 0 ||
        (emp.employmentType !== null && cat.applicableEmploymentTypes.includes(emp.employmentType));

      if (!branchOk || !deptOk || !desigOk || !empTypeOk) continue;

      const hasValidDoc = emp.documents.some((d) => {
        if (d.categoryId !== cat.id || !d.currentVersion) return false;
        const expIso = d.currentVersion.expiryDate
          ? formatDateOnly(d.currentVersion.expiryDate)
          : null;
        return expIso === null || expIso >= todayIso;
      });
      if (!hasValidDoc) allRequiredDocsMet = false;
      checks.push({ key: `document:${cat.categoryCode}`, filled: hasValidDoc });
    }

    const totalRequiredCount = checks.length;
    const completedCount = checks.filter((c) => c.filled).length;
    const missingFields = checks.filter((c) => !c.filled).map((c) => c.key);
    const percentage =
      totalRequiredCount === 0 ? 100 : Math.round((completedCount / totalRequiredCount) * 100);

    return {
      percentage,
      completedCount,
      totalRequiredCount,
      missingFields,
      applicableSections: {
        personalInformation: missingFields.every(
          (f) => !['fullName', 'email', 'mobile', 'gender', 'dateOfBirth', 'currentAddress', 'permanentAddress'].includes(f),
        ),
        emergencyContacts: emp.emergencyContacts.length > 0,
        requiredDocuments: allRequiredDocsMet,
      },
    };
  }

  public async getConsolidatedProfile(
    auth: AdminAuthorizationContext,
    employeeId: string,
    mode: 'HR' | 'SELF',
  ) {
    let authorizedBranchIds: string[] | null = null;
    let canViewSensitive = false;

    if (mode === 'SELF') {
      const own = await hrmsAccessService.requireOwnEmployeeProfile(auth);
      if (own.id !== employeeId) {
        throw ApiError.forbidden('You can only access your own profile', 'FORBIDDEN');
      }
      canViewSensitive = true;
    } else {
      const scope = await hrmsAccessService.assertEmployeeHrmsScope(
        auth,
        employeeId,
        'HR_EMPLOYEE_PROFILE',
        'READ',
      );
      authorizedBranchIds = scope.isSuperAdmin ? null : scope.authorizedBranchIds;
      canViewSensitive =
        auth.isSuperAdmin ||
        (await hrmsAccessService.canAccessEmployeeCapability(
          auth,
          employeeId,
          'HR_SENSITIVE_DOCUMENTS',
          'READ',
        ));
    }

    const emp = await prisma.employeeProfile.findFirst({
      where: { id: employeeId, organizationId: auth.organizationId },
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            email: true,
            mobile: true,
            isActive: true,
            mustChangePassword: true,
          },
        },
        reportingManager: {
          select: {
            id: true,
            employeeCode: true,
            user: { select: { fullName: true } },
          },
        },
        identityDocuments: {
          where: { deletedAt: null },
          select: { id: true, mimeType: true, fileSize: true, createdAt: true },
        },
        assignments: {
          where: { revokedAt: null, branch: { isActive: true, deletedAt: null } },
          include: {
            branch: { select: { id: true, branchCode: true, branchName: true } },
            module: { select: { id: true, moduleName: true } },
          },
        },
        departmentAssignments: {
          where: { branch: { isActive: true, deletedAt: null } },
          orderBy: [{ isPrimary: 'desc' }, { effectiveFrom: 'desc' }],
          include: {
            branch: { select: { id: true, branchCode: true, branchName: true } },
            department: { select: { id: true, departmentCode: true, departmentName: true } },
            designation: { select: { id: true, designationCode: true, designationName: true } },
          },
        },
        emergencyContacts: {
          where: { deletedAt: null },
          orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
        },
        dependents: {
          where: { deletedAt: null },
          orderBy: [{ createdAt: 'asc' }],
        },
        qualifications: {
          where: { deletedAt: null },
          orderBy: [{ passingYear: 'desc' }, { createdAt: 'desc' }],
        },
        workExperiences: {
          where: { deletedAt: null },
          orderBy: [{ joiningDate: 'desc' }],
        },
        professionalRegistrations: {
          where: { deletedAt: null },
          orderBy: [{ issueDate: 'desc' }],
        },
        documents: {
          where: { deletedAt: null },
          include: {
            category: { select: { isSensitive: true } },
            currentVersion: {
              select: { verificationStatus: true, expiryDate: true },
            },
          },
        },
        idCards: {
          orderBy: [{ createdAt: 'desc' }],
          take: 1,
          select: {
            id: true,
            cardNumber: true,
            status: true,
            validFrom: true,
            validUntil: true,
            issuedAt: true,
          },
        },
        hrOnboardings: {
          orderBy: [{ createdAt: 'desc' }],
          take: 1,
          include: { tasks: { select: { status: true, isMandatory: true } } },
        },
      },
    });

    if (!emp) {
      throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');
    }

    const branchSet = authorizedBranchIds ? new Set(authorizedBranchIds) : null;
    const todayIso = getTodayIsoDateUtc();

    const visibleDeptAssignments = emp.departmentAssignments.filter((d) =>
      branchSet ? branchSet.has(d.branchId) : true,
    );
    const visibleModuleAssignments = emp.assignments.filter((a) =>
      branchSet ? branchSet.has(a.branchId) : true,
    );
    const branchAssignmentsMap = new Map<
      string,
      { branchId: string; branchCode: string; branchName: string }
    >();
    for (const d of visibleDeptAssignments) {
      branchAssignmentsMap.set(d.branchId, {
        branchId: d.branchId,
        branchCode: d.branch.branchCode,
        branchName: d.branch.branchName,
      });
    }
    for (const m of visibleModuleAssignments) {
      branchAssignmentsMap.set(m.branchId, {
        branchId: m.branchId,
        branchCode: m.branch.branchCode,
        branchName: m.branch.branchName,
      });
    }

    const visibleDocs = emp.documents.filter((d) => canViewSensitive || !d.category.isSensitive);
    const pendingVerifications = visibleDocs.filter(
      (d) => d.currentVersion?.verificationStatus === 'PENDING',
    ).length;
    const verifiedDocuments = visibleDocs.filter(
      (d) => d.currentVersion?.verificationStatus === 'VERIFIED',
    ).length;
    const rejectedDocuments = visibleDocs.filter(
      (d) =>
        d.currentVersion?.verificationStatus === 'REJECTED' ||
        d.currentVersion?.verificationStatus === 'REUPLOAD_REQUIRED',
    ).length;
    const expiredDocuments = visibleDocs.filter((d) => {
      const exp = d.currentVersion?.expiryDate ? formatDateOnly(d.currentVersion.expiryDate) : null;
      return exp !== null && exp < todayIso;
    }).length;

    const latestCard = emp.idCards[0] ?? null;
    const latestOnboarding = emp.hrOnboardings[0] ?? null;
    const mandatoryTasks = latestOnboarding?.tasks.filter((t) => t.isMandatory) ?? [];
    const completedMandatory = mandatoryTasks.filter((t) => t.status === 'COMPLETED').length;

    const profileCompletion = await this.computeProfileCompletion(auth.organizationId, employeeId);
    const experienceSummary = calculateNonOverlappingExperience(emp.workExperiences, todayIso);

    return {
      id: emp.id,
      employeeCode: emp.employeeCode,
      personalInformation: {
        fullName: emp.user.fullName,
        email: emp.user.email,
        personalEmail: emp.personalEmail,
        mobile: emp.user.mobile,
        secondaryMobile: emp.secondaryMobile,
        gender: emp.gender,
        dateOfBirth: formatDateOnly(emp.dateOfBirth),
        bloodGroup: emp.bloodGroup,
        maritalStatus: emp.maritalStatus,
        nationality: emp.nationality,
        currentAddress: emp.currentAddress ?? emp.address,
        permanentAddress: emp.sameAsCurrentAddress
          ? (emp.currentAddress ?? emp.address)
          : (emp.permanentAddress ?? emp.address),
        sameAsCurrentAddress: emp.sameAsCurrentAddress,
        professionalSummary: emp.professionalSummary,
        profilePhotoUrl: `/api/v1/employees/${emp.id}/photo`,
        ...(mode === 'SELF' || canViewSensitive
          ? { aadhaarNumber: maskAadhaarLastFour(emp.aadhaarLastFour) }
          : {}),
      },
      employmentInformation: {
        employeeCode: emp.employeeCode,
        designation: emp.designation,
        joiningDate: formatDateOnly(emp.joiningDate),
        employmentType: emp.employmentType,
        workLocation: emp.workLocation,
        isActive: emp.user.isActive,
        loginOnboardingCompleted: emp.onboardingCompletedAt !== null && !emp.user.mustChangePassword,
        reportingManager: emp.reportingManager
          ? {
              id: emp.reportingManager.id,
              employeeCode: emp.reportingManager.employeeCode,
              fullName: emp.reportingManager.user.fullName,
            }
          : null,
      },
      departmentAssignments: visibleDeptAssignments.map((d) => ({
        id: d.id,
        branchId: d.branchId,
        branchCode: d.branch.branchCode,
        branchName: d.branch.branchName,
        departmentId: d.departmentId,
        departmentCode: d.department.departmentCode,
        departmentName: d.department.departmentName,
        designationId: d.designationId,
        designationCode: d.designation.designationCode,
        designationName: d.designation.designationName,
        isPrimary: d.isPrimary,
        effectiveFrom: formatDateOnly(d.effectiveFrom),
        effectiveTo: d.effectiveTo ? formatDateOnly(d.effectiveTo) : null,
      })),
      branchAssignments: Array.from(branchAssignmentsMap.values()),
      moduleAssignments: visibleModuleAssignments.map((m) => ({
        id: m.id,
        branchId: m.branchId,
        branchCode: m.branch.branchCode,
        branchName: m.branch.branchName,
        moduleId: m.moduleId,
        moduleName: m.module.moduleName,
        assignmentRole: m.assignmentRole,
      })),
      emergencyContacts: emp.emergencyContacts.map((c) => ({
        id: c.id,
        fullName: c.fullName,
        relationship: c.relationship,
        mobile: c.mobile,
        alternateMobile: c.alternateMobile,
        address: c.address,
        isPrimary: c.isPrimary,
      })),
      dependents:
        mode === 'SELF' || auth.isSuperAdmin || canViewSensitive
          ? emp.dependents.map((d) => ({
              id: d.id,
              fullName: d.fullName,
              relationship: d.relationship,
              dateOfBirth: d.dateOfBirth ? formatDateOnly(d.dateOfBirth) : null,
              gender: d.gender,
              contactNumber: d.contactNumber,
              isEmergencyContact: d.isEmergencyContact,
            }))
          : [],
      qualifications: emp.qualifications.map((q) => ({
        id: q.id,
        qualificationName: q.qualificationName,
        institutionName: q.institutionName,
        universityOrBoard: q.universityOrBoard,
        specialization: q.specialization,
        startYear: q.startYear,
        passingYear: q.passingYear,
        resultType: q.resultType,
        resultValue: q.resultValue,
        documentId: q.documentId,
        verificationStatus: q.verificationStatus,
      })),
      workExperience: {
        summary: experienceSummary,
        items: emp.workExperiences.map((w) => ({
          id: w.id,
          companyName: w.companyName,
          designation: w.designation,
          department: w.department,
          joiningDate: formatDateOnly(w.joiningDate),
          relievingDate: w.relievingDate ? formatDateOnly(w.relievingDate) : null,
          isCurrentEmployment: w.isCurrentEmployment,
          workLocation: w.workLocation,
          reasonForLeaving: w.reasonForLeaving,
          description: w.description,
          experienceDocumentId: w.experienceDocumentId,
          relievingDocumentId: w.relievingDocumentId,
        })),
      },
      professionalRegistrations: emp.professionalRegistrations.map((r) => ({
        id: r.id,
        registrationType: r.registrationType,
        registrationNumber: r.registrationNumber,
        issuingAuthority: r.issuingAuthority,
        registrationCouncil: r.registrationCouncil,
        specialization: r.specialization,
        issueDate: formatDateOnly(r.issueDate),
        ...deriveExpiryMeta(r.expiryDate, todayIso),
        documentId: r.documentId,
        previousRegistrationId: r.previousRegistrationId,
        verificationStatus: r.verificationStatus,
        verifiedAt: r.verifiedAt?.toISOString() ?? null,
      })),
      documentSummary: {
        totalDocuments: visibleDocs.length,
        pendingVerifications,
        verifiedDocuments,
        rejectedDocuments,
        expiredDocuments,
        identityDocumentReferenceCount:
          mode === 'SELF' || canViewSensitive ? emp.identityDocuments.length : 0,
      },
      onboardingSummary: latestOnboarding
        ? {
            id: latestOnboarding.id,
            status: latestOnboarding.status,
            totalTasks: latestOnboarding.tasks.length,
            mandatoryCompleted: completedMandatory,
            mandatoryTotal: mandatoryTasks.length,
            completionPercentage:
              mandatoryTasks.length === 0
                ? 100
                : Math.round((completedMandatory / mandatoryTasks.length) * 100),
          }
        : {
            id: null,
            status: 'NOT_STARTED',
            totalTasks: 0,
            mandatoryCompleted: 0,
            mandatoryTotal: 0,
            completionPercentage: 0,
          },
      idCardSummary: latestCard
        ? {
            id: latestCard.id,
            cardNumber: latestCard.cardNumber,
            status: latestCard.status,
            validFrom: formatDateOnly(latestCard.validFrom),
            validUntil: formatDateOnly(latestCard.validUntil),
            issuedAt: latestCard.issuedAt.toISOString(),
          }
        : null,
      profileCompletion,
    };
  }

  public async updateProfile(
    auth: AdminAuthorizationContext,
    employeeId: string,
    input: Record<string, unknown>,
    mode: 'HR' | 'SELF',
    meta: RequestAuditMeta,
  ) {
    if (mode === 'SELF') {
      const own = await hrmsAccessService.requireOwnEmployeeProfile(auth);
      if (own.id !== employeeId) {
        throw ApiError.forbidden('You can only update your own profile', 'FORBIDDEN');
      }
    } else {
      // Updating profile fields is a global employee mutation; require coverage of all active branches
      await hrmsAccessService.assertEmployeeHrmsScope(
        auth,
        employeeId,
        'HR_EMPLOYEE_PROFILE',
        'WRITE',
        { requireAllBranches: true },
      );
    }

    await prisma.$transaction(async (tx) => {
      const existing = await tx.employeeProfile.findFirst({
        where: { id: employeeId, organizationId: auth.organizationId },
      });
      if (!existing) {
        throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');
      }

      const nextCurrentAddress =
        input.currentAddress !== undefined
          ? ((input.currentAddress as string | null) ?? existing.currentAddress ?? existing.address)
          : (existing.currentAddress ?? existing.address);

      const nextSameAsCurrent =
        input.sameAsCurrentAddress !== undefined
          ? (input.sameAsCurrentAddress as boolean)
          : existing.sameAsCurrentAddress;

      let nextPermanentAddress: string;
      if (nextSameAsCurrent) {
        nextPermanentAddress = nextCurrentAddress;
      } else if (input.permanentAddress !== undefined) {
        if (!input.permanentAddress || typeof input.permanentAddress !== 'string') {
          throw ApiError.validation([
            {
              field: 'permanentAddress',
              message: 'permanentAddress is required when sameAsCurrentAddress is false',
            },
          ]);
        }
        nextPermanentAddress = input.permanentAddress;
      } else {
        nextPermanentAddress = existing.permanentAddress ?? nextCurrentAddress;
      }

      if (mode === 'HR' && typeof input.reportingManagerId === 'string') {
        if (input.reportingManagerId === employeeId) {
          throw ApiError.validation([
            { field: 'reportingManagerId', message: 'Employee cannot report to themselves' },
          ]);
        }
        const mgr = await tx.employeeProfile.findFirst({
          where: { id: input.reportingManagerId, organizationId: auth.organizationId },
          select: { id: true },
        });
        if (!mgr) {
          throw ApiError.validation([
            { field: 'reportingManagerId', message: 'Reporting manager not found in organization' },
          ]);
        }
      }

      const data: Prisma.EmployeeProfileUncheckedUpdateInput = {
        updatedBy: auth.userId,
        currentAddress: nextCurrentAddress,
        permanentAddress: nextPermanentAddress,
        sameAsCurrentAddress: nextSameAsCurrent,
        // Keep Phase 6 legacy address synchronized to avoid contradictory values
        address: nextCurrentAddress,
      };

      if (input.secondaryMobile !== undefined) data.secondaryMobile = input.secondaryMobile;
      if (input.bloodGroup !== undefined) data.bloodGroup = input.bloodGroup;
      if (input.maritalStatus !== undefined)
        data.maritalStatus = input.maritalStatus;
      if (input.nationality !== undefined) data.nationality = input.nationality;
      if (input.personalEmail !== undefined) data.personalEmail = input.personalEmail;
      if (input.professionalSummary !== undefined)
        data.professionalSummary = input.professionalSummary;

      if (mode === 'HR') {
        if (input.workLocation !== undefined) data.workLocation = input.workLocation;
        if (input.gender !== undefined)
          data.gender = input.gender as Prisma.EmployeeProfileUncheckedUpdateInput['gender'];
        if (input.employmentType !== undefined)
          data.employmentType = input.employmentType;
        if (input.reportingManagerId !== undefined)
          data.reportingManagerId = input.reportingManagerId;
      }

      await tx.employeeProfile.update({
        where: { id: employeeId },
        data,
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'EMPLOYEE_PROFILE_UPDATED',
          entityType: 'EmployeeProfile',
          entityId: employeeId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            mode,
            updatedFields: Object.keys(input),
          },
        },
        tx,
      );
    });

    return this.getConsolidatedProfile(auth, employeeId, mode);
  }

  public async getProfileCompletion(
    auth: AdminAuthorizationContext,
    employeeId: string,
    mode: 'HR' | 'SELF',
  ) {
    if (mode === 'SELF') {
      const own = await hrmsAccessService.requireOwnEmployeeProfile(auth);
      if (own.id !== employeeId) {
        throw ApiError.forbidden('Forbidden', 'FORBIDDEN');
      }
    } else {
      await hrmsAccessService.assertEmployeeHrmsScope(auth, employeeId, 'HR_EMPLOYEE_PROFILE', 'READ');
    }
    return this.computeProfileCompletion(auth.organizationId, employeeId);
  }

  // ============================================================================
  // Emergency Contacts
  // ============================================================================

  public async listEmergencyContacts(
    auth: AdminAuthorizationContext,
    employeeId: string,
    mode: 'HR' | 'SELF',
  ) {
    if (mode === 'SELF') {
      const own = await hrmsAccessService.requireOwnEmployeeProfile(auth);
      if (own.id !== employeeId) throw ApiError.forbidden('Forbidden', 'FORBIDDEN');
    } else {
      await hrmsAccessService.assertEmployeeHrmsScope(auth, employeeId, 'HR_EMPLOYEE_PROFILE', 'READ');
    }

    const items = await prisma.employeeEmergencyContact.findMany({
      where: { organizationId: auth.organizationId, employeeProfileId: employeeId, deletedAt: null },
      orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
    });
    return { emergencyContacts: items };
  }

  public async createEmergencyContact(
    auth: AdminAuthorizationContext,
    employeeId: string,
    input: {
      fullName: string;
      relationship: string;
      mobile: string;
      alternateMobile?: string | null;
      address?: string | null;
      isPrimary: boolean;
    },
    mode: 'HR' | 'SELF',
    meta: RequestAuditMeta,
  ) {
    if (mode === 'SELF') {
      const own = await hrmsAccessService.requireOwnEmployeeProfile(auth);
      if (own.id !== employeeId) throw ApiError.forbidden('Forbidden', 'FORBIDDEN');
    } else {
      await hrmsAccessService.assertEmployeeHrmsScope(
        auth,
        employeeId,
        'HR_EMPLOYEE_PROFILE',
        'WRITE',
        { requireAllBranches: true },
      );
    }

    try {
      return await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`
          SELECT "id" FROM "employee_profiles"
          WHERE "id" = ${employeeId}::uuid AND "organization_id" = ${auth.organizationId}::uuid
          FOR UPDATE
        `;

        if (input.isPrimary) {
          await tx.employeeEmergencyContact.updateMany({
            where: { employeeProfileId: employeeId, isPrimary: true, deletedAt: null },
            data: { isPrimary: false },
          });
        }

        const created = await tx.employeeEmergencyContact.create({
          data: {
            organizationId: auth.organizationId,
            employeeProfileId: employeeId,
            fullName: input.fullName,
            relationship: input.relationship,
            mobile: input.mobile,
            alternateMobile: input.alternateMobile ?? null,
            address: input.address ?? null,
            isPrimary: input.isPrimary,
          },
        });

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'EMPLOYEE_EMERGENCY_CONTACT_CREATED',
            entityType: 'EmployeeEmergencyContact',
            entityId: created.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { employeeProfileId: employeeId, isPrimary: created.isPrimary },
          },
          tx,
        );

        return created;
      });
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict(
          'Only one active primary emergency contact is permitted per employee',
          'PRIMARY_CONTACT_CONFLICT',
        );
      }
      throw err;
    }
  }

  public async updateEmergencyContact(
    auth: AdminAuthorizationContext,
    employeeId: string,
    contactId: string,
    input: {
      fullName?: string;
      relationship?: string;
      mobile?: string;
      alternateMobile?: string | null;
      address?: string | null;
      isPrimary?: boolean;
    },
    mode: 'HR' | 'SELF',
    meta: RequestAuditMeta,
  ) {
    if (mode === 'SELF') {
      const own = await hrmsAccessService.requireOwnEmployeeProfile(auth);
      if (own.id !== employeeId) throw ApiError.forbidden('Forbidden', 'FORBIDDEN');
    } else {
      await hrmsAccessService.assertEmployeeHrmsScope(
        auth,
        employeeId,
        'HR_EMPLOYEE_PROFILE',
        'WRITE',
        { requireAllBranches: true },
      );
    }

    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id" FROM "employee_profiles"
        WHERE "id" = ${employeeId}::uuid AND "organization_id" = ${auth.organizationId}::uuid
        FOR UPDATE
      `;
      const existing = await tx.employeeEmergencyContact.findFirst({
        where: {
          id: contactId,
          employeeProfileId: employeeId,
          organizationId: auth.organizationId,
          deletedAt: null,
        },
      });
      if (!existing) {
        throw ApiError.notFound('Emergency contact not found', 'EMERGENCY_CONTACT_NOT_FOUND');
      }

      if (input.isPrimary === true) {
        await tx.employeeEmergencyContact.updateMany({
          where: {
            employeeProfileId: employeeId,
            isPrimary: true,
            deletedAt: null,
            id: { not: contactId },
          },
          data: { isPrimary: false },
        });
      }

      const updated = await tx.employeeEmergencyContact.update({
        where: { id: contactId },
        data: {
          ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
          ...(input.relationship !== undefined ? { relationship: input.relationship } : {}),
          ...(input.mobile !== undefined ? { mobile: input.mobile } : {}),
          ...(input.alternateMobile !== undefined ? { alternateMobile: input.alternateMobile } : {}),
          ...(input.address !== undefined ? { address: input.address } : {}),
          ...(input.isPrimary !== undefined ? { isPrimary: input.isPrimary } : {}),
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'EMPLOYEE_EMERGENCY_CONTACT_UPDATED',
          entityType: 'EmployeeEmergencyContact',
          entityId: updated.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { employeeProfileId: employeeId, updatedFields: Object.keys(input) },
        },
        tx,
      );

      return updated;
    });
  }

  public async deleteEmergencyContact(
    auth: AdminAuthorizationContext,
    employeeId: string,
    contactId: string,
    mode: 'HR' | 'SELF',
    meta: RequestAuditMeta,
  ) {
    if (mode === 'SELF') {
      const own = await hrmsAccessService.requireOwnEmployeeProfile(auth);
      if (own.id !== employeeId) throw ApiError.forbidden('Forbidden', 'FORBIDDEN');
    } else {
      await hrmsAccessService.assertEmployeeHrmsScope(
        auth,
        employeeId,
        'HR_EMPLOYEE_PROFILE',
        'WRITE',
        { requireAllBranches: true },
      );
    }

    await prisma.$transaction(async (tx) => {
      const existing = await tx.employeeEmergencyContact.findFirst({
        where: {
          id: contactId,
          employeeProfileId: employeeId,
          organizationId: auth.organizationId,
          deletedAt: null,
        },
      });
      if (!existing) {
        throw ApiError.notFound('Emergency contact not found', 'EMERGENCY_CONTACT_NOT_FOUND');
      }

      await tx.employeeEmergencyContact.update({
        where: { id: contactId },
        data: { deletedAt: new Date(), isPrimary: false },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'EMPLOYEE_EMERGENCY_CONTACT_DELETED',
          entityType: 'EmployeeEmergencyContact',
          entityId: contactId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { employeeProfileId: employeeId },
        },
        tx,
      );
    });
  }

  // ============================================================================
  // Dependents (restricted visibility)
  // ============================================================================

  public async listDependents(
    auth: AdminAuthorizationContext,
    employeeId: string,
    mode: 'HR' | 'SELF',
  ) {
    if (mode === 'SELF') {
      const own = await hrmsAccessService.requireOwnEmployeeProfile(auth);
      if (own.id !== employeeId) throw ApiError.forbidden('Forbidden', 'FORBIDDEN');
    } else {
      await hrmsAccessService.assertEmployeeHrmsScope(auth, employeeId, 'HR_EMPLOYEE_PROFILE', 'READ');
      // Dependents are private family information — require HR_SENSITIVE_DOCUMENTS or Super Admin
      if (!auth.isSuperAdmin) {
        const canSensitive = await hrmsAccessService.canAccessEmployeeCapability(
          auth,
          employeeId,
          'HR_SENSITIVE_DOCUMENTS',
          'READ',
        );
        if (!canSensitive) {
          throw ApiError.forbidden(
            'HR_SENSITIVE_DOCUMENTS permission is required to view dependent information',
            'FORBIDDEN',
          );
        }
      }
    }

    const items = await prisma.employeeDependent.findMany({
      where: { organizationId: auth.organizationId, employeeProfileId: employeeId, deletedAt: null },
      orderBy: [{ createdAt: 'asc' }],
    });
    return {
      dependents: items.map((d) => ({
        id: d.id,
        fullName: d.fullName,
        relationship: d.relationship,
        dateOfBirth: d.dateOfBirth ? formatDateOnly(d.dateOfBirth) : null,
        gender: d.gender,
        contactNumber: d.contactNumber,
        isEmergencyContact: d.isEmergencyContact,
        createdAt: d.createdAt.toISOString(),
        updatedAt: d.updatedAt.toISOString(),
      })),
    };
  }

  public async createDependent(
    auth: AdminAuthorizationContext,
    employeeId: string,
    input: {
      fullName: string;
      relationship: string;
      dateOfBirth?: string | null;
      gender?: Prisma.EmployeeDependentCreateInput['gender'];
      contactNumber?: string | null;
      isEmergencyContact: boolean;
    },
    mode: 'HR' | 'SELF',
    meta: RequestAuditMeta,
  ) {
    if (mode === 'SELF') {
      const own = await hrmsAccessService.requireOwnEmployeeProfile(auth);
      if (own.id !== employeeId) throw ApiError.forbidden('Forbidden', 'FORBIDDEN');
    } else {
      await hrmsAccessService.assertEmployeeHrmsScope(
        auth,
        employeeId,
        'HR_EMPLOYEE_PROFILE',
        'WRITE',
        { requireAllBranches: true },
      );
    }

    return prisma.$transaction(async (tx) => {
      const created = await tx.employeeDependent.create({
        data: {
          organizationId: auth.organizationId,
          employeeProfileId: employeeId,
          fullName: input.fullName,
          relationship: input.relationship,
          dateOfBirth: input.dateOfBirth ? parseIsoDateOnly(input.dateOfBirth) : null,
          gender: input.gender ?? null,
          contactNumber: input.contactNumber ?? null,
          isEmergencyContact: input.isEmergencyContact,
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'EMPLOYEE_DEPENDENT_CREATED',
          entityType: 'EmployeeDependent',
          entityId: created.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { employeeProfileId: employeeId },
        },
        tx,
      );
      return {
        ...created,
        dateOfBirth: created.dateOfBirth ? formatDateOnly(created.dateOfBirth) : null,
      };
    });
  }

  public async updateDependent(
    auth: AdminAuthorizationContext,
    employeeId: string,
    dependentId: string,
    input: Record<string, unknown>,
    mode: 'HR' | 'SELF',
    meta: RequestAuditMeta,
  ) {
    if (mode === 'SELF') {
      const own = await hrmsAccessService.requireOwnEmployeeProfile(auth);
      if (own.id !== employeeId) throw ApiError.forbidden('Forbidden', 'FORBIDDEN');
    } else {
      await hrmsAccessService.assertEmployeeHrmsScope(
        auth,
        employeeId,
        'HR_EMPLOYEE_PROFILE',
        'WRITE',
        { requireAllBranches: true },
      );
    }

    return prisma.$transaction(async (tx) => {
      const existing = await tx.employeeDependent.findFirst({
        where: {
          id: dependentId,
          employeeProfileId: employeeId,
          organizationId: auth.organizationId,
          deletedAt: null,
        },
      });
      if (!existing) throw ApiError.notFound('Dependent not found', 'DEPENDENT_NOT_FOUND');

      const updated = await tx.employeeDependent.update({
        where: { id: dependentId },
        data: {
          ...(input.fullName !== undefined ? { fullName: input.fullName as string } : {}),
          ...(input.relationship !== undefined
            ? { relationship: input.relationship as string }
            : {}),
          ...(input.dateOfBirth !== undefined
            ? {
                dateOfBirth: input.dateOfBirth
                  ? parseIsoDateOnly(input.dateOfBirth as string)
                  : null,
              }
            : {}),
          ...(input.gender !== undefined
            ? { gender: input.gender }
            : {}),
          ...(input.contactNumber !== undefined
            ? { contactNumber: input.contactNumber as string | null }
            : {}),
          ...(input.isEmergencyContact !== undefined
            ? { isEmergencyContact: input.isEmergencyContact as boolean }
            : {}),
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'EMPLOYEE_DEPENDENT_UPDATED',
          entityType: 'EmployeeDependent',
          entityId: dependentId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { employeeProfileId: employeeId },
        },
        tx,
      );
      return {
        ...updated,
        dateOfBirth: updated.dateOfBirth ? formatDateOnly(updated.dateOfBirth) : null,
      };
    });
  }

  public async deleteDependent(
    auth: AdminAuthorizationContext,
    employeeId: string,
    dependentId: string,
    mode: 'HR' | 'SELF',
    meta: RequestAuditMeta,
  ) {
    if (mode === 'SELF') {
      const own = await hrmsAccessService.requireOwnEmployeeProfile(auth);
      if (own.id !== employeeId) throw ApiError.forbidden('Forbidden', 'FORBIDDEN');
    } else {
      await hrmsAccessService.assertEmployeeHrmsScope(
        auth,
        employeeId,
        'HR_EMPLOYEE_PROFILE',
        'WRITE',
        { requireAllBranches: true },
      );
    }

    await prisma.$transaction(async (tx) => {
      const existing = await tx.employeeDependent.findFirst({
        where: {
          id: dependentId,
          employeeProfileId: employeeId,
          organizationId: auth.organizationId,
          deletedAt: null,
        },
      });
      if (!existing) throw ApiError.notFound('Dependent not found', 'DEPENDENT_NOT_FOUND');

      await tx.employeeDependent.update({
        where: { id: dependentId },
        data: { deletedAt: new Date() },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'EMPLOYEE_DEPENDENT_DELETED',
          entityType: 'EmployeeDependent',
          entityId: dependentId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { employeeProfileId: employeeId },
        },
        tx,
      );
    });
  }

  // ============================================================================
  // Educational Qualifications
  // ============================================================================

  public async listQualifications(
    auth: AdminAuthorizationContext,
    employeeId: string,
    mode: 'HR' | 'SELF',
  ) {
    if (mode === 'SELF') {
      const own = await hrmsAccessService.requireOwnEmployeeProfile(auth);
      if (own.id !== employeeId) throw ApiError.forbidden('Forbidden', 'FORBIDDEN');
    } else {
      await hrmsAccessService.assertEmployeeHrmsScope(auth, employeeId, 'HR_EMPLOYEE_PROFILE', 'READ');
    }

    const items = await prisma.employeeQualification.findMany({
      where: { organizationId: auth.organizationId, employeeProfileId: employeeId, deletedAt: null },
      orderBy: [{ passingYear: 'desc' }, { createdAt: 'desc' }],
    });
    return { qualifications: items };
  }

  public async createQualification(
    auth: AdminAuthorizationContext,
    employeeId: string,
    input: {
      qualificationName: string;
      institutionName: string;
      universityOrBoard: string;
      specialization?: string | null;
      startYear?: number | null;
      passingYear?: number | null;
      resultType?: Prisma.EmployeeQualificationUncheckedCreateInput['resultType'];
      resultValue?: string | null;
      documentId?: string | null;
    },
    mode: 'HR' | 'SELF',
    meta: RequestAuditMeta,
  ) {
    if (mode === 'SELF') {
      const own = await hrmsAccessService.requireOwnEmployeeProfile(auth);
      if (own.id !== employeeId) throw ApiError.forbidden('Forbidden', 'FORBIDDEN');
    } else {
      await hrmsAccessService.assertEmployeeHrmsScope(
        auth,
        employeeId,
        'HR_EMPLOYEE_PROFILE',
        'WRITE',
        { requireAllBranches: true },
      );
    }

    return prisma.$transaction(async (tx) => {
      await this.assertValidDocumentRef(
        tx,
        auth.organizationId,
        employeeId,
        input.documentId,
        'documentId',
      );
      const created = await tx.employeeQualification.create({
        data: {
          organizationId: auth.organizationId,
          employeeProfileId: employeeId,
          qualificationName: input.qualificationName,
          institutionName: input.institutionName,
          universityOrBoard: input.universityOrBoard,
          specialization: input.specialization ?? null,
          startYear: input.startYear ?? null,
          passingYear: input.passingYear ?? null,
          resultType: input.resultType ?? null,
          resultValue: input.resultValue ?? null,
          documentId: input.documentId ?? null,
          verificationStatus: 'PENDING',
          createdBy: auth.userId,
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'EMPLOYEE_QUALIFICATION_CREATED',
          entityType: 'EmployeeQualification',
          entityId: created.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { employeeProfileId: employeeId, qualificationName: created.qualificationName },
        },
        tx,
      );
      return created;
    });
  }

  public async updateQualification(
    auth: AdminAuthorizationContext,
    employeeId: string,
    qualificationId: string,
    input: Record<string, unknown>,
    mode: 'HR' | 'SELF',
    meta: RequestAuditMeta,
  ) {
    if (mode === 'SELF') {
      const own = await hrmsAccessService.requireOwnEmployeeProfile(auth);
      if (own.id !== employeeId) throw ApiError.forbidden('Forbidden', 'FORBIDDEN');
    } else {
      await hrmsAccessService.assertEmployeeHrmsScope(
        auth,
        employeeId,
        'HR_EMPLOYEE_PROFILE',
        'WRITE',
        { requireAllBranches: true },
      );
    }

    return prisma.$transaction(async (tx) => {
      const existing = await tx.employeeQualification.findFirst({
        where: {
          id: qualificationId,
          employeeProfileId: employeeId,
          organizationId: auth.organizationId,
          deletedAt: null,
        },
      });
      if (!existing) throw ApiError.notFound('Qualification not found', 'QUALIFICATION_NOT_FOUND');

      const nextStart =
        input.startYear !== undefined ? (input.startYear as number | null) : existing.startYear;
      const nextPass =
        input.passingYear !== undefined
          ? (input.passingYear as number | null)
          : existing.passingYear;
      if (nextStart !== null && nextPass !== null && nextPass < nextStart) {
        throw ApiError.validation([
          { field: 'passingYear', message: 'passingYear must be >= startYear' },
        ]);
      }

      if (input.documentId !== undefined) {
        await this.assertValidDocumentRef(
          tx,
          auth.organizationId,
          employeeId,
          input.documentId as string | null,
          'documentId',
        );
      }

      const updated = await tx.employeeQualification.update({
        where: { id: qualificationId },
        data: {
          ...(input.qualificationName !== undefined
            ? { qualificationName: input.qualificationName as string }
            : {}),
          ...(input.institutionName !== undefined
            ? { institutionName: input.institutionName as string }
            : {}),
          ...(input.universityOrBoard !== undefined
            ? { universityOrBoard: input.universityOrBoard as string }
            : {}),
          ...(input.specialization !== undefined
            ? { specialization: input.specialization as string | null }
            : {}),
          startYear: nextStart,
          passingYear: nextPass,
          ...(input.resultType !== undefined
            ? { resultType: input.resultType }
            : {}),
          ...(input.resultValue !== undefined
            ? { resultValue: input.resultValue as string | null }
            : {}),
          ...(input.documentId !== undefined
            ? { documentId: input.documentId as string | null }
            : {}),
          // Reset verification if certificate or academic details changed
          verificationStatus: 'PENDING',
          verifiedBy: null,
          verifiedAt: null,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'EMPLOYEE_QUALIFICATION_UPDATED',
          entityType: 'EmployeeQualification',
          entityId: qualificationId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { employeeProfileId: employeeId, updatedFields: Object.keys(input) },
        },
        tx,
      );
      return updated;
    });
  }

  public async deleteQualification(
    auth: AdminAuthorizationContext,
    employeeId: string,
    qualificationId: string,
    mode: 'HR' | 'SELF',
    meta: RequestAuditMeta,
  ) {
    if (mode === 'SELF') {
      const own = await hrmsAccessService.requireOwnEmployeeProfile(auth);
      if (own.id !== employeeId) throw ApiError.forbidden('Forbidden', 'FORBIDDEN');
    } else {
      await hrmsAccessService.assertEmployeeHrmsScope(
        auth,
        employeeId,
        'HR_EMPLOYEE_PROFILE',
        'WRITE',
        { requireAllBranches: true },
      );
    }

    await prisma.$transaction(async (tx) => {
      const existing = await tx.employeeQualification.findFirst({
        where: {
          id: qualificationId,
          employeeProfileId: employeeId,
          organizationId: auth.organizationId,
          deletedAt: null,
        },
      });
      if (!existing) throw ApiError.notFound('Qualification not found', 'QUALIFICATION_NOT_FOUND');

      await tx.employeeQualification.update({
        where: { id: qualificationId },
        data: { deletedAt: new Date() },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'EMPLOYEE_QUALIFICATION_DELETED',
          entityType: 'EmployeeQualification',
          entityId: qualificationId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { employeeProfileId: employeeId },
        },
        tx,
      );
    });
  }

  // ============================================================================
  // Previous Work Experience
  // ============================================================================

  public async listWorkExperiences(
    auth: AdminAuthorizationContext,
    employeeId: string,
    mode: 'HR' | 'SELF',
  ) {
    if (mode === 'SELF') {
      const own = await hrmsAccessService.requireOwnEmployeeProfile(auth);
      if (own.id !== employeeId) throw ApiError.forbidden('Forbidden', 'FORBIDDEN');
    } else {
      await hrmsAccessService.assertEmployeeHrmsScope(auth, employeeId, 'HR_EMPLOYEE_PROFILE', 'READ');
    }

    const items = await prisma.employeeWorkExperience.findMany({
      where: { organizationId: auth.organizationId, employeeProfileId: employeeId, deletedAt: null },
      orderBy: [{ joiningDate: 'desc' }],
    });

    return {
      summary: calculateNonOverlappingExperience(items),
      workExperiences: items.map((w) => ({
        ...w,
        joiningDate: formatDateOnly(w.joiningDate),
        relievingDate: w.relievingDate ? formatDateOnly(w.relievingDate) : null,
      })),
    };
  }

  public async createWorkExperience(
    auth: AdminAuthorizationContext,
    employeeId: string,
    input: {
      companyName: string;
      designation: string;
      department?: string | null;
      joiningDate: string;
      relievingDate?: string | null;
      isCurrentEmployment: boolean;
      workLocation?: string | null;
      reasonForLeaving?: string | null;
      description?: string | null;
      experienceDocumentId?: string | null;
      relievingDocumentId?: string | null;
    },
    mode: 'HR' | 'SELF',
    meta: RequestAuditMeta,
  ) {
    if (mode === 'SELF') {
      const own = await hrmsAccessService.requireOwnEmployeeProfile(auth);
      if (own.id !== employeeId) throw ApiError.forbidden('Forbidden', 'FORBIDDEN');
    } else {
      await hrmsAccessService.assertEmployeeHrmsScope(
        auth,
        employeeId,
        'HR_EMPLOYEE_PROFILE',
        'WRITE',
        { requireAllBranches: true },
      );
    }

    return prisma.$transaction(async (tx) => {
      await this.assertValidDocumentRef(
        tx,
        auth.organizationId,
        employeeId,
        input.experienceDocumentId,
        'experienceDocumentId',
      );
      await this.assertValidDocumentRef(
        tx,
        auth.organizationId,
        employeeId,
        input.relievingDocumentId,
        'relievingDocumentId',
      );

      const created = await tx.employeeWorkExperience.create({
        data: {
          organizationId: auth.organizationId,
          employeeProfileId: employeeId,
          companyName: input.companyName,
          designation: input.designation,
          department: input.department ?? null,
          joiningDate: parseIsoDateOnly(input.joiningDate),
          relievingDate: input.relievingDate ? parseIsoDateOnly(input.relievingDate) : null,
          isCurrentEmployment: input.isCurrentEmployment,
          workLocation: input.workLocation ?? null,
          reasonForLeaving: input.reasonForLeaving ?? null,
          description: input.description ?? null,
          experienceDocumentId: input.experienceDocumentId ?? null,
          relievingDocumentId: input.relievingDocumentId ?? null,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'EMPLOYEE_WORK_EXPERIENCE_CREATED',
          entityType: 'EmployeeWorkExperience',
          entityId: created.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { employeeProfileId: employeeId, companyName: created.companyName },
        },
        tx,
      );

      return {
        ...created,
        joiningDate: formatDateOnly(created.joiningDate),
        relievingDate: created.relievingDate ? formatDateOnly(created.relievingDate) : null,
      };
    });
  }

  public async updateWorkExperience(
    auth: AdminAuthorizationContext,
    employeeId: string,
    expId: string,
    input: Record<string, unknown>,
    mode: 'HR' | 'SELF',
    meta: RequestAuditMeta,
  ) {
    if (mode === 'SELF') {
      const own = await hrmsAccessService.requireOwnEmployeeProfile(auth);
      if (own.id !== employeeId) throw ApiError.forbidden('Forbidden', 'FORBIDDEN');
    } else {
      await hrmsAccessService.assertEmployeeHrmsScope(
        auth,
        employeeId,
        'HR_EMPLOYEE_PROFILE',
        'WRITE',
        { requireAllBranches: true },
      );
    }

    return prisma.$transaction(async (tx) => {
      const existing = await tx.employeeWorkExperience.findFirst({
        where: {
          id: expId,
          employeeProfileId: employeeId,
          organizationId: auth.organizationId,
          deletedAt: null,
        },
      });
      if (!existing) throw ApiError.notFound('Work experience not found', 'WORK_EXPERIENCE_NOT_FOUND');

      const nextJoiningIso = input.joiningDate
        ? (input.joiningDate as string)
        : formatDateOnly(existing.joiningDate);
      const nextRelievingIso =
        input.relievingDate !== undefined
          ? (input.relievingDate as string | null)
          : existing.relievingDate
            ? formatDateOnly(existing.relievingDate)
            : null;
      const nextCurrent =
        input.isCurrentEmployment !== undefined
          ? (input.isCurrentEmployment as boolean)
          : existing.isCurrentEmployment;

      if (nextRelievingIso && nextRelievingIso < nextJoiningIso) {
        throw ApiError.validation([
          { field: 'relievingDate', message: 'relievingDate must be on or after joiningDate' },
        ]);
      }
      if (nextCurrent && nextRelievingIso) {
        throw ApiError.validation([
          { field: 'relievingDate', message: 'Current employment cannot have a relievingDate' },
        ]);
      }

      if (input.experienceDocumentId !== undefined) {
        await this.assertValidDocumentRef(
          tx,
          auth.organizationId,
          employeeId,
          input.experienceDocumentId as string | null,
          'experienceDocumentId',
        );
      }
      if (input.relievingDocumentId !== undefined) {
        await this.assertValidDocumentRef(
          tx,
          auth.organizationId,
          employeeId,
          input.relievingDocumentId as string | null,
          'relievingDocumentId',
        );
      }

      const updated = await tx.employeeWorkExperience.update({
        where: { id: expId },
        data: {
          ...(input.companyName !== undefined ? { companyName: input.companyName as string } : {}),
          ...(input.designation !== undefined ? { designation: input.designation as string } : {}),
          ...(input.department !== undefined ? { department: input.department as string | null } : {}),
          joiningDate: parseIsoDateOnly(nextJoiningIso),
          relievingDate: nextRelievingIso ? parseIsoDateOnly(nextRelievingIso) : null,
          isCurrentEmployment: nextCurrent,
          ...(input.workLocation !== undefined
            ? { workLocation: input.workLocation as string | null }
            : {}),
          ...(input.reasonForLeaving !== undefined
            ? { reasonForLeaving: input.reasonForLeaving as string | null }
            : {}),
          ...(input.description !== undefined
            ? { description: input.description as string | null }
            : {}),
          ...(input.experienceDocumentId !== undefined
            ? { experienceDocumentId: input.experienceDocumentId as string | null }
            : {}),
          ...(input.relievingDocumentId !== undefined
            ? { relievingDocumentId: input.relievingDocumentId as string | null }
            : {}),
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'EMPLOYEE_WORK_EXPERIENCE_UPDATED',
          entityType: 'EmployeeWorkExperience',
          entityId: expId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { employeeProfileId: employeeId },
        },
        tx,
      );

      return {
        ...updated,
        joiningDate: formatDateOnly(updated.joiningDate),
        relievingDate: updated.relievingDate ? formatDateOnly(updated.relievingDate) : null,
      };
    });
  }

  public async deleteWorkExperience(
    auth: AdminAuthorizationContext,
    employeeId: string,
    expId: string,
    mode: 'HR' | 'SELF',
    meta: RequestAuditMeta,
  ) {
    if (mode === 'SELF') {
      const own = await hrmsAccessService.requireOwnEmployeeProfile(auth);
      if (own.id !== employeeId) throw ApiError.forbidden('Forbidden', 'FORBIDDEN');
    } else {
      await hrmsAccessService.assertEmployeeHrmsScope(
        auth,
        employeeId,
        'HR_EMPLOYEE_PROFILE',
        'WRITE',
        { requireAllBranches: true },
      );
    }

    await prisma.$transaction(async (tx) => {
      const existing = await tx.employeeWorkExperience.findFirst({
        where: {
          id: expId,
          employeeProfileId: employeeId,
          organizationId: auth.organizationId,
          deletedAt: null,
        },
      });
      if (!existing) throw ApiError.notFound('Work experience not found', 'WORK_EXPERIENCE_NOT_FOUND');

      await tx.employeeWorkExperience.update({
        where: { id: expId },
        data: { deletedAt: new Date() },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'EMPLOYEE_WORK_EXPERIENCE_DELETED',
          entityType: 'EmployeeWorkExperience',
          entityId: expId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { employeeProfileId: employeeId },
        },
        tx,
      );
    });
  }

  // ============================================================================
  // Healthcare Professional Registrations (module-agnostic)
  // ============================================================================

  public async listProfessionalRegistrations(
    auth: AdminAuthorizationContext,
    employeeId: string,
    mode: 'HR' | 'SELF',
  ) {
    if (mode === 'SELF') {
      const own = await hrmsAccessService.requireOwnEmployeeProfile(auth);
      if (own.id !== employeeId) throw ApiError.forbidden('Forbidden', 'FORBIDDEN');
    } else {
      await hrmsAccessService.assertEmployeeHrmsScope(auth, employeeId, 'HR_EMPLOYEE_PROFILE', 'READ');
    }

    const items = await prisma.employeeProfessionalRegistration.findMany({
      where: { organizationId: auth.organizationId, employeeProfileId: employeeId, deletedAt: null },
      orderBy: [{ issueDate: 'desc' }],
    });
    const todayIso = getTodayIsoDateUtc();
    return {
      professionalRegistrations: items.map((r) => ({
        ...r,
        issueDate: formatDateOnly(r.issueDate),
        ...deriveExpiryMeta(r.expiryDate, todayIso),
        verifiedAt: r.verifiedAt?.toISOString() ?? null,
      })),
    };
  }

  public async createProfessionalRegistration(
    auth: AdminAuthorizationContext,
    employeeId: string,
    input: {
      registrationType: string;
      registrationNumber: string;
      issuingAuthority: string;
      registrationCouncil?: string | null;
      specialization?: string | null;
      issueDate: string;
      expiryDate?: string | null;
      documentId?: string | null;
      previousRegistrationId?: string | null;
    },
    mode: 'HR' | 'SELF',
    meta: RequestAuditMeta,
  ) {
    if (mode === 'SELF') {
      const own = await hrmsAccessService.requireOwnEmployeeProfile(auth);
      if (own.id !== employeeId) throw ApiError.forbidden('Forbidden', 'FORBIDDEN');
    } else {
      await hrmsAccessService.assertEmployeeHrmsScope(
        auth,
        employeeId,
        'HR_EMPLOYEE_PROFILE',
        'WRITE',
        { requireAllBranches: true },
      );
    }

    return prisma.$transaction(async (tx) => {
      await this.assertValidDocumentRef(
        tx,
        auth.organizationId,
        employeeId,
        input.documentId,
        'documentId',
      );
      if (input.previousRegistrationId) {
        const prev = await tx.employeeProfessionalRegistration.findFirst({
          where: {
            id: input.previousRegistrationId,
            employeeProfileId: employeeId,
            organizationId: auth.organizationId,
          },
          select: { id: true },
        });
        if (!prev) {
          throw ApiError.validation([
            {
              field: 'previousRegistrationId',
              message: 'Previous registration record not found for employee',
            },
          ]);
        }
      }

      const created = await tx.employeeProfessionalRegistration.create({
        data: {
          organizationId: auth.organizationId,
          employeeProfileId: employeeId,
          registrationType: input.registrationType,
          registrationNumber: input.registrationNumber,
          issuingAuthority: input.issuingAuthority,
          registrationCouncil: input.registrationCouncil ?? null,
          specialization: input.specialization ?? null,
          issueDate: parseIsoDateOnly(input.issueDate),
          expiryDate: input.expiryDate ? parseIsoDateOnly(input.expiryDate) : null,
          documentId: input.documentId ?? null,
          previousRegistrationId: input.previousRegistrationId ?? null,
          verificationStatus: 'PENDING',
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'EMPLOYEE_PROFESSIONAL_REG_CREATED',
          entityType: 'EmployeeProfessionalRegistration',
          entityId: created.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            employeeProfileId: employeeId,
            registrationType: created.registrationType,
            isRenewal: Boolean(created.previousRegistrationId),
          },
        },
        tx,
      );

      return {
        ...created,
        issueDate: formatDateOnly(created.issueDate),
        ...deriveExpiryMeta(created.expiryDate),
        verifiedAt: null,
      };
    });
  }

  public async updateProfessionalRegistration(
    auth: AdminAuthorizationContext,
    employeeId: string,
    regId: string,
    input: Record<string, unknown>,
    mode: 'HR' | 'SELF',
    meta: RequestAuditMeta,
  ) {
    if (mode === 'SELF') {
      const own = await hrmsAccessService.requireOwnEmployeeProfile(auth);
      if (own.id !== employeeId) throw ApiError.forbidden('Forbidden', 'FORBIDDEN');
    } else {
      await hrmsAccessService.assertEmployeeHrmsScope(
        auth,
        employeeId,
        'HR_EMPLOYEE_PROFILE',
        'WRITE',
        { requireAllBranches: true },
      );
    }

    return prisma.$transaction(async (tx) => {
      const existing = await tx.employeeProfessionalRegistration.findFirst({
        where: {
          id: regId,
          employeeProfileId: employeeId,
          organizationId: auth.organizationId,
          deletedAt: null,
        },
      });
      if (!existing) {
        throw ApiError.notFound(
          'Professional registration not found',
          'PROFESSIONAL_REGISTRATION_NOT_FOUND',
        );
      }

      const nextIssueIso = input.issueDate
        ? (input.issueDate as string)
        : formatDateOnly(existing.issueDate);
      const nextExpiryIso =
        input.expiryDate !== undefined
          ? (input.expiryDate as string | null)
          : existing.expiryDate
            ? formatDateOnly(existing.expiryDate)
            : null;
      if (nextExpiryIso && nextExpiryIso < nextIssueIso) {
        throw ApiError.validation([
          { field: 'expiryDate', message: 'expiryDate must be on or after issueDate' },
        ]);
      }

      if (input.documentId !== undefined) {
        await this.assertValidDocumentRef(
          tx,
          auth.organizationId,
          employeeId,
          input.documentId as string | null,
          'documentId',
        );
      }

      const updated = await tx.employeeProfessionalRegistration.update({
        where: { id: regId },
        data: {
          ...(input.registrationType !== undefined
            ? { registrationType: input.registrationType as string }
            : {}),
          ...(input.registrationNumber !== undefined
            ? { registrationNumber: input.registrationNumber as string }
            : {}),
          ...(input.issuingAuthority !== undefined
            ? { issuingAuthority: input.issuingAuthority as string }
            : {}),
          ...(input.registrationCouncil !== undefined
            ? { registrationCouncil: input.registrationCouncil as string | null }
            : {}),
          ...(input.specialization !== undefined
            ? { specialization: input.specialization as string | null }
            : {}),
          issueDate: parseIsoDateOnly(nextIssueIso),
          expiryDate: nextExpiryIso ? parseIsoDateOnly(nextExpiryIso) : null,
          ...(input.documentId !== undefined
            ? { documentId: input.documentId as string | null }
            : {}),
          // Always reset internal HR review verification upon edits
          verificationStatus: 'PENDING',
          verifiedBy: null,
          verifiedAt: null,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'EMPLOYEE_PROFESSIONAL_REG_UPDATED',
          entityType: 'EmployeeProfessionalRegistration',
          entityId: regId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { employeeProfileId: employeeId },
        },
        tx,
      );

      return {
        ...updated,
        issueDate: formatDateOnly(updated.issueDate),
        ...deriveExpiryMeta(updated.expiryDate),
        verifiedAt: null,
      };
    });
  }

  public async verifyProfessionalRegistration(
    auth: AdminAuthorizationContext,
    employeeId: string,
    regId: string,
    status: 'VERIFIED' | 'REJECTED',
    meta: RequestAuditMeta,
  ) {
    await hrmsAccessService.assertEmployeeHrmsScope(
      auth,
      employeeId,
      'HR_DOCUMENT_VERIFICATION',
      'WRITE',
    );

    const emp = await prisma.employeeProfile.findUnique({
      where: { id: employeeId },
      select: { userId: true },
    });
    if (emp && emp.userId === auth.userId) {
      throw ApiError.forbidden(
        'Employees cannot verify or reject their own professional registration',
        'SELF_APPROVAL_FORBIDDEN',
      );
    }

    return prisma.$transaction(async (tx) => {
      const existing = await tx.employeeProfessionalRegistration.findFirst({
        where: {
          id: regId,
          employeeProfileId: employeeId,
          organizationId: auth.organizationId,
          deletedAt: null,
        },
      });
      if (!existing) {
        throw ApiError.notFound(
          'Professional registration not found',
          'PROFESSIONAL_REGISTRATION_NOT_FOUND',
        );
      }

      const updated = await tx.employeeProfessionalRegistration.update({
        where: { id: regId },
        data: {
          verificationStatus: status,
          verifiedBy: auth.userId,
          verifiedAt: new Date(),
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'EMPLOYEE_PROFESSIONAL_REG_VERIFIED',
          entityType: 'EmployeeProfessionalRegistration',
          entityId: regId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            employeeProfileId: employeeId,
            verificationStatus: status,
            reviewType: 'INTERNAL_HR_DOCUMENT_REVIEW',
          },
        },
        tx,
      );

      return {
        ...updated,
        issueDate: formatDateOnly(updated.issueDate),
        ...deriveExpiryMeta(updated.expiryDate),
        verifiedAt: updated.verifiedAt?.toISOString() ?? null,
      };
    });
  }

  public async deleteProfessionalRegistration(
    auth: AdminAuthorizationContext,
    employeeId: string,
    regId: string,
    mode: 'HR' | 'SELF',
    meta: RequestAuditMeta,
  ) {
    if (mode === 'SELF') {
      const own = await hrmsAccessService.requireOwnEmployeeProfile(auth);
      if (own.id !== employeeId) throw ApiError.forbidden('Forbidden', 'FORBIDDEN');
    } else {
      await hrmsAccessService.assertEmployeeHrmsScope(
        auth,
        employeeId,
        'HR_EMPLOYEE_PROFILE',
        'WRITE',
        { requireAllBranches: true },
      );
    }

    await prisma.$transaction(async (tx) => {
      const existing = await tx.employeeProfessionalRegistration.findFirst({
        where: {
          id: regId,
          employeeProfileId: employeeId,
          organizationId: auth.organizationId,
          deletedAt: null,
        },
      });
      if (!existing) {
        throw ApiError.notFound(
          'Professional registration not found',
          'PROFESSIONAL_REGISTRATION_NOT_FOUND',
        );
      }

      await tx.employeeProfessionalRegistration.update({
        where: { id: regId },
        data: { deletedAt: new Date() },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'EMPLOYEE_PROFESSIONAL_REG_DELETED',
          entityType: 'EmployeeProfessionalRegistration',
          entityId: regId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { employeeProfileId: employeeId },
        },
        tx,
      );
    });
  }
}

export const employeeProfileService = new EmployeeProfileService();
