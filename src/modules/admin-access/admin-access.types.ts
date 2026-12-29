export interface AdminAccessModuleInput {
  moduleId: string;
  canRead: boolean;
  canWrite: boolean;
}

export interface AdminAccessBranchInput {
  branchId: string;
  modules: AdminAccessModuleInput[];
}

export interface ReplaceAdminAccessInput {
  expectedVersion?: number;
  branches: AdminAccessBranchInput[];
}

export interface AdminModulePermissionDto {
  id: string;
  moduleId: string;
  moduleName: string;
  canRead: boolean;
  canWrite: boolean;
  assignedBy: string;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminBranchAccessDto {
  assignmentId: string;
  branchId: string;
  branchCode: string;
  branchName: string;
  isActive: boolean;
  isDeleted: boolean;
  assignedBy: string;
  assignedAt: string;
  updatedAt: string;
  modules: AdminModulePermissionDto[];
}

export interface AdminAccessResponseDto {
  admin: {
    id: string;
    userId: string;
    adminCode: string;
    fullName: string;
    email: string;
    isActive: boolean;
  };
  accessVersion: number;
  branches: AdminBranchAccessDto[];
}
