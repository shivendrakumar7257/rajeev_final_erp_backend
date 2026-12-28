import { ApiError } from '../../utils/apiError.js';
import { auditService } from '../audit/audit.service.js';
import { toSafeOrganization, toSafeUser } from '../auth/auth.mappers.js';
import type { MeResponseData, RequestMeta, SafeUser } from '../auth/auth.types.js';
import { profileRepository } from './profile.repository.js';
import type { UpdateProfileInput } from './profile.validation.js';

export class ProfileService {
  async getMe(userId: string, sessionId: string): Promise<MeResponseData> {
    const user = await profileRepository.findUserWithOrganization(userId);
    if (!user || !user.isActive) {
      throw ApiError.unauthorized('User account is not available', 'ACCOUNT_UNAVAILABLE');
    }

    const { organization, ...safeUserFields } = user;
    return {
      user: toSafeUser(safeUserFields),
      organization: toSafeOrganization(organization),
      isSuperAdmin: user.isSuperAdmin,
      sessionId,
    };
  }

  async updateMe(
    userId: string,
    organizationId: string,
    input: UpdateProfileInput,
    meta: RequestMeta,
  ): Promise<{ user: SafeUser }> {
    // Allowlist strictly enforced both by Zod .strict() and explicit repository method.
    const updated = await profileRepository.updateFullName(userId, input.fullName);

    await auditService.record({
      organizationId,
      actorId: userId,
      action: 'PROFILE_UPDATED',
      entityType: 'User',
      entityId: userId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { updatedFields: ['fullName'] },
    });

    return { user: toSafeUser(updated) };
  }
}

export const profileService = new ProfileService();
