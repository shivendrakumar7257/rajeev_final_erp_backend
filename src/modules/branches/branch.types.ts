export interface BranchAuthorizationContext {
  userId: string;
  organizationId: string;
  isSuperAdmin: boolean;
}

export interface RequestAuditMeta {
  requestId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export type BranchStatusFilter = 'active' | 'inactive' | 'deleted' | 'all';

export type BranchSortField =
  | 'createdAt'
  | 'updatedAt'
  | 'branchName'
  | 'branchCode'
  | 'isActive';

export type SortOrder = 'asc' | 'desc';

export interface ProcessedBranchImage {
  buffer: Buffer;
  mimeType: 'image/webp';
  extension: 'webp';
  size: number;
}

export interface ProcessedCertification {
  originalFileName: string;
  buffer: Buffer;
  mimeType: 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp';
  extension: 'pdf' | 'jpg' | 'png' | 'webp';
  size: number;
}

export interface BranchImageDto {
  url: string;
  mimeType?: string;
  size?: number;
}

export interface BranchCertificationDto {
  id: string;
  originalFileName: string;
  mimeType: string;
  fileSize: number;
  url: string;
  createdAt: string;
}

export interface BranchCreateResponseDto {
  id: string;
  branchCode: string;
  branchName: string;
  branchAddress: string;
  branchMobile: string;
  branchEmail: string;
  branchImage: {
    url: string;
  };
  certifications: BranchCertificationDto[];
  isActive: boolean;
  createdAt: string;
}

export interface BranchListItemDto {
  id: string;
  branchCode: string;
  branchName: string;
  branchAddress: string;
  branchMobile: string;
  branchEmail: string;
  branchImage: {
    url: string;
  };
  certificationCount: number;
  isActive: boolean;
  deletedAt: string | null;
  createdAt: string;
}

export interface BranchDetailDto {
  id: string;
  branchCode: string;
  branchName: string;
  branchAddress: string;
  branchMobile: string;
  branchEmail: string;
  branchImage: BranchImageDto;
  certifications: BranchCertificationDto[];
  isActive: boolean;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BranchPaginationDto {
  page: number;
  limit: number;
  totalRecords: number;
  totalPages: number;
}

export interface BranchSummaryDto {
  totalBranches: number;
  activeBranches: number;
  inactiveBranches: number;
  deletedBranches: number;
}

export interface ListBranchesResultDto {
  branches: BranchListItemDto[];
  pagination: BranchPaginationDto;
  summary: BranchSummaryDto;
}

export interface BranchListQuery {
  page: number;
  limit: number;
  search?: string;
  status?: BranchStatusFilter;
  sortBy: BranchSortField;
  sortOrder: SortOrder;
}

export interface CreateBranchInput {
  branchName: string;
  branchAddress: string;
  branchMobile: string;
  branchEmail: string;
}

export interface UpdateBranchInput {
  branchName?: string;
  branchAddress?: string;
  branchMobile?: string;
  branchEmail?: string;
}
