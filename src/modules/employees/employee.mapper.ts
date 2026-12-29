import type {
  AdminInvitation,
  Branch,
  EmailDeliveryStatus,
  EmployeeIdentityDocument,
  EmployeeModuleAssignment,
  EmployeeProfile,
  ErpModule,
  User,
} from '@prisma/client';
import { env } from '../../config/env.js';
import { maskAadhaarLastFour } from '../../utils/aadhaar.js';
import type {
  EmployeeAssignmentDto,
  EmployeeCreateResponseDto,
  EmployeeDetailDto,
  EmployeeDirectoryItemDto,
  EmployeeOnboardingStatus,
  ViewerRole,
} from './employee.types.js';

export type EmployeeAssignmentWithRelations = EmployeeModuleAssignment & {
  branch: Pick<Branch, 'id' | 'branchCode' | 'branchName' | 'isActive' | 'deletedAt'>;
  module: Pick<ErpModule, 'id' | 'moduleName'>;
};

export type EmployeeFullRecord = EmployeeProfile & {
  user: Pick<
    User,
    'id' | 'fullName' | 'email' | 'mobile' | 'isActive' | 'mustChangePassword' | 'createdAt' | 'updatedAt'
  > & {
    adminInvitations: AdminInvitation[];
  };
  identityDocuments: EmployeeIdentityDocument[];
  assignments: EmployeeAssignmentWithRelations[];
};

function formatDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function getEmployeePhotoUrl(employeeId: string): string {
  return `${env.API_PREFIX}/employees/${employeeId}/photo`;
}

export function getEmployeeDocumentUrl(employeeId: string, documentId: string): string {
  return `${env.API_PREFIX}/employees/${employeeId}/documents/${documentId}`;
}

export function deriveEmployeeOnboardingStatus(
  onboardingCompletedAt: Date | null,
  mustChangePassword: boolean,
): EmployeeOnboardingStatus {
  return onboardingCompletedAt !== null && !mustChangePassword ? 'COMPLETED' : 'PENDING';
}

export function toEmployeeAssignmentDto(
  assignment: EmployeeAssignmentWithRelations,
): EmployeeAssignmentDto {
  return {
    id: assignment.id,
    branchId: assignment.branchId,
    branchName: assignment.branch.branchName,
    branchCode: assignment.branch.branchCode,
    moduleId: assignment.moduleId,
    moduleName: assignment.module.moduleName,
    assignmentRole: assignment.assignmentRole,
    canRead: assignment.canRead,
    canWrite: assignment.canWrite,
  };
}

/**
 * Filter assignments to those strictly inside the viewer's visible scopes.
 * null means full organization visibility (Super Admin or self).
 */
export function filterVisibleAssignments(
  assignments: EmployeeAssignmentWithRelations[],
  visibleScopes: Array<{ branchId: string; moduleId: string }> | null,
): EmployeeAssignmentDto[] {
  const active = assignments.filter(
    (a) => a.revokedAt === null && a.branch.isActive && a.branch.deletedAt === null,
  );
  if (visibleScopes === null) {
    return active.map(toEmployeeAssignmentDto);
  }
  const allowedKeys = new Set(visibleScopes.map((s) => `${s.branchId}:${s.moduleId}`));
  return active
    .filter((a) => allowedKeys.has(`${a.branchId}:${a.moduleId}`))
    .map(toEmployeeAssignmentDto);
}

export function toEmployeeDirectoryItemDto(
  record: EmployeeFullRecord,
  visibleScopes: Array<{ branchId: string; moduleId: string }> | null,
): EmployeeDirectoryItemDto {
  return {
    id: record.id,
    employeeCode: record.employeeCode,
    fullName: record.user.fullName,
    designation: record.designation,
    profilePhotoUrl: getEmployeePhotoUrl(record.id),
    isActive: record.user.isActive,
    assignments: filterVisibleAssignments(record.assignments, visibleScopes),
  };
}

export function toEmployeeDetailDto(
  record: EmployeeFullRecord,
  viewerRole: ViewerRole,
  visibleScopes: Array<{ branchId: string; moduleId: string }> | null,
): EmployeeDetailDto {
  const base: EmployeeDetailDto = {
    id: record.id,
    employeeCode: record.employeeCode,
    fullName: record.user.fullName,
    designation: record.designation,
    profilePhotoUrl: getEmployeePhotoUrl(record.id),
    isActive: record.user.isActive,
    assignments: filterVisibleAssignments(record.assignments, visibleScopes),
  };

  // Module HEAD sees limited directory information only (never confidential personal/identity info)
  if (viewerRole === 'HEAD') {
    return base;
  }

  const latestInvitation = record.user.adminInvitations[0];
  const emailDeliveryStatus: EmailDeliveryStatus = latestInvitation?.emailDeliveryStatus ?? 'PENDING';

  // Admin sees operational contact & employment details within scope, NEVER Aadhaar or identity docs
  if (viewerRole === 'ADMIN') {
    return {
      ...base,
      email: record.user.email,
      mobile: record.user.mobile ?? '',
      gender: record.gender,
      joiningDate: formatDateOnly(record.joiningDate),
      employmentType: record.employmentType,
      reportingManagerId: record.reportingManagerId,
      onboardingStatus: deriveEmployeeOnboardingStatus(
        record.onboardingCompletedAt,
        record.user.mustChangePassword,
      ),
      emailDeliveryStatus,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }

  // SELF sees own complete profile + masked Aadhaar (no internal raw document keys)
  if (viewerRole === 'SELF') {
    return {
      ...base,
      email: record.user.email,
      mobile: record.user.mobile ?? '',
      gender: record.gender,
      dateOfBirth: formatDateOnly(record.dateOfBirth),
      address: record.address,
      secondaryMobile: record.secondaryMobile,
      emergencyContactName: record.emergencyContactName,
      emergencyContactMobile: record.emergencyContactMobile,
      bloodGroup: record.bloodGroup,
      joiningDate: formatDateOnly(record.joiningDate),
      employmentType: record.employmentType,
      reportingManagerId: record.reportingManagerId,
      aadhaarNumber: maskAadhaarLastFour(record.aadhaarLastFour),
      onboardingStatus: deriveEmployeeOnboardingStatus(
        record.onboardingCompletedAt,
        record.user.mustChangePassword,
      ),
      onboardingCompletedAt: record.onboardingCompletedAt?.toISOString() ?? null,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }

  // SUPER_ADMIN sees complete profile including masked Aadhaar & authorized document endpoints
  return {
    ...base,
    userId: record.userId,
    email: record.user.email,
    mobile: record.user.mobile ?? '',
    gender: record.gender,
    dateOfBirth: formatDateOnly(record.dateOfBirth),
    address: record.address,
    secondaryMobile: record.secondaryMobile,
    emergencyContactName: record.emergencyContactName,
    emergencyContactMobile: record.emergencyContactMobile,
    bloodGroup: record.bloodGroup,
    joiningDate: formatDateOnly(record.joiningDate),
    employmentType: record.employmentType,
    reportingManagerId: record.reportingManagerId,
    aadhaarNumber: maskAadhaarLastFour(record.aadhaarLastFour),
    documents: record.identityDocuments
      .filter((d) => d.deletedAt === null)
      .map((d) => ({
        id: d.id,
        mimeType: d.mimeType,
        fileSize: d.fileSize,
        downloadUrl: getEmployeeDocumentUrl(record.id, d.id),
        createdAt: d.createdAt.toISOString(),
      })),
    mustChangePassword: record.user.mustChangePassword,
    onboardingStatus: deriveEmployeeOnboardingStatus(
      record.onboardingCompletedAt,
      record.user.mustChangePassword,
    ),
    onboardingCompletedAt: record.onboardingCompletedAt?.toISOString() ?? null,
    emailDeliveryStatus,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export function toEmployeeCreateResponseDto(
  record: EmployeeFullRecord,
  emailDeliveryStatus: EmailDeliveryStatus,
): EmployeeCreateResponseDto {
  return {
    id: record.id,
    employeeCode: record.employeeCode,
    fullName: record.user.fullName,
    email: record.user.email,
    mobile: record.user.mobile ?? '',
    gender: record.gender,
    designation: record.designation,
    joiningDate: formatDateOnly(record.joiningDate),
    isActive: record.user.isActive,
    mustChangePassword: record.user.mustChangePassword,
    onboardingStatus: deriveEmployeeOnboardingStatus(
      record.onboardingCompletedAt,
      record.user.mustChangePassword,
    ),
    emailDeliveryStatus,
    profilePhotoUrl: getEmployeePhotoUrl(record.id),
    aadhaarNumber: maskAadhaarLastFour(record.aadhaarLastFour),
    assignments: filterVisibleAssignments(record.assignments, null),
    createdAt: record.createdAt.toISOString(),
  };
}
