import type { EmailDeliveryStatus } from '@prisma/client';

export type AdminOnboardingStatus = 'PENDING' | 'COMPLETED';

export type AdminSortField =
  | 'createdAt'
  | 'updatedAt'
  | 'fullName'
  | 'adminCode'
  | 'joiningDate'
  | 'lastLoginAt'
  | 'isActive';

export type AdminSortOrder = 'asc' | 'desc';

export interface AdminAuthorizationContext {
  userId: string;
  organizationId: string;
  isSuperAdmin: boolean;
}

export interface RequestAuditMeta {
  requestId: string | null;
  ipAddress: string | null;
  userAgent: string | null;
}

export interface CreateAdminInput {
  fullName: string;
  email: string;
  mobile: string;
  secondaryMobile: string;
  address: string;
  aadhaarNumber: string; // Validated 12-digit string kept transiently in memory only
  joiningDate: string; // YYYY-MM-DD
}

export interface UpdateAdminInput {
  fullName?: string;
  secondaryMobile?: string;
  address?: string;
  aadhaarNumber?: string; // Validated 12-digit string kept transiently in memory only
  joiningDate?: string; // YYYY-MM-DD
}

export interface AdminListQuery {
  page: number;
  limit: number;
  search?: string;
  status?: 'all' | 'active' | 'inactive';
  onboardingStatus?: 'all' | AdminOnboardingStatus;
  emailDeliveryStatus?: 'all' | EmailDeliveryStatus;
  sortBy: AdminSortField;
  sortOrder: AdminSortOrder;
}

export interface ProcessedProfilePhoto {
  buffer: Buffer;
  mimeType: 'image/webp';
  extension: 'webp';
  size: number;
}

export interface ProcessedAadhaarDocument {
  buffer: Buffer;
  mimeType: 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp';
  extension: 'pdf' | 'jpg' | 'png' | 'webp';
  size: number;
}

export interface AdminListItemDto {
  id: string;
  adminCode: string;
  fullName: string;
  email: string;
  mobile: string;
  profilePhotoUrl: string;
  joiningDate: string;
  isActive: boolean;
  onboardingStatus: AdminOnboardingStatus;
  emailDeliveryStatus: EmailDeliveryStatus;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface AdminSummaryDto {
  totalAdmins: number;
  activeAdmins: number;
  inactiveAdmins: number;
  pendingOnboarding: number;
  completedOnboarding: number;
  failedInvitationEmails: number;
}

export interface AdminListResponseDto {
  items: AdminListItemDto[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNext: boolean;
    hasPrev: boolean;
  };
  summary: AdminSummaryDto;
}

export interface AdminInvitationSummaryDto {
  id: string;
  expiresAt: string;
  consumedAt: string | null;
  revokedAt: string | null;
  emailDeliveryStatus: EmailDeliveryStatus;
  emailSentAt: string | null;
  deliveryAttempts: number;
  sanitizedFailureReason: string | null;
  createdAt: string;
}

export interface AdminDetailDto {
  id: string;
  userId: string;
  adminCode: string;
  fullName: string;
  email: string;
  mobile: string;
  secondaryMobile: string;
  address: string;
  aadhaarNumber: string; // Masked only: "XXXX XXXX 1234"
  aadhaarDocumentUrl: string;
  aadhaarDocumentMimeType: string;
  aadhaarDocumentSize: number;
  profilePhotoUrl: string;
  joiningDate: string;
  isActive: boolean;
  mustChangePassword: boolean;
  onboardingStatus: AdminOnboardingStatus;
  onboardingCompletedAt: string | null;
  emailDeliveryStatus: EmailDeliveryStatus;
  lastLoginAt: string | null;
  latestInvitation: AdminInvitationSummaryDto | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminCreateResponseDto {
  id: string;
  adminCode: string;
  fullName: string;
  email: string;
  mobile: string;
  secondaryMobile: string;
  aadhaarNumber: string; // Masked only: "XXXX XXXX 1234"
  isActive: boolean;
  mustChangePassword: boolean;
  onboardingStatus: AdminOnboardingStatus;
  emailDeliveryStatus: EmailDeliveryStatus;
  joiningDate: string;
  profilePhotoUrl: string;
  aadhaarDocumentUrl: string;
  createdAt: string;
}

export interface StreamedDocumentResult {
  buffer: Buffer;
  contentType: string;
  contentLength: number;
}
