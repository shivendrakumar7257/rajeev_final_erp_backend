import type {
  EmailDeliveryStatus,
  EmployeeAssignmentRole,
  EmploymentType,
  Gender,
} from '@prisma/client';

export type EmployeeOnboardingStatus = 'PENDING' | 'COMPLETED';

export type EmployeeSortField =
  | 'createdAt'
  | 'updatedAt'
  | 'fullName'
  | 'employeeCode'
  | 'joiningDate'
  | 'isActive';

export type EmployeeSortOrder = 'asc' | 'desc';

export type ViewerRole = 'SUPER_ADMIN' | 'ADMIN' | 'HEAD' | 'SELF';

export interface EmployeeAssignmentInput {
  branchId: string;
  moduleId: string;
  assignmentRole: EmployeeAssignmentRole;
  canRead: boolean;
  canWrite: boolean;
}

export interface EmployeeDepartmentAssignmentCreateInput {
  branchId: string;
  departmentId: string;
  designationId: string;
  isPrimary?: boolean;
  effectiveFrom?: string;
  effectiveTo?: string | null;
}

export interface CreateEmployeeInput {
  fullName: string;
  email: string;
  mobile: string;
  gender: Gender;
  dateOfBirth: string; // YYYY-MM-DD
  aadhaarNumber: string; // Validated 12-digit string kept transiently in memory only
  address: string;
  designation: string;
  joiningDate: string; // YYYY-MM-DD
  assignments: EmployeeAssignmentInput[];
  departmentAssignments?: EmployeeDepartmentAssignmentCreateInput[];
  secondaryMobile?: string;
  emergencyContactName?: string;
  emergencyContactMobile?: string;
  bloodGroup?: string;
  employmentType?: EmploymentType;
  reportingManagerId?: string;
}

export interface UpdateEmployeeInput {
  fullName?: string;
  gender?: Gender;
  dateOfBirth?: string;
  address?: string;
  designation?: string;
  joiningDate?: string;
  secondaryMobile?: string | null;
  emergencyContactName?: string | null;
  emergencyContactMobile?: string | null;
  bloodGroup?: string | null;
  employmentType?: EmploymentType | null;
  reportingManagerId?: string | null;
}

export interface UpdateEmployeeAssignmentInput {
  assignmentRole?: EmployeeAssignmentRole;
  canRead?: boolean;
  canWrite?: boolean;
}

export interface EmployeeListQuery {
  page: number;
  limit: number;
  search?: string;
  branchId?: string;
  moduleId?: string;
  assignmentRole?: EmployeeAssignmentRole;
  status: 'all' | 'active' | 'inactive';
  onboardingStatus: 'all' | EmployeeOnboardingStatus;
  sortBy: EmployeeSortField;
  sortOrder: EmployeeSortOrder;
}

export interface EmployeeAssignmentDto {
  id: string;
  branchId: string;
  branchName: string;
  branchCode: string;
  moduleId: string;
  moduleName: string;
  assignmentRole: EmployeeAssignmentRole;
  canRead: boolean;
  canWrite: boolean;
}

export interface EmployeeDirectoryItemDto {
  id: string;
  employeeCode: string;
  fullName: string;
  designation: string;
  profilePhotoUrl: string;
  isActive: boolean;
  assignments: EmployeeAssignmentDto[];
}

export interface EmployeeListResponseDto {
  employees: EmployeeDirectoryItemDto[];
  pagination: {
    page: number;
    limit: number;
    totalRecords: number;
    totalPages: number;
  };
}

export interface EmployeeIdentityDocumentDto {
  id: string;
  mimeType: string;
  fileSize: number;
  downloadUrl: string;
  createdAt: string;
}

export interface EmployeeDetailDto {
  id: string;
  employeeCode: string;
  fullName: string;
  designation: string;
  profilePhotoUrl: string;
  isActive: boolean;
  assignments: EmployeeAssignmentDto[];
  // Conditional fields filtered by viewer role
  userId?: string;
  email?: string;
  mobile?: string;
  gender?: Gender;
  dateOfBirth?: string;
  address?: string;
  secondaryMobile?: string | null;
  emergencyContactName?: string | null;
  emergencyContactMobile?: string | null;
  bloodGroup?: string | null;
  joiningDate?: string;
  employmentType?: EmploymentType | null;
  reportingManagerId?: string | null;
  aadhaarNumber?: string; // Masked only: "XXXX XXXX 1234"
  documents?: EmployeeIdentityDocumentDto[];
  mustChangePassword?: boolean;
  onboardingStatus?: EmployeeOnboardingStatus;
  onboardingCompletedAt?: string | null;
  emailDeliveryStatus?: EmailDeliveryStatus;
  createdAt?: string;
  updatedAt?: string;
}

export interface EmployeeCreateResponseDto {
  id: string;
  employeeCode: string;
  fullName: string;
  email: string;
  mobile: string;
  gender: Gender;
  designation: string;
  joiningDate: string;
  isActive: boolean;
  mustChangePassword: boolean;
  onboardingStatus: EmployeeOnboardingStatus;
  emailDeliveryStatus: EmailDeliveryStatus;
  profilePhotoUrl: string;
  aadhaarNumber: string; // Masked only
  assignments: EmployeeAssignmentDto[];
  hrOnboarding?: {
    status: string;
    started: boolean;
    onboardingId?: string;
  };
  idCardGeneration?: {
    status: 'GENERATED' | 'PENDING' | 'DISABLED';
    missing?: string[];
    cardId?: string;
  };
  createdAt: string;
}

export interface ProcessedEmployeePhoto {
  buffer: Buffer;
  mimeType: 'image/webp';
  extension: 'webp';
  size: number;
}

export interface ProcessedEmployeeDocument {
  buffer: Buffer;
  mimeType: 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp';
  extension: 'pdf' | 'jpg' | 'png' | 'webp';
  size: number;
}
