import type { AdminInvitation, AdminProfile, EmailDeliveryStatus, User } from '@prisma/client';
import { env } from '../../config/env.js';
import { maskAadhaarLastFour } from '../../utils/aadhaar.js';
import type {
  AdminCreateResponseDto,
  AdminDetailDto,
  AdminInvitationSummaryDto,
  AdminListItemDto,
  AdminOnboardingStatus,
} from './admin.types.js';

export type AdminRecordWithUserAndInvitation = AdminProfile & {
  user: Pick<
    User,
    | 'id'
    | 'fullName'
    | 'email'
    | 'mobile'
    | 'isActive'
    | 'isSuperAdmin'
    | 'mustChangePassword'
    | 'lastLoginAt'
    | 'createdAt'
    | 'updatedAt'
  > & {
    adminInvitations: AdminInvitation[];
  };
};

function formatDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function getProfilePhotoUrl(adminId: string): string {
  return `${env.API_PREFIX}/admins/${adminId}/photo`;
}

function getAadhaarDocumentUrl(adminId: string): string {
  return `${env.API_PREFIX}/admins/${adminId}/aadhaar`;
}

export function deriveOnboardingStatus(
  onboardingCompletedAt: Date | null,
  mustChangePassword: boolean,
): AdminOnboardingStatus {
  if (onboardingCompletedAt !== null && !mustChangePassword) {
    return 'COMPLETED';
  }
  return 'PENDING';
}

function resolveEmailDeliveryStatus(invitations: AdminInvitation[]): EmailDeliveryStatus {
  const latest = invitations[0];
  return latest?.emailDeliveryStatus ?? 'PENDING';
}

function toInvitationSummary(invitation: AdminInvitation): AdminInvitationSummaryDto {
  return {
    id: invitation.id,
    expiresAt: invitation.expiresAt.toISOString(),
    consumedAt: invitation.consumedAt ? invitation.consumedAt.toISOString() : null,
    revokedAt: invitation.revokedAt ? invitation.revokedAt.toISOString() : null,
    emailDeliveryStatus: invitation.emailDeliveryStatus,
    emailSentAt: invitation.emailSentAt ? invitation.emailSentAt.toISOString() : null,
    deliveryAttempts: invitation.deliveryAttempts,
    sanitizedFailureReason: invitation.sanitizedFailureReason,
    createdAt: invitation.createdAt.toISOString(),
  };
}

/**
 * Listing DTO intentionally excludes Aadhaar number, Aadhaar document URL,
 * fingerprints, password hashes, and internal storage keys.
 */
export function toAdminListItemDto(record: AdminRecordWithUserAndInvitation): AdminListItemDto {
  return {
    id: record.id,
    adminCode: record.adminCode,
    fullName: record.user.fullName,
    email: record.user.email,
    mobile: record.user.mobile ?? '',
    profilePhotoUrl: getProfilePhotoUrl(record.id),
    joiningDate: formatDateOnly(record.joiningDate),
    isActive: record.user.isActive,
    onboardingStatus: deriveOnboardingStatus(
      record.onboardingCompletedAt,
      record.user.mustChangePassword,
    ),
    emailDeliveryStatus: resolveEmailDeliveryStatus(record.user.adminInvitations),
    lastLoginAt: record.user.lastLoginAt ? record.user.lastLoginAt.toISOString() : null,
    createdAt: record.createdAt.toISOString(),
  };
}

export function toAdminDetailDto(record: AdminRecordWithUserAndInvitation): AdminDetailDto {
  const latestInvitation = record.user.adminInvitations[0] ?? null;
  return {
    id: record.id,
    userId: record.userId,
    adminCode: record.adminCode,
    fullName: record.user.fullName,
    email: record.user.email,
    mobile: record.user.mobile ?? '',
    secondaryMobile: record.secondaryMobile,
    address: record.address,
    aadhaarNumber: maskAadhaarLastFour(record.aadhaarLastFour),
    aadhaarDocumentUrl: getAadhaarDocumentUrl(record.id),
    aadhaarDocumentMimeType: record.aadhaarDocumentMimeType,
    aadhaarDocumentSize: record.aadhaarDocumentSize,
    profilePhotoUrl: getProfilePhotoUrl(record.id),
    joiningDate: formatDateOnly(record.joiningDate),
    isActive: record.user.isActive,
    mustChangePassword: record.user.mustChangePassword,
    onboardingStatus: deriveOnboardingStatus(
      record.onboardingCompletedAt,
      record.user.mustChangePassword,
    ),
    onboardingCompletedAt: record.onboardingCompletedAt
      ? record.onboardingCompletedAt.toISOString()
      : null,
    emailDeliveryStatus: resolveEmailDeliveryStatus(record.user.adminInvitations),
    lastLoginAt: record.user.lastLoginAt ? record.user.lastLoginAt.toISOString() : null,
    latestInvitation: latestInvitation ? toInvitationSummary(latestInvitation) : null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export function toAdminCreateResponseDto(
  record: AdminRecordWithUserAndInvitation,
  emailDeliveryStatus: EmailDeliveryStatus,
): AdminCreateResponseDto {
  return {
    id: record.id,
    adminCode: record.adminCode,
    fullName: record.user.fullName,
    email: record.user.email,
    mobile: record.user.mobile ?? '',
    secondaryMobile: record.secondaryMobile,
    aadhaarNumber: maskAadhaarLastFour(record.aadhaarLastFour),
    isActive: record.user.isActive,
    mustChangePassword: record.user.mustChangePassword,
    onboardingStatus: deriveOnboardingStatus(
      record.onboardingCompletedAt,
      record.user.mustChangePassword,
    ),
    emailDeliveryStatus,
    joiningDate: formatDateOnly(record.joiningDate),
    profilePhotoUrl: getProfilePhotoUrl(record.id),
    aadhaarDocumentUrl: getAadhaarDocumentUrl(record.id),
    createdAt: record.createdAt.toISOString(),
  };
}
