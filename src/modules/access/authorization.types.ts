export type AccountType = 'SUPER_ADMIN' | 'ADMIN' | 'EMPLOYEE' | 'USER';

export type ModuleAccessAction = 'read' | 'write';

export interface AccessibleModulePermissionDto {
  moduleId: string;
  moduleName: string;
  canRead: boolean;
  canWrite: boolean;
  assignmentRole?: 'HEAD' | 'EMPLOYEE';
  source: 'SUPER_ADMIN' | 'ADMIN_PERMISSION' | 'EMPLOYEE_ASSIGNMENT';
}

export interface AccessibleBranchDto {
  branchId: string;
  branchCode: string;
  branchName: string;
  modules: AccessibleModulePermissionDto[];
}

export interface EffectiveAccessDto {
  userId: string;
  organizationId: string;
  accountType: AccountType;
  isSuperAdmin: boolean;
  onboardingCompleted: boolean;
  accessibleBranches: AccessibleBranchDto[];
  employeeAssignments?: Array<{
    assignmentId: string;
    branchId: string;
    branchCode: string;
    branchName: string;
    moduleId: string;
    moduleName: string;
    assignmentRole: 'HEAD' | 'EMPLOYEE';
    canRead: boolean;
    canWrite: boolean;
  }>;
}

export type EmployeeAccessScope = 'view' | 'manage_assignments' | 'update_profile' | 'view_documents';

export interface ModuleScopeResolver {
  getBranchId: (req: { params: Record<string, string | undefined>; body?: unknown; query?: unknown }) => string | undefined;
  getModuleId: (req: { params: Record<string, string | undefined>; body?: unknown; query?: unknown }) => string | undefined;
}
