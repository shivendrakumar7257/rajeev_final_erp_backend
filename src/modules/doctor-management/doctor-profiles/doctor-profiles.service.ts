import type { DoctorProfileStatus, DoctorVerificationStatus, Prisma } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { doctorAccessService } from '../doctor-access/doctor-access.service.js';
import { doctorEventsService } from '../doctor-events.service.js';
import {
  buildPagination,
  calculateExperienceYears,
  formatDateOnly,
  isPrismaUniqueError,
  parseIsoDateOnly,
} from '../doctor.constants.js';
import { nextDoctorCode } from '../doctor.helpers.js';

export interface CreateDoctorProfileInput {
  employeeId: string;
  professionalDisplayName: string;
  professionalTitle?: string;
  qualificationSummary?: string;
  professionalBiography?: string;
  shortBiography?: string;
  practiceStartDate?: string;
  experienceYearsOverride?: number;
  registrationNumber?: string;
  registrationCouncil?: string;
  registrationState?: string;
  registrationDate?: string;
  registrationExpiryDate?: string;
  consultationLanguages?: string[];
  employmentCategory?: string;
  primarySpecialisationId?: string;
  primaryBranchId?: string;
  isOnlineConsultationEnabled?: boolean;
  isOfflineConsultationEnabled?: boolean;
  isAcceptingNewPatients?: boolean;
  isAcceptingFollowUps?: boolean;
  isWebsiteVisible?: boolean;
  displayOrder?: number;
}

const doctorBaseInclude = {
  employee: {
    select: {
      id: true,
      employeeCode: true,
      gender: true,
      dateOfBirth: true,
      bloodGroup: true,
      joiningDate: true,
      designation: true,
      employmentType: true,
      user: { select: { id: true, fullName: true, email: true, mobile: true, isActive: true } },
    },
  },
  primarySpecialisation: {
    select: { id: true, specializationCode: true, name: true, slug: true },
  },
  primaryBranch: {
    select: { id: true, branchCode: true, branchName: true },
  },
} satisfies Prisma.DoctorProfileInclude;

function mapDoctorDto(row: Prisma.DoctorProfileGetPayload<{ include: typeof doctorBaseInclude }>) {
  return {
    id: row.id,
    organizationId: row.organizationId,
    employeeId: row.employeeId,
    doctorCode: row.doctorCode,
    professionalDisplayName: row.professionalDisplayName,
    professionalTitle: row.professionalTitle,
    qualificationSummary: row.qualificationSummary,
    professionalBiography: row.professionalBiography,
    shortBiography: row.shortBiography,
    practiceStartDate: row.practiceStartDate ? formatDateOnly(row.practiceStartDate) : null,
    experienceYears: calculateExperienceYears(row.practiceStartDate, row.experienceYearsOverride),
    registrationNumber: row.registrationNumber,
    registrationCouncil: row.registrationCouncil,
    registrationState: row.registrationState,
    registrationDate: row.registrationDate ? formatDateOnly(row.registrationDate) : null,
    registrationExpiryDate: row.registrationExpiryDate ? formatDateOnly(row.registrationExpiryDate) : null,
    registrationVerificationStatus: row.registrationVerificationStatus,
    registrationVerifiedBy: row.registrationVerifiedBy,
    registrationVerifiedAt: row.registrationVerifiedAt?.toISOString() ?? null,
    consultationLanguages: row.consultationLanguages,
    employmentCategory: row.employmentCategory,
    signatureAssetId: row.signatureAssetId,
    stampAssetId: row.stampAssetId,
    primarySpecialisationId: row.primarySpecialisationId,
    primarySpecialisation: row.primarySpecialisation,
    primaryBranchId: row.primaryBranchId,
    primaryBranch: row.primaryBranch,
    isOnlineConsultationEnabled: row.isOnlineConsultationEnabled,
    isOfflineConsultationEnabled: row.isOfflineConsultationEnabled,
    isAcceptingNewPatients: row.isAcceptingNewPatients,
    isAcceptingFollowUps: row.isAcceptingFollowUps,
    isWebsiteVisible: row.isWebsiteVisible,
    profileStatus: row.profileStatus,
    verificationStatus: row.verificationStatus,
    verifiedBy: row.verifiedBy,
    verifiedAt: row.verifiedAt?.toISOString() ?? null,
    statusReason: row.statusReason,
    displayOrder: row.displayOrder,
    version: row.version,
    archivedAt: row.archivedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    // Reused from Employee & EmployeeProfile — no duplicated personal identity storage
    employee: {
      id: row.employee.id,
      employeeCode: row.employee.employeeCode,
      fullName: row.employee.user.fullName,
      email: row.employee.user.email,
      mobile: row.employee.user.mobile,
      gender: row.employee.gender,
      dateOfBirth: formatDateOnly(row.employee.dateOfBirth),
      bloodGroup: row.employee.bloodGroup,
      joiningDate: formatDateOnly(row.employee.joiningDate),
      designation: row.employee.designation,
      employmentType: row.employee.employmentType,
      isActive: row.employee.user.isActive,
    },
  };
}

export class DoctorProfilesService {
  public async createProfile(
    auth: AdminAuthorizationContext,
    input: CreateDoctorProfileInput,
    meta: RequestAuditMeta,
  ) {
    await doctorAccessService.assertCapability(
      auth,
      'DOCTOR_PROFILE_CREATE',
      'WRITE',
      input.primaryBranchId,
    );

    if (input.registrationDate && input.registrationExpiryDate && input.registrationExpiryDate < input.registrationDate) {
      throw ApiError.validation([
        { field: 'registrationExpiryDate', message: 'Expiry date cannot precede registration date' },
      ]);
    }

    try {
      const created = await prisma.$transaction(async (tx) => {
        // Lock employee row to serialize concurrent doctor creation for one employee
        const lockedEmp = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id" FROM "employee_profiles"
          WHERE "id" = ${input.employeeId}::uuid AND "organization_id" = ${auth.organizationId}::uuid
          FOR UPDATE
        `;
        if (lockedEmp.length === 0) {
          throw ApiError.notFound('Employee not found in this organization', 'EMPLOYEE_NOT_FOUND');
        }

        const emp = await tx.employeeProfile.findUnique({
          where: { id: input.employeeId },
          include: { user: { select: { id: true, isActive: true } } },
        });
        if (!emp || !emp.user.isActive) {
          throw ApiError.conflict('Only active employees can be registered as doctors', 'EMPLOYEE_INACTIVE');
        }

        const existing = await tx.doctorProfile.findUnique({
          where: { employeeId: input.employeeId },
          select: { id: true, doctorCode: true },
        });
        if (existing) {
          throw ApiError.conflict(
            `Doctor profile already exists for this employee (${existing.doctorCode})`,
            'DOCTOR_ALREADY_EXISTS',
          );
        }

        if (input.primaryBranchId) {
          const branch = await tx.branch.findFirst({
            where: { id: input.primaryBranchId, organizationId: auth.organizationId, deletedAt: null },
            select: { id: true },
          });
          if (!branch) {
            throw ApiError.notFound('Primary branch not found in organization', 'BRANCH_NOT_FOUND');
          }
        }

        if (input.primarySpecialisationId) {
          const spec = await tx.doctorSpecialisation.findFirst({
            where: {
              id: input.primarySpecialisationId,
              organizationId: auth.organizationId,
              archivedAt: null,
            },
            select: { id: true },
          });
          if (!spec) {
            throw ApiError.notFound('Primary specialisation not found', 'SPECIALISATION_NOT_FOUND');
          }
        }

        // Check registration uniqueness if council + registration number provided
        if (input.registrationNumber && input.registrationCouncil) {
          const dupReg = await tx.doctorRegistration.findFirst({
            where: {
              organizationId: auth.organizationId,
              council: { equals: input.registrationCouncil.trim(), mode: 'insensitive' },
              registrationNumber: { equals: input.registrationNumber.trim(), mode: 'insensitive' },
            },
            select: { id: true },
          });
          if (dupReg) {
            throw ApiError.conflict(
              'A doctor with this registration council and number already exists in the organization',
              'DUPLICATE_REGISTRATION',
            );
          }
        }

        const doctorCode = await nextDoctorCode(tx, auth.organizationId);

        const doc = await tx.doctorProfile.create({
          data: {
            organizationId: auth.organizationId,
            employeeId: input.employeeId,
            doctorCode,
            professionalDisplayName: input.professionalDisplayName.trim(),
            professionalTitle: input.professionalTitle?.trim() ?? null,
            qualificationSummary: input.qualificationSummary?.trim() ?? null,
            professionalBiography: input.professionalBiography?.trim() ?? null,
            shortBiography: input.shortBiography?.trim() ?? null,
            practiceStartDate: input.practiceStartDate ? parseIsoDateOnly(input.practiceStartDate) : null,
            experienceYearsOverride: input.experienceYearsOverride ?? null,
            registrationNumber: input.registrationNumber?.trim() ?? null,
            registrationCouncil: input.registrationCouncil?.trim() ?? null,
            registrationState: input.registrationState?.trim() ?? null,
            registrationDate: input.registrationDate ? parseIsoDateOnly(input.registrationDate) : null,
            registrationExpiryDate: input.registrationExpiryDate
              ? parseIsoDateOnly(input.registrationExpiryDate)
              : null,
            consultationLanguages: input.consultationLanguages ?? [],
            employmentCategory: input.employmentCategory?.trim() ?? null,
            primarySpecialisationId: input.primarySpecialisationId ?? null,
            primaryBranchId: input.primaryBranchId ?? null,
            isOnlineConsultationEnabled: input.isOnlineConsultationEnabled ?? false,
            isOfflineConsultationEnabled: input.isOfflineConsultationEnabled ?? true,
            isAcceptingNewPatients: input.isAcceptingNewPatients ?? true,
            isAcceptingFollowUps: input.isAcceptingFollowUps ?? true,
            isWebsiteVisible: input.isWebsiteVisible ?? false,
            displayOrder: input.displayOrder ?? 0,
            profileStatus: 'DRAFT',
            verificationStatus: 'UNVERIFIED',
            createdBy: auth.userId,
          },
          include: doctorBaseInclude,
        });

        if (input.registrationNumber && input.registrationCouncil) {
          await tx.doctorRegistration.create({
            data: {
              organizationId: auth.organizationId,
              doctorId: doc.id,
              registrationNumber: input.registrationNumber.trim(),
              council: input.registrationCouncil.trim(),
              state: input.registrationState?.trim() ?? null,
              registrationDate: input.registrationDate ? parseIsoDateOnly(input.registrationDate) : null,
              expiryDate: input.registrationExpiryDate ? parseIsoDateOnly(input.registrationExpiryDate) : null,
              isPrimary: true,
              createdBy: auth.userId,
            },
          });
        }

        if (input.primarySpecialisationId) {
          await tx.doctorSpecialisationAssignment.create({
            data: {
              organizationId: auth.organizationId,
              doctorId: doc.id,
              specialisationId: input.primarySpecialisationId,
              isPrimary: true,
              assignedBy: auth.userId,
            },
          });
        }

        await tx.doctorProfileHistory.create({
          data: {
            organizationId: auth.organizationId,
            doctorId: doc.id,
            version: doc.version,
            changeType: 'CREATED',
            changedFields: { doctorCode, employeeId: input.employeeId, profileStatus: 'DRAFT' },
            changedBy: auth.userId,
          },
        });

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'DOCTOR_PROFILE_CREATED',
            entityType: 'DoctorProfile',
            entityId: doc.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { doctorCode, employeeId: input.employeeId },
          },
          tx,
        );

        await doctorEventsService.publish(
          {
            organizationId: auth.organizationId,
            eventType: 'DOCTOR_PROFILE_CREATED',
            entityType: 'DoctorProfile',
            entityId: doc.id,
            eventKey: `DOCTOR_PROFILE_CREATED:${doc.id}`,
            payload: { doctorId: doc.id, doctorCode, employeeId: input.employeeId },
            notifyUserIds: [emp.user.id],
            notificationTitle: 'Doctor Profile Created',
            notificationMessage: `Your doctor profile (${doctorCode}) has been created and is awaiting verification.`,
          },
          tx,
        );

        return doc;
      });

      return mapDoctorDto(created);
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict(
          'Doctor profile or registration already exists',
          'DOCTOR_DUPLICATE_CONFLICT',
        );
      }
      throw err;
    }
  }

  public async listProfiles(
    auth: AdminAuthorizationContext,
    query: {
      page: number;
      limit: number;
      search?: string;
      status?: DoctorProfileStatus;
      verificationStatus?: DoctorVerificationStatus;
      branchId?: string;
      specialisationId?: string;
      includeArchived?: boolean;
      sortBy?: 'createdAt' | 'doctorCode' | 'professionalDisplayName' | 'displayOrder';
      sortOrder?: 'asc' | 'desc';
    },
  ) {
    const scope = await doctorAccessService.getAccessibleBranchIds(auth, 'DOCTOR_PROFILE_READ', 'READ');
    if (!scope.isSuperAdmin && scope.branchIds.length === 0) {
      return { doctors: [], pagination: buildPagination(query.page, query.limit, 0) };
    }

    const where: Prisma.DoctorProfileWhereInput = {
      organizationId: auth.organizationId,
      ...(query.includeArchived ? {} : { archivedAt: null }),
      ...(query.status ? { profileStatus: query.status } : {}),
      ...(query.verificationStatus ? { verificationStatus: query.verificationStatus } : {}),
      ...(query.specialisationId
        ? {
            specialisations: {
              some: { specialisationId: query.specialisationId },
            },
          }
        : {}),
      ...(query.branchId
        ? {
            OR: [
              { primaryBranchId: query.branchId },
              { branchAssignments: { some: { branchId: query.branchId, status: 'ACTIVE' } } },
            ],
          }
        : !scope.isSuperAdmin
          ? {
              OR: [
                { primaryBranchId: { in: scope.branchIds } },
                { primaryBranchId: null },
                { branchAssignments: { some: { branchId: { in: scope.branchIds }, status: 'ACTIVE' } } },
              ],
            }
          : {}),
      ...(query.search
        ? {
            OR: [
              { doctorCode: { contains: query.search, mode: 'insensitive' } },
              { professionalDisplayName: { contains: query.search, mode: 'insensitive' } },
              { registrationNumber: { contains: query.search, mode: 'insensitive' } },
              { employee: { employeeCode: { contains: query.search, mode: 'insensitive' } } },
              { employee: { user: { fullName: { contains: query.search, mode: 'insensitive' } } } },
            ],
          }
        : {}),
    };

    const sortBy = query.sortBy ?? 'createdAt';
    const sortOrder = query.sortOrder ?? 'desc';
    const [total, rows] = await Promise.all([
      prisma.doctorProfile.count({ where }),
      prisma.doctorProfile.findMany({
        where,
        include: doctorBaseInclude,
        orderBy: { [sortBy]: sortOrder },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return {
      doctors: rows.map(mapDoctorDto),
      pagination: buildPagination(query.page, query.limit, total),
    };
  }

  public async getProfileById(auth: AdminAuthorizationContext, doctorId: string) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_PROFILE_READ', 'READ');
    const row = await prisma.doctorProfile.findFirst({
      where: { id: doctorId, organizationId: auth.organizationId },
      include: {
        ...doctorBaseInclude,
        qualifications: { where: { archivedAt: null }, orderBy: [{ isPrimary: 'desc' }, { displayOrder: 'asc' }] },
        registrations: { orderBy: [{ isPrimary: 'desc' }, { createdAt: 'desc' }] },
        specialisations: {
          include: { specialisation: { select: { id: true, specializationCode: true, name: true, slug: true } } },
          orderBy: [{ isPrimary: 'desc' }],
        },
        branchAssignments: {
          where: { status: 'ACTIVE' },
          include: { branch: { select: { id: true, branchCode: true, branchName: true } } },
        },
      },
    });
    if (!row) {
      throw ApiError.notFound('Doctor profile not found', 'DOCTOR_NOT_FOUND');
    }

    return {
      ...mapDoctorDto(row),
      qualifications: row.qualifications,
      registrations: row.registrations,
      specialisations: row.specialisations,
      branchAssignments: row.branchAssignments,
    };
  }

  public async getMyProfile(auth: AdminAuthorizationContext) {
    const identity = await doctorAccessService.resolveActiveDoctorForUser(auth.userId, auth.organizationId);
    if (!identity) {
      throw ApiError.notFound('No doctor profile is linked to your employee account', 'DOCTOR_PROFILE_NOT_FOUND');
    }
    const row = await prisma.doctorProfile.findUniqueOrThrow({
      where: { id: identity.doctorId },
      include: {
        ...doctorBaseInclude,
        qualifications: { where: { archivedAt: null }, orderBy: [{ isPrimary: 'desc' }, { displayOrder: 'asc' }] },
        registrations: { orderBy: [{ isPrimary: 'desc' }, { createdAt: 'desc' }] },
        specialisations: {
          include: { specialisation: { select: { id: true, specializationCode: true, name: true, slug: true } } },
        },
        branchAssignments: {
          where: { status: 'ACTIVE' },
          include: { branch: { select: { id: true, branchCode: true, branchName: true } } },
        },
      },
    });
    return {
      ...mapDoctorDto(row),
      qualifications: row.qualifications,
      registrations: row.registrations,
      specialisations: row.specialisations,
      branchAssignments: row.branchAssignments,
    };
  }

  public async updateProfile(
    auth: AdminAuthorizationContext,
    doctorId: string,
    input: Partial<Omit<CreateDoctorProfileInput, 'employeeId'>> & { expectedVersion: number },
    meta: RequestAuditMeta,
  ) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_PROFILE_UPDATE', 'WRITE');

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.doctorProfile.findFirst({
        where: { id: doctorId, organizationId: auth.organizationId },
      });
      if (!existing) {
        throw ApiError.notFound('Doctor profile not found', 'DOCTOR_NOT_FOUND');
      }
      if (existing.version !== input.expectedVersion) {
        throw ApiError.conflict(
          'Doctor profile was modified by another user. Refresh and retry.',
          'OPTIMISTIC_LOCK_CONFLICT',
        );
      }

      const data: Prisma.DoctorProfileUpdateManyMutationInput = {
        updatedBy: auth.userId,
        version: { increment: 1 },
      };

      const changedFields: Record<string, unknown> = {};
      const assign = <K extends keyof Prisma.DoctorProfileUpdateManyMutationInput>(
        key: K,
        value: Prisma.DoctorProfileUpdateManyMutationInput[K],
      ) => {
        if (value !== undefined) {
          data[key] = value;
          changedFields[String(key)] = value;
        }
      };

      if (input.professionalDisplayName !== undefined) assign('professionalDisplayName', input.professionalDisplayName.trim());
      if (input.professionalTitle !== undefined) assign('professionalTitle', input.professionalTitle.trim());
      if (input.qualificationSummary !== undefined) assign('qualificationSummary', input.qualificationSummary.trim());
      if (input.professionalBiography !== undefined) assign('professionalBiography', input.professionalBiography.trim());
      if (input.shortBiography !== undefined) assign('shortBiography', input.shortBiography.trim());
      if (input.practiceStartDate !== undefined) assign('practiceStartDate', parseIsoDateOnly(input.practiceStartDate));
      if (input.experienceYearsOverride !== undefined) assign('experienceYearsOverride', input.experienceYearsOverride);
      if (input.consultationLanguages !== undefined) assign('consultationLanguages', input.consultationLanguages);
      if (input.employmentCategory !== undefined) assign('employmentCategory', input.employmentCategory.trim());
      if (input.isOnlineConsultationEnabled !== undefined) assign('isOnlineConsultationEnabled', input.isOnlineConsultationEnabled);
      if (input.isOfflineConsultationEnabled !== undefined) assign('isOfflineConsultationEnabled', input.isOfflineConsultationEnabled);
      if (input.isAcceptingNewPatients !== undefined) assign('isAcceptingNewPatients', input.isAcceptingNewPatients);
      if (input.isAcceptingFollowUps !== undefined) assign('isAcceptingFollowUps', input.isAcceptingFollowUps);
      if (input.isWebsiteVisible !== undefined) assign('isWebsiteVisible', input.isWebsiteVisible);
      if (input.displayOrder !== undefined) assign('displayOrder', input.displayOrder);

      // Modifying registration details resets verification status (never leaves stale verification!)
      if (
        input.registrationNumber !== undefined ||
        input.registrationCouncil !== undefined ||
        input.registrationExpiryDate !== undefined
      ) {
        if (input.registrationNumber !== undefined) assign('registrationNumber', input.registrationNumber.trim());
        if (input.registrationCouncil !== undefined) assign('registrationCouncil', input.registrationCouncil.trim());
        if (input.registrationState !== undefined) assign('registrationState', input.registrationState.trim());
        if (input.registrationDate !== undefined) assign('registrationDate', parseIsoDateOnly(input.registrationDate));
        if (input.registrationExpiryDate !== undefined) assign('registrationExpiryDate', parseIsoDateOnly(input.registrationExpiryDate));
        data.registrationVerificationStatus = 'PENDING';
        data.registrationVerifiedBy = null;
        data.registrationVerifiedAt = null;
        changedFields.registrationVerificationStatus = 'PENDING';
      }

      const res = await tx.doctorProfile.updateMany({
        where: { id: doctorId, organizationId: auth.organizationId, version: input.expectedVersion },
        data,
      });
      if (res.count === 0) {
        throw ApiError.conflict(
          'Doctor profile was concurrently modified. Refresh and retry.',
          'OPTIMISTIC_LOCK_CONFLICT',
        );
      }

      const fresh = await tx.doctorProfile.findUniqueOrThrow({
        where: { id: doctorId },
        include: doctorBaseInclude,
      });

      await tx.doctorProfileHistory.create({
        data: {
          organizationId: auth.organizationId,
          doctorId,
          version: fresh.version,
          changeType: 'UPDATED',
          changedFields: changedFields as Prisma.InputJsonValue,
          changedBy: auth.userId,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'DOCTOR_PROFILE_UPDATED',
          entityType: 'DoctorProfile',
          entityId: doctorId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { version: fresh.version, changedKeys: Object.keys(changedFields) },
        },
        tx,
      );

      return fresh;
    });

    return mapDoctorDto(updated);
  }

  public async verifyProfile(
    auth: AdminAuthorizationContext,
    doctorId: string,
    input: { status: 'VERIFIED' | 'REJECTED'; notes?: string; verifyRegistration?: boolean },
    meta: RequestAuditMeta,
  ) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_PROFILE_VERIFY', 'WRITE');

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.doctorProfile.findFirst({
        where: { id: doctorId, organizationId: auth.organizationId, archivedAt: null },
        include: { employee: { select: { userId: true } } },
      });
      if (!existing) throw ApiError.notFound('Doctor profile not found', 'DOCTOR_NOT_FOUND');

      const now = new Date();
      const fresh = await tx.doctorProfile.update({
        where: { id: doctorId },
        data: {
          verificationStatus: input.status,
          verifiedBy: auth.userId,
          verifiedAt: now,
          ...(input.verifyRegistration
            ? {
                registrationVerificationStatus: input.status,
                registrationVerifiedBy: auth.userId,
                registrationVerifiedAt: now,
              }
            : {}),
          statusReason: input.notes ?? null,
          profileStatus:
            existing.profileStatus === 'DRAFT' && input.status === 'VERIFIED'
              ? 'PENDING_VERIFICATION'
              : existing.profileStatus,
          version: { increment: 1 },
        },
        include: doctorBaseInclude,
      });

      if (input.verifyRegistration) {
        await tx.doctorRegistration.updateMany({
          where: { doctorId, isPrimary: true },
          data: {
            verificationStatus: input.status,
            verifiedBy: auth.userId,
            verifiedAt: now,
            verificationNotes: input.notes ?? null,
          },
        });
      }

      await tx.doctorProfileHistory.create({
        data: {
          organizationId: auth.organizationId,
          doctorId,
          version: fresh.version,
          changeType: `VERIFICATION_${input.status}`,
          changedFields: {
            verificationStatus: input.status,
            verifyRegistration: Boolean(input.verifyRegistration),
            manualVerificationDisclaimer:
              'Explicit authorized internal verification; not automated government council verification.',
          },
          reason: input.notes ?? null,
          changedBy: auth.userId,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: input.verifyRegistration ? 'DOCTOR_REGISTRATION_VERIFIED' : 'DOCTOR_PROFILE_VERIFIED',
          entityType: 'DoctorProfile',
          entityId: doctorId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { status: input.status, verifyRegistration: Boolean(input.verifyRegistration) },
        },
        tx,
      );

      await doctorEventsService.publish(
        {
          organizationId: auth.organizationId,
          eventType: 'DOCTOR_PROFILE_VERIFIED',
          entityType: 'DoctorProfile',
          entityId: doctorId,
          payload: { doctorId, doctorCode: fresh.doctorCode, status: input.status },
          notifyUserIds: [existing.employee.userId],
          notificationTitle: `Doctor Profile ${input.status}`,
          notificationMessage: `Your doctor profile (${fresh.doctorCode}) verification status is now ${input.status}.`,
        },
        tx,
      );

      return fresh;
    });

    return mapDoctorDto(updated);
  }

  public async transitionStatus(
    auth: AdminAuthorizationContext,
    doctorId: string,
    targetStatus: DoctorProfileStatus,
    reason: string | undefined,
    meta: RequestAuditMeta,
  ) {
    const capMap: Record<DoctorProfileStatus, 'DOCTOR_PROFILE_UPDATE' | 'DOCTOR_PROFILE_ARCHIVE' | 'DOCTOR_PROFILE_RESTORE'> = {
      ACTIVE: 'DOCTOR_PROFILE_UPDATE',
      PENDING_VERIFICATION: 'DOCTOR_PROFILE_UPDATE',
      SUSPENDED: 'DOCTOR_PROFILE_UPDATE',
      INACTIVE: 'DOCTOR_PROFILE_UPDATE',
      DRAFT: 'DOCTOR_PROFILE_UPDATE',
      ARCHIVED: 'DOCTOR_PROFILE_ARCHIVE',
    };
    await doctorAccessService.assertCapability(auth, capMap[targetStatus], 'WRITE');

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.doctorProfile.findFirst({
        where: { id: doctorId, organizationId: auth.organizationId },
        include: { employee: { include: { user: { select: { id: true, isActive: true } } } } },
      });
      if (!existing) throw ApiError.notFound('Doctor profile not found', 'DOCTOR_NOT_FOUND');

      if (targetStatus === 'ACTIVE') {
        if (!existing.employee.user.isActive) {
          throw ApiError.conflict('Cannot activate a doctor whose employee account is inactive', 'EMPLOYEE_INACTIVE');
        }
        if (existing.verificationStatus !== 'VERIFIED') {
          throw ApiError.conflict(
            'Doctor profile must be explicitly verified before activation.',
            'DOCTOR_VERIFICATION_REQUIRED',
          );
        }
      }

      const fresh = await tx.doctorProfile.update({
        where: { id: doctorId },
        data: {
          profileStatus: targetStatus,
          statusReason: reason ?? null,
          archivedAt: targetStatus === 'ARCHIVED' ? new Date() : targetStatus === 'ACTIVE' || targetStatus === 'DRAFT' || targetStatus === 'INACTIVE' ? null : existing.archivedAt,
          updatedBy: auth.userId,
          version: { increment: 1 },
        },
        include: doctorBaseInclude,
      });

      // Suspension / deactivation immediately blocks future unbooked AVAILABLE slots
      if (targetStatus === 'SUSPENDED' || targetStatus === 'INACTIVE' || targetStatus === 'ARCHIVED') {
        await tx.doctorSlot.updateMany({
          where: {
            organizationId: auth.organizationId,
            doctorId,
            status: 'AVAILABLE',
            startAt: { gt: new Date() },
          },
          data: { status: 'UNAVAILABLE', blockReason: `Doctor status changed to ${targetStatus}` },
        });
      }

      await tx.doctorProfileHistory.create({
        data: {
          organizationId: auth.organizationId,
          doctorId,
          version: fresh.version,
          changeType: `STATUS_${targetStatus}`,
          changedFields: { previousStatus: existing.profileStatus, newStatus: targetStatus },
          reason: reason ?? null,
          changedBy: auth.userId,
        },
      });

      const auditAction =
        targetStatus === 'ACTIVE'
          ? 'DOCTOR_PROFILE_ACTIVATED'
          : targetStatus === 'SUSPENDED'
            ? 'DOCTOR_PROFILE_SUSPENDED'
            : targetStatus === 'INACTIVE'
              ? 'DOCTOR_PROFILE_DEACTIVATED'
              : targetStatus === 'ARCHIVED'
                ? 'DOCTOR_PROFILE_ARCHIVED'
                : 'DOCTOR_PROFILE_RESTORED';

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: auditAction,
          entityType: 'DoctorProfile',
          entityId: doctorId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { previousStatus: existing.profileStatus, newStatus: targetStatus, reason: reason ?? null },
        },
        tx,
      );

      if (targetStatus === 'SUSPENDED') {
        await doctorEventsService.publish(
          {
            organizationId: auth.organizationId,
            eventType: 'DOCTOR_PROFILE_SUSPENDED',
            entityType: 'DoctorProfile',
            entityId: doctorId,
            payload: { doctorId, doctorCode: fresh.doctorCode, reason: reason ?? null },
            notifyUserIds: [existing.employee.user.id],
            notificationTitle: 'Doctor Profile Suspended',
            notificationMessage: `Your doctor profile (${fresh.doctorCode}) has been suspended.`,
          },
          tx,
        );
      }

      return fresh;
    });

    return mapDoctorDto(updated);
  }

  public async getHistory(auth: AdminAuthorizationContext, doctorId: string) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_PROFILE_READ', 'READ');
    const exists = await prisma.doctorProfile.findFirst({
      where: { id: doctorId, organizationId: auth.organizationId },
      select: { id: true },
    });
    if (!exists) throw ApiError.notFound('Doctor profile not found', 'DOCTOR_NOT_FOUND');

    return prisma.doctorProfileHistory.findMany({
      where: { doctorId, organizationId: auth.organizationId },
      orderBy: [{ changedAt: 'desc' }, { version: 'desc' }],
    });
  }

  // Qualifications CRUD + verification
  public async addQualification(
    auth: AdminAuthorizationContext,
    doctorId: string,
    input: {
      qualificationName: string;
      degreeType: string;
      specialization?: string;
      university?: string;
      institution?: string;
      country?: string;
      state?: string;
      passingYear?: number;
      registrationReference?: string;
      certificateDocumentId?: string;
      displayOrder?: number;
      isPrimary?: boolean;
    },
    meta: RequestAuditMeta,
  ) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_PROFILE_UPDATE', 'WRITE');
    const doc = await prisma.doctorProfile.findFirst({
      where: { id: doctorId, organizationId: auth.organizationId },
      select: { id: true },
    });
    if (!doc) throw ApiError.notFound('Doctor profile not found', 'DOCTOR_NOT_FOUND');

    return prisma.$transaction(async (tx) => {
      if (input.isPrimary) {
        await tx.doctorQualification.updateMany({
          where: { doctorId, archivedAt: null },
          data: { isPrimary: false },
        });
      }
      const created = await tx.doctorQualification.create({
        data: {
          organizationId: auth.organizationId,
          doctorId,
          qualificationName: input.qualificationName.trim(),
          degreeType: input.degreeType.trim(),
          specialization: input.specialization?.trim() ?? null,
          university: input.university?.trim() ?? null,
          institution: input.institution?.trim() ?? null,
          country: input.country?.trim() ?? null,
          state: input.state?.trim() ?? null,
          passingYear: input.passingYear ?? null,
          registrationReference: input.registrationReference?.trim() ?? null,
          certificateDocumentId: input.certificateDocumentId ?? null,
          displayOrder: input.displayOrder ?? 0,
          isPrimary: input.isPrimary ?? false,
          createdBy: auth.userId,
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'DOCTOR_QUALIFICATION_CREATED',
          entityType: 'DoctorQualification',
          entityId: created.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { doctorId, qualificationName: created.qualificationName },
        },
        tx,
      );
      return created;
    });
  }

  public async listQualifications(auth: AdminAuthorizationContext, doctorId: string) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_PROFILE_READ', 'READ');
    const doc = await prisma.doctorProfile.findFirst({
      where: { id: doctorId, organizationId: auth.organizationId },
      select: { id: true },
    });
    if (!doc) throw ApiError.notFound('Doctor profile not found', 'DOCTOR_NOT_FOUND');
    return prisma.doctorQualification.findMany({
      where: { doctorId, organizationId: auth.organizationId, archivedAt: null },
      orderBy: [{ isPrimary: 'desc' }, { displayOrder: 'asc' }, { passingYear: 'desc' }],
    });
  }

  public async verifyQualification(
    auth: AdminAuthorizationContext,
    doctorId: string,
    qualificationId: string,
    input: { status: 'VERIFIED' | 'REJECTED'; notes?: string },
    meta: RequestAuditMeta,
  ) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_PROFILE_VERIFY', 'WRITE');
    const qual = await prisma.doctorQualification.findFirst({
      where: { id: qualificationId, doctorId, organizationId: auth.organizationId, archivedAt: null },
    });
    if (!qual) throw ApiError.notFound('Qualification not found', 'QUALIFICATION_NOT_FOUND');

    const updated = await prisma.doctorQualification.update({
      where: { id: qualificationId },
      data: {
        verificationStatus: input.status,
        verifiedBy: auth.userId,
        verifiedAt: new Date(),
        verificationNotes: input.notes ?? null,
        updatedBy: auth.userId,
      },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'DOCTOR_QUALIFICATION_VERIFIED',
      entityType: 'DoctorQualification',
      entityId: qualificationId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { doctorId, status: input.status },
    });
    return updated;
  }

  public async archiveQualification(
    auth: AdminAuthorizationContext,
    doctorId: string,
    qualificationId: string,
    meta: RequestAuditMeta,
  ) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_PROFILE_UPDATE', 'WRITE');
    const qual = await prisma.doctorQualification.findFirst({
      where: { id: qualificationId, doctorId, organizationId: auth.organizationId, archivedAt: null },
    });
    if (!qual) throw ApiError.notFound('Qualification not found', 'QUALIFICATION_NOT_FOUND');

    const archived = await prisma.doctorQualification.update({
      where: { id: qualificationId },
      data: { archivedAt: new Date(), updatedBy: auth.userId },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'DOCTOR_QUALIFICATION_DELETED',
      entityType: 'DoctorQualification',
      entityId: qualificationId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { doctorId, softArchived: true },
    });
    return archived;
  }
}

export const doctorProfilesService = new DoctorProfilesService();
