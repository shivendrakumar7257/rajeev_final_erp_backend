import { prisma } from '../../config/database.js';
import { SAFE_ORGANIZATION_SELECT, SAFE_USER_SELECT } from '../auth/auth.mappers.js';

export class ProfileRepository {
  async findUserWithOrganization(userId: string) {
    return prisma.user.findUnique({
      where: { id: userId },
      select: {
        ...SAFE_USER_SELECT,
        organization: {
          select: SAFE_ORGANIZATION_SELECT,
        },
      },
    });
  }

  async updateFullName(userId: string, fullName: string) {
    return prisma.user.update({
      where: { id: userId },
      data: { fullName },
      select: SAFE_USER_SELECT,
    });
  }
}

export const profileRepository = new ProfileRepository();
