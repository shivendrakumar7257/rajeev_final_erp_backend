import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../../config/database.js';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { ApiError } from '../../../utils/apiError.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { auditService } from '../../audit/audit.service.js';
import { doctorAccessService } from '../doctor-access/doctor-access.service.js';
import {
  buildPagination,
  calculateExperienceYears,
  formatDateOnly,
  isPrismaUniqueError,
  isValidIsoCalendarDate,
  parseIsoDateOnly,
  slugify,
} from '../doctor.constants.js';
import { getAuditMeta, getAuth, getParam, getValidatedBody, getValidatedQuery } from '../doctor.helpers.js';

/**
 * STRICT explicit output allowlist for public Website Hub projection.
 * NEVER exposes personal mobile, personal email, address, Aadhaar, bank details,
 * salary, signature assets, private certificates, or patient data.
 */
function toPublicDoctorProjection(row: {
  slug: string;
  publicDisplayName: string;
  qualificationSummary: string | null;
  experienceYears: number | null;
  publicBiography: string | null;
  languages: string[];
  seoTitle: string | null;
  seoDescription: string | null;
  isFeatured: boolean;
  displayPriority: number;
  doctor: {
    doctorCode: string;
    practiceStartDate: Date | null;
    experienceYearsOverride: number | null;
    isOnlineConsultationEnabled: boolean;
    isOfflineConsultationEnabled: boolean;
    isAcceptingNewPatients: boolean;
    specialisations: Array<{
      isPrimary: boolean;
      specialisation: { name: string; slug: string; websiteVisibility: boolean };
    }>;
    branchAssignments: Array<{
      isPrimaryBranch: boolean;
      onlineBookingEnabled: boolean;
      branch: { branchCode: string; branchName: string; branchAddress: string };
    }>;
  };
}) {
  return {
    slug: row.slug,
    doctorCode: row.doctor.doctorCode,
    displayName: row.publicDisplayName,
    qualifications: row.qualificationSummary,
    experienceYears:
      row.experienceYears ??
      calculateExperienceYears(row.doctor.practiceStartDate, row.doctor.experienceYearsOverride),
    biography: row.publicBiography,
    languages: row.languages,
    specialisations: row.doctor.specialisations
      .filter((s) => s.specialisation.websiteVisibility)
      .map((s) => ({
        name: s.specialisation.name,
        slug: s.specialisation.slug,
        isPrimary: s.isPrimary,
      })),
    branches: row.doctor.branchAssignments.map((b) => ({
      branchCode: b.branch.branchCode,
      branchName: b.branch.branchName,
      address: b.branch.branchAddress,
      onlineBookingEnabled: b.onlineBookingEnabled,
      isPrimary: b.isPrimaryBranch,
    })),
    consultationModes: {
      onlineEnabled: row.doctor.isOnlineConsultationEnabled,
      inClinicEnabled: row.doctor.isOfflineConsultationEnabled,
      acceptingNewPatients: row.doctor.isAcceptingNewPatients,
    },
    seo: { title: row.seoTitle, description: row.seoDescription },
    isFeatured: row.isFeatured,
    displayPriority: row.displayPriority,
  };
}

// Authenticated admin endpoints to configure & publish doctor public profiles
export const doctorPublicProfileAdminRouter = Router();
doctorPublicProfileAdminRouter.use(authenticate, requireOnboardedUser);

doctorPublicProfileAdminRouter.put(
  '/:doctorId/public-profile',
  validate({
    params: z.object({ doctorId: z.string().uuid() }),
    body: z.object({
      slug: z.string().min(2).max(120).optional(),
      publicDisplayName: z.string().min(2).max(160),
      qualificationSummary: z.string().max(240).optional(),
      experienceYears: z.number().int().min(0).max(80).optional(),
      publicBiography: z.string().max(4000).optional(),
      languages: z.array(z.string().max(40)).max(20).optional(),
      seoTitle: z.string().max(120).optional(),
      seoDescription: z.string().max(300).optional(),
      isFeatured: z.boolean().optional(),
      displayPriority: z.number().int().min(0).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const doctorId = getParam(req, 'doctorId');
      const body = getValidatedBody<{
        slug?: string;
        publicDisplayName: string;
        qualificationSummary?: string;
        experienceYears?: number;
        publicBiography?: string;
        languages?: string[];
        seoTitle?: string;
        seoDescription?: string;
        isFeatured?: boolean;
        displayPriority?: number;
      }>(req, res);
      await doctorAccessService.assertCapability(auth, 'DOCTOR_PUBLIC_PROFILE_MANAGE', 'WRITE');
      const doc = await prisma.doctorProfile.findFirst({
        where: { id: doctorId, organizationId: auth.organizationId, archivedAt: null },
      });
      if (!doc) throw ApiError.notFound('Doctor profile not found', 'DOCTOR_NOT_FOUND');

      const slug = slugify(body.slug || body.publicDisplayName);
      try {
        const upserted = await prisma.doctorPublicProfile.upsert({
          where: { doctorId },
          create: {
            organizationId: auth.organizationId,
            doctorId,
            slug,
            publicDisplayName: body.publicDisplayName.trim(),
            qualificationSummary: body.qualificationSummary?.trim() ?? doc.qualificationSummary,
            experienceYears: body.experienceYears ?? null,
            publicBiography: body.publicBiography?.trim() ?? doc.shortBiography,
            languages: body.languages ?? doc.consultationLanguages,
            seoTitle: body.seoTitle?.trim() ?? null,
            seoDescription: body.seoDescription?.trim() ?? null,
            isFeatured: body.isFeatured ?? false,
            displayPriority: body.displayPriority ?? 0,
            publishStatus: 'DRAFT',
            createdBy: auth.userId,
          },
          update: {
            slug,
            publicDisplayName: body.publicDisplayName.trim(),
            qualificationSummary: body.qualificationSummary?.trim() ?? undefined,
            experienceYears: body.experienceYears ?? undefined,
            publicBiography: body.publicBiography?.trim() ?? undefined,
            languages: body.languages ?? undefined,
            seoTitle: body.seoTitle?.trim() ?? undefined,
            seoDescription: body.seoDescription?.trim() ?? undefined,
            isFeatured: body.isFeatured ?? undefined,
            displayPriority: body.displayPriority ?? undefined,
            updatedBy: auth.userId,
          },
        });
        await auditService.record({
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'DOCTOR_PUBLIC_PROFILE_UPDATED',
          entityType: 'DoctorPublicProfile',
          entityId: upserted.id,
          requestId: getAuditMeta(req, res).requestId,
        });
        sendSuccess(res, 200, 'Doctor public profile saved', upserted);
      } catch (err) {
        if (isPrismaUniqueError(err)) {
          throw ApiError.conflict('Public profile slug is already in use', 'PUBLIC_SLUG_DUPLICATE');
        }
        throw err;
      }
    } catch (err) {
      next(err);
    }
  },
);

doctorPublicProfileAdminRouter.post(
  '/:doctorId/public-profile/publish',
  validate({ params: z.object({ doctorId: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const doctorId = getParam(req, 'doctorId');
      await doctorAccessService.assertCapability(auth, 'DOCTOR_PUBLIC_PROFILE_MANAGE', 'WRITE');
      const doc = await prisma.doctorProfile.findFirst({
        where: { id: doctorId, organizationId: auth.organizationId },
        include: { employee: { select: { user: { select: { isActive: true } } } }, publicProfile: true },
      });
      if (!doc || !doc.publicProfile) {
        throw ApiError.notFound('Doctor public profile draft not found', 'PUBLIC_PROFILE_NOT_FOUND');
      }
      if (doc.profileStatus !== 'ACTIVE' || doc.verificationStatus !== 'VERIFIED' || !doc.employee.user.isActive) {
        throw ApiError.conflict(
          'Only ACTIVE, VERIFIED doctors linked to active employees can be published publicly.',
          'DOCTOR_NOT_ELIGIBLE_FOR_PUBLIC',
        );
      }
      const updated = await prisma.doctorPublicProfile.update({
        where: { id: doc.publicProfile.id },
        data: { publishStatus: 'PUBLISHED', publishedAt: new Date(), publishedBy: auth.userId },
      });
      await prisma.doctorProfile.update({ where: { id: doctorId }, data: { isWebsiteVisible: true } });
      await auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'DOCTOR_PUBLIC_PROFILE_PUBLISHED',
        entityType: 'DoctorPublicProfile',
        entityId: updated.id,
        requestId: getAuditMeta(req, res).requestId,
      });
      sendSuccess(res, 200, 'Doctor public profile published', updated);
    } catch (err) {
      next(err);
    }
  },
);

doctorPublicProfileAdminRouter.post(
  '/:doctorId/public-profile/unpublish',
  validate({ params: z.object({ doctorId: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const doctorId = getParam(req, 'doctorId');
      await doctorAccessService.assertCapability(auth, 'DOCTOR_PUBLIC_PROFILE_MANAGE', 'WRITE');
      const prof = await prisma.doctorPublicProfile.findFirst({
        where: { doctorId, organizationId: auth.organizationId },
      });
      if (!prof) throw ApiError.notFound('Doctor public profile not found', 'PUBLIC_PROFILE_NOT_FOUND');
      const updated = await prisma.doctorPublicProfile.update({
        where: { id: prof.id },
        data: { publishStatus: 'UNPUBLISHED' },
      });
      await prisma.doctorProfile.update({ where: { id: doctorId }, data: { isWebsiteVisible: false } });
      await auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'DOCTOR_PUBLIC_PROFILE_UNPUBLISHED',
        entityType: 'DoctorPublicProfile',
        entityId: updated.id,
        requestId: getAuditMeta(req, res).requestId,
      });
      sendSuccess(res, 200, 'Doctor public profile unpublished', updated);
    } catch (err) {
      next(err);
    }
  },
);

// Public Website Hub endpoints (unauthenticated, strict allowlisted responses ONLY)
export const publicDoctorsRouter = Router();

const publicInclude = {
  doctor: {
    select: {
      doctorCode: true,
      practiceStartDate: true,
      experienceYearsOverride: true,
      isOnlineConsultationEnabled: true,
      isOfflineConsultationEnabled: true,
      isAcceptingNewPatients: true,
      specialisations: {
        select: {
          isPrimary: true,
          specialisation: { select: { name: true, slug: true, websiteVisibility: true } },
        },
      },
      branchAssignments: {
        where: { status: 'ACTIVE' as const, onlineBookingEnabled: true },
        select: {
          isPrimaryBranch: true,
          onlineBookingEnabled: true,
          branch: { select: { branchCode: true, branchName: true, branchAddress: true } },
        },
      },
    },
  },
};

publicDoctorsRouter.get(
  '/doctors',
  validate({
    query: z.object({
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(50).default(20),
      featuredOnly: z.coerce.boolean().optional(),
      specialisationSlug: z.string().max(120).optional(),
    }),
  }),
  async (_req, res, next) => {
    try {
      const q = getValidatedQuery<{ page: number; limit: number; featuredOnly?: boolean; specialisationSlug?: string }>(res);
      const where = {
        publishStatus: 'PUBLISHED' as const,
        ...(q.featuredOnly ? { isFeatured: true } : {}),
        doctor: {
          profileStatus: 'ACTIVE' as const,
          verificationStatus: 'VERIFIED' as const,
          isWebsiteVisible: true,
          archivedAt: null,
          employee: { user: { isActive: true } },
          ...(q.specialisationSlug
            ? {
                specialisations: {
                  some: {
                    specialisation: { slug: q.specialisationSlug, websiteVisibility: true },
                  },
                },
              }
            : {}),
        },
      };
      const [total, rows] = await Promise.all([
        prisma.doctorPublicProfile.count({ where }),
        prisma.doctorPublicProfile.findMany({
          where,
          include: publicInclude,
          orderBy: [{ isFeatured: 'desc' }, { displayPriority: 'asc' }, { publicDisplayName: 'asc' }],
          skip: (q.page - 1) * q.limit,
          take: q.limit,
        }),
      ]);
      sendSuccess(res, 200, 'Public doctors fetched', {
        doctors: rows.map(toPublicDoctorProjection),
        pagination: buildPagination(q.page, q.limit, total),
      });
    } catch (err) {
      next(err);
    }
  },
);

publicDoctorsRouter.get(
  '/doctors/:slug',
  validate({ params: z.object({ slug: z.string().min(2).max(120) }) }),
  async (req, res, next) => {
    try {
      const row = await prisma.doctorPublicProfile.findFirst({
        where: {
          slug: getParam(req, 'slug'),
          publishStatus: 'PUBLISHED',
          doctor: {
            profileStatus: 'ACTIVE',
            verificationStatus: 'VERIFIED',
            isWebsiteVisible: true,
            archivedAt: null,
            employee: { user: { isActive: true } },
          },
        },
        include: publicInclude,
      });
      if (!row) throw ApiError.notFound('Doctor profile not found', 'DOCTOR_NOT_FOUND');
      sendSuccess(res, 200, 'Public doctor profile fetched', toPublicDoctorProjection(row));
    } catch (err) {
      next(err);
    }
  },
);

publicDoctorsRouter.get(
  '/doctors/:slug/availability',
  validate({
    params: z.object({ slug: z.string().min(2).max(120) }),
    query: z.object({
      date: z.string().refine((v) => isValidIsoCalendarDate(v), 'Invalid YYYY-MM-DD date'),
      branchCode: z.string().max(40).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const q = getValidatedQuery<{ date: string; branchCode?: string }>(res);
      const row = await prisma.doctorPublicProfile.findFirst({
        where: {
          slug: getParam(req, 'slug'),
          publishStatus: 'PUBLISHED',
          doctor: {
            profileStatus: 'ACTIVE',
            verificationStatus: 'VERIFIED',
            isWebsiteVisible: true,
            archivedAt: null,
            employee: { user: { isActive: true } },
          },
        },
        select: { doctorId: true, organizationId: true, slug: true },
      });
      if (!row) throw ApiError.notFound('Doctor profile not found', 'DOCTOR_NOT_FOUND');

      const slots = await prisma.doctorSlot.findMany({
        where: {
          organizationId: row.organizationId,
          doctorId: row.doctorId,
          businessDate: parseIsoDateOnly(q.date),
          status: 'AVAILABLE',
          startAt: { gt: new Date() },
          ...(q.branchCode ? { branch: { branchCode: q.branchCode } } : {}),
        },
        select: {
          id: true,
          businessDate: true,
          startAt: true,
          endAt: true,
          timezone: true,
          consultationMode: true,
          branch: { select: { branchCode: true, branchName: true } },
        },
        orderBy: { startAt: 'asc' },
        take: 100,
      });

      sendSuccess(res, 200, 'Public available slots fetched', {
        slug: row.slug,
        date: q.date,
        slots: slots.map((s) => ({
          slotId: s.id,
          date: formatDateOnly(s.businessDate),
          startAt: s.startAt.toISOString(),
          endAt: s.endAt.toISOString(),
          timezone: s.timezone,
          consultationMode: s.consultationMode,
          branch: s.branch,
        })),
      });
    } catch (err) {
      next(err);
    }
  },
);
