import type { HrmsCapability } from '@prisma/client';

export type HrmsAction = 'READ' | 'WRITE';

export type HrmsCallerRole =
  | 'SUPER_ADMIN'
  | 'ADMIN'
  | 'HR_HEAD'
  | 'HR_EXECUTIVE'
  | 'EMPLOYEE'
  | 'USER';

export interface HrmsConfigurationDto {
  id: string;
  organizationId: string;
  erpModuleId: string;
  erpModuleName: string;
  configuredBy: string;
  configuredAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface HrmsCapabilityPermissionDto {
  capability: HrmsCapability;
  canRead: boolean;
  canWrite: boolean;
  source: 'SUPER_ADMIN' | 'ADMIN_INHERITED' | 'EXPLICIT_GRANT' | 'EXPLICIT_DENY' | 'DEFAULT_DENY';
}

export interface HrmsBranchAccessDto {
  branchId: string;
  branchCode: string;
  branchName: string;
  parentSource: 'SUPER_ADMIN' | 'ADMIN_MODULE' | 'EMPLOYEE_HEAD' | 'EMPLOYEE_MODULE';
  parentCanRead: boolean;
  parentCanWrite: boolean;
  capabilities: HrmsCapabilityPermissionDto[];
}

export interface EffectiveHrmsAccessDto {
  configured: boolean;
  status: 'CONFIGURED' | 'HRMS_NOT_CONFIGURED';
  erpModuleId: string | null;
  erpModuleName: string | null;
  userId: string;
  organizationId: string;
  role: HrmsCallerRole;
  isSuperAdmin: boolean;
  branches: HrmsBranchAccessDto[];
}

export interface UserHrmsAccessBranchInput {
  branchId: string;
  permissions: Array<{
    capability: HrmsCapability;
    canRead: boolean;
    canWrite: boolean;
    isExplicitDeny?: boolean;
  }>;
}

export interface ReplaceUserHrmsAccessInput {
  branches: UserHrmsAccessBranchInput[];
}

export interface UserHrmsAccessDetailDto {
  user: {
    id: string;
    fullName: string;
    email: string;
    isActive: boolean;
    isSuperAdmin: boolean;
    accountType: 'ADMIN' | 'EMPLOYEE' | 'USER';
  };
  hrmsModuleId: string;
  hrmsModuleName: string;
  note: string;
  branches: Array<{
    branchId: string;
    branchCode: string;
    branchName: string;
    parentAccess: {
      source: 'ADMIN_MODULE' | 'EMPLOYEE_HEAD' | 'EMPLOYEE_MODULE' | 'NONE';
      canRead: boolean;
      canWrite: boolean;
    };
    explicitOverrides: Array<{
      id: string;
      capability: HrmsCapability;
      canRead: boolean;
      canWrite: boolean;
      isExplicitDeny: boolean;
      grantedBy: string;
      updatedBy: string | null;
      updatedAt: string;
    }>;
    effectiveCapabilities: HrmsCapabilityPermissionDto[];
  }>;
}

export interface HrEmployeeDirectoryQuery {
  page: number;
  limit: number;
  search?: string;
  branchId?: string;
  departmentId?: string;
  designationId?: string;
  moduleId?: string;
  employmentStatus: 'all' | 'active' | 'inactive';
  unassigned: boolean;
  awaitingDepartmentAssignment: boolean;
  sortBy: 'createdAt' | 'updatedAt' | 'fullName' | 'employeeCode' | 'joiningDate' | 'isActive';
  sortOrder: 'asc' | 'desc';
}

export interface HrEmployeeDirectoryItemDto {
  id: string;
  employeeCode: string;
  fullName: string;
  email: string;
  mobile: string | null;
  legacyDesignation: string;
  joiningDate: string;
  employmentType: string | null;
  isActive: boolean;
  moduleAssignments: Array<{
    id: string;
    branchId: string;
    branchCode: string;
    branchName: string;
    moduleId: string;
    moduleName: string;
    assignmentRole: 'HEAD' | 'EMPLOYEE';
  }>;
  departmentAssignments: Array<{
    id: string;
    branchId: string;
    branchCode: string;
    branchName: string;
    departmentId: string;
    departmentCode: string;
    departmentName: string;
    designationId: string;
    designationCode: string;
    designationName: string;
    isPrimary: boolean;
    effectiveFrom: string;
    effectiveTo: string | null;
  }>;
}

export interface HrEmployeeDirectoryResponseDto {
  employees: HrEmployeeDirectoryItemDto[];
  pagination: {
    page: number;
    limit: number;
    totalRecords: number;
    totalPages: number;
  };
}
