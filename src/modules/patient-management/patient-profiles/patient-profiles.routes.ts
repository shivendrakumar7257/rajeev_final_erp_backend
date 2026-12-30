import type { PatientStatus } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../../config/database.js';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { ApiError } from '../../../utils/apiError.js';
import { decryptIdentityDocument, encryptIdentityDocument } from '../../../utils/encryption.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { auditService } from '../../audit/audit.service.js';
import { patientAccessService } from '../patient-access/patient-access.service.js';
import {
  buildPatientPhotoStorageKey,
  cleanupTempFile,
  patientFileUploadMiddleware,
  readDecryptedPrivateFile,
  storeEncryptedPrivateFile,
  validatePatientUploadedFile,
  validateWithPatientFileCleanup,
} from '../patient-documents/patient-upload.js';
import { patientEventsService } from '../patient-notifications/patient-events.service.js';
import {
  ALLOWED_PATIENT_STATUS_TRANSITIONS,
  buildPagination,
  composePatientDisplayName,
  hmacBlindIndex,
  isValidIsoCalendarDate,
  maskEmail,
  maskIdentifierValue,
  maskPhoneNumber,
  normalizeEmail,
  normalizePersonName,
  normalizePhoneNumber,
  parseIsoDateOnly,
} from '../patient.constants.js';
import {
  getAuditMeta,
  getAuth,
  getParam,
  getPatientIdentifierHmacSecret,
  getValidatedBody,
  getValidatedQuery,
} from '../patient.helpers.js';
import {
  formatPatientResponse,
  patientRegistrationService,
} from '../patient-registration/patient-registration.service.js';

const isoDate = z.string().refine((v) => isValidIsoCalendarDate(v), 'Invalid YYYY-MM-DD date');
const genderEnum = z.enum(['MALE', 'FEMALE', 'OTHER', 'PREFER_NOT_TO_SAY', 'UNKNOWN']);
const bloodGroupEnum = z.enum(['A_POS', 'A_NEG', 'B_POS', 'B_NEG', 'AB_POS', 'AB_NEG', 'O_POS', 'O_NEG', 'UNKNOWN']);
const maritalEnum = z.enum(['SINGLE', 'MARRIED', 'DIVORCED', 'WIDOWED', 'SEPARATED', 'OTHER', 'UNKNOWN']);
const sourceEnum = z.enum(['RECEPTION', 'WALK_IN', 'WEBSITE', 'PATIENT_PORTAL', 'PHONE_CALL', 'WHATSAPP', 'REFERRAL', 'ADMIN', 'IMPORT', 'OTHER']);
const regTypeEnum = z.enum(['QUICK', 'FULL', 'WALK_IN', 'PROVISIONAL', 'EMERGENCY', 'ONLINE', 'DEPENDENT', 'IMPORT']);
const commChannelEnum = z.enum(['WHATSAPP', 'SMS', 'PHONE_CALL', 'EMAIL', 'NONE']);
const statusEnum = z.enum(['PROVISIONAL', 'ACTIVE', 'INACTIVE', 'ARCHIVED', 'MERGED', 'DECEASED']);

const addressInputSchema = z.object({
  addressType: z.enum(['CURRENT', 'PERMANENT', 'HOME', 'OFFICE', 'OTHER']).optional(),
  addressLine1: z.string().trim().min(2).max(250),
  addressLine2: z.string().trim().max(250).optional(),
  landmark: z.string().trim().max(150).optional(),
  village: z.string().trim().max(120).optional(),
  city: z.string().trim().min(1).max(120),
  district: z.string().trim().max(120).optional(),
  state: z.string().trim().min(1).max(120),
  country: z.string().trim().min(2).max(100).optional(),
  postalCode: z.string().trim().min(3).max(16),
});

const emergencyContactInputSchema = z.object({
  name: z.string().trim().min(1).max(150),
  relationship: z.string().trim().min(1).max(80),
  mobile: z.string().trim().min(7).max(20),
  alternateMobile: z.string().trim().min(7).max(20).optional(),
  email: z.string().trim().email().optional(),
  address: z.string().trim().max(500).optional(),
  remarks: z.string().trim().max(500).optional(),
});

const registerSchema = z
  .object({
    registrationBranchId: z.string().uuid(),
    registrationSource: sourceEnum.optional(),
    registrationType: regTypeEnum.optional(),
    registrationDate: isoDate.optional(),
    title: z.string().trim().max(20).optional(),
    firstName: z.string().trim().min(1).max(100),
    middleName: z.string().trim().max(100).optional(),
    lastName: z.string().trim().max(100).optional(),
    dateOfBirth: isoDate.nullable().optional(),
    approximateAge: z.number().int().min(0).max(150).nullable().optional(),
    gender: genderEnum.optional(),
    bloodGroup: bloodGroupEnum.optional(),
    maritalStatus: maritalEnum.optional(),
    occupation: z.string().trim().max(120).optional(),
    preferredLanguage: z.string().trim().max(60).optional(),
    nationality: z.string().trim().max(60).optional(),
    mobileNumber: z.string().trim().min(7).max(20).nullable().optional(),
    alternateMobileNumber: z.string().trim().min(7).max(20).nullable().optional(),
    whatsappNumber: z.string().trim().min(7).max(20).nullable().optional(),
    email: z.string().trim().email().nullable().optional(),
    preferredCommunicationChannel: commChannelEnum.optional(),
    communicationPreferences: z.record(z.string(), z.unknown()).optional(),
    referralSource: z.string().trim().max(120).optional(),
    referredBy: z.string().trim().max(150).optional(),
    sourceReference: z.string().trim().max(150).optional(),
    websiteIdentifier: z.string().trim().max(150).optional(),
    importReference: z.string().trim().max(150).optional(),
    externalPatientId: z.string().trim().max(150).optional(),
    idempotencyKey: z.string().trim().min(8).max(128).optional(),
    duplicateOverrideReason: z.string().trim().min(5).max(500).optional(),
    address: addressInputSchema.optional(),
    emergencyContact: emergencyContactInputSchema.optional(),
  })
  .refine(
    (d) => !(d.dateOfBirth && d.approximateAge !== undefined && d.approximateAge !== null),
    'Provide either dateOfBirth or approximateAge, not both',
  );

export const patientProfilesRouter = Router();
patientProfilesRouter.use(authenticate, requireOnboardedUser);

// Full registration
patientProfilesRouter.post('/', validate({ body: registerSchema }), async (req, res, next) => {
  try {
    const auth = getAuth(req);
    const body = getValidatedBody<z.infer<typeof registerSchema>>(req, res);
    const result = await patientRegistrationService.registerPatient(auth, body, getAuditMeta(req, res));
    sendSuccess(
      res,
      result.idempotentReplay ? 200 : 201,
      result.idempotentReplay ? 'Existing patient returned (idempotent replay)' : 'Patient registered successfully',
      result,
    );
  } catch (err) {
    next(err);
  }
});

// Quick / walk-in registration (minimal required fields, no email/mobile forced)
patientProfilesRouter.post(
  '/quick-register',
  validate({
    body: z.object({
      registrationBranchId: z.string().uuid(),
      registrationSource: sourceEnum.optional(),
      firstName: z.string().trim().min(1).max(100),
      lastName: z.string().trim().max(100).optional(),
      mobileNumber: z.string().trim().min(7).max(20).nullable().optional(),
      dateOfBirth: isoDate.nullable().optional(),
      approximateAge: z.number().int().min(0).max(150).nullable().optional(),
      gender: genderEnum.optional(),
      idempotencyKey: z.string().trim().min(8).max(128).optional(),
      duplicateOverrideReason: z.string().trim().min(5).max(500).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const body = getValidatedBody<Record<string, unknown>>(req, res);
      const result = await patientRegistrationService.registerPatient(
        auth,
        {
          ...(body as unknown as z.infer<typeof registerSchema>),
          registrationType: 'QUICK',
          registrationSource: (body.registrationSource as z.infer<typeof sourceEnum>) ?? 'WALK_IN',
        },
        getAuditMeta(req, res),
      );
      sendSuccess(
        res,
        result.idempotentReplay ? 200 : 201,
        result.idempotentReplay ? 'Existing patient returned (idempotent replay)' : 'Patient quick-registered successfully',
        result,
      );
    } catch (err) {
      next(err);
    }
  },
);

// Shared directory/search handler
async function handleDirectoryList(
  req: Parameters<Parameters<typeof patientProfilesRouter.get>[1]>[0],
  res: Parameters<Parameters<typeof patientProfilesRouter.get>[1]>[1],
) {
  const auth = getAuth(req);
  const q = getValidatedQuery<{
    page: number;
    limit: number;
    search?: string;
    uhid?: string;
    mobile?: string;
    email?: string;
    branchId?: string;
    status?: PatientStatus;
    source?: string;
    gender?: string;
    verificationStatus?: string;
    fromDate?: string;
    toDate?: string;
    crossBranch?: string;
    sortBy?: 'registeredAt' | 'displayName' | 'uhid';
    sortOrder?: 'asc' | 'desc';
  }>(res);

  const config = await patientAccessService.requireConfiguration(auth.organizationId);
  const canSearchOrg = await patientAccessService.hasCapability(
    auth.userId,
    'PATIENT_SEARCH',
    'READ',
  );
  const { branchIds } = await patientAccessService.getAccessibleBranchIds(
    auth,
    'PATIENT_SEARCH',
    'READ',
  );

  if (!canSearchOrg && branchIds.length === 0) {
    throw ApiError.forbidden('Missing PATIENT_SEARCH READ permission', 'PATIENT_FORBIDDEN');
  }

  const canSeeSensitive = await patientAccessService.hasCapability(
    auth.userId,
    'PATIENT_SENSITIVE_DATA_READ',
    'READ',
  );

  // Privacy-preserving cross-branch lookup: requires explicit crossBranch=true + exact UHID or mobile
  const isCrossBranchExactLookup =
    q.crossBranch === 'true' && Boolean(q.uhid?.trim() || q.mobile?.trim());

  const where: Record<string, unknown> = {
    organizationId: auth.organizationId,
    ...(q.status ? { patientStatus: q.status } : { patientStatus: { not: 'MERGED' } }),
    ...(q.source ? { registrationSource: q.source } : {}),
    ...(q.gender ? { gender: q.gender } : {}),
    ...(q.verificationStatus ? { verificationStatus: q.verificationStatus } : {}),
  };

  if (q.fromDate || q.toDate) {
    where.registrationDate = {
      ...(q.fromDate ? { gte: parseIsoDateOnly(q.fromDate) } : {}),
      ...(q.toDate ? { lte: parseIsoDateOnly(q.toDate) } : {}),
    };
  }

  if (!isCrossBranchExactLookup) {
    if (q.branchId) {
      if (!branchIds.includes(q.branchId)) {
        throw ApiError.forbidden('You do not have search access to this branch', 'PATIENT_FORBIDDEN');
      }
      where.OR = [
        { registrationBranchId: q.branchId },
        { branchRelationships: { some: { branchId: q.branchId, status: 'ACTIVE' } } },
      ];
    } else if (branchIds.length > 0) {
      where.OR = [
        { registrationBranchId: { in: branchIds } },
        { branchRelationships: { some: { branchId: { in: branchIds }, status: 'ACTIVE' } } },
      ];
    }
  }

  const andFilters: Array<Record<string, unknown>> = [];
  if (q.uhid?.trim()) {
    andFilters.push({ uhid: q.uhid.trim().toUpperCase() });
  }
  if (q.mobile?.trim()) {
    const nm = normalizePhoneNumber(q.mobile);
    andFilters.push({ normalizedMobileNumber: nm ?? q.mobile.trim() });
  }
  if (q.email?.trim()) {
    andFilters.push({ normalizedEmail: normalizeEmail(q.email) });
  }
  if (q.search?.trim()) {
    const term = q.search.trim();
    const normTerm = normalizePersonName(term);
    const normPhone = normalizePhoneNumber(term);
    andFilters.push({
      OR: [
        { uhid: { contains: term.toUpperCase() } },
        ...(normTerm ? [{ normalizedName: { contains: normTerm } }] : []),
        ...(normPhone ? [{ normalizedMobileNumber: normPhone }] : []),
        { normalizedEmail: term.toLowerCase() },
      ],
    });
  }
  if (andFilters.length > 0) {
    where.AND = andFilters;
  }

  const sortBy = q.sortBy ?? 'registeredAt';
  const sortOrder = q.sortOrder ?? 'desc';

  const [total, rows] = await Promise.all([
    prisma.patient.count({ where }),
    prisma.patient.findMany({
      where,
      select: {
        id: true,
        uhid: true,
        displayName: true,
        firstName: true,
        lastName: true,
        gender: true,
        dateOfBirth: true,
        approximateAge: true,
        ageRecordedAt: true,
        bloodGroup: true,
        mobileNumber: true,
        alternateMobileNumber: true,
        whatsappNumber: true,
        email: true,
        registrationSource: true,
        registrationType: true,
        registrationDate: true,
        registrationBranchId: true,
        registrationBranch: { select: { id: true, branchCode: true, branchName: true } },
        patientStatus: true,
        verificationStatus: true,
        createdAt: true,
      },
      orderBy: { [sortBy]: sortOrder },
      skip: (q.page - 1) * q.limit,
      take: q.limit,
    }),
  ]);

  const items = rows.map((p) => {
    const formatted = formatPatientResponse(p, {
      maskContacts: !canSeeSensitive || isCrossBranchExactLookup,
      minorAgeThreshold: config.minorAgeThreshold,
    });
    return {
      id: formatted.id,
      uhid: formatted.uhid,
      displayName: formatted.displayName,
      calculatedAge: formatted.calculatedAge,
      isAgeApproximate: formatted.isAgeApproximate,
      isMinor: formatted.isMinor,
      gender: formatted.gender,
      bloodGroup: isCrossBranchExactLookup ? undefined : formatted.bloodGroup,
      maskedMobile: maskPhoneNumber(p.mobileNumber),
      maskedEmail: maskEmail(p.email),
      mobileNumber: formatted.mobileNumber,
      email: formatted.email,
      registrationBranch: p.registrationBranch,
      registrationSource: p.registrationSource,
      registrationDate: formatted.registrationDate,
      patientStatus: p.patientStatus,
      verificationStatus: p.verificationStatus,
      crossBranchSummary: isCrossBranchExactLookup || undefined,
    };
  });

  sendSuccess(res, 200, 'Patients fetched successfully', {
    patients: items,
    pagination: buildPagination(q.page, q.limit, total),
  });
}

const directoryQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(120).optional(),
  uhid: z.string().trim().max(40).optional(),
  mobile: z.string().trim().max(25).optional(),
  email: z.string().trim().max(120).optional(),
  branchId: z.string().uuid().optional(),
  status: statusEnum.optional(),
  source: sourceEnum.optional(),
  gender: genderEnum.optional(),
  verificationStatus: z.enum(['UNVERIFIED', 'PARTIALLY_VERIFIED', 'VERIFIED', 'REJECTED']).optional(),
  fromDate: isoDate.optional(),
  toDate: isoDate.optional(),
  crossBranch: z.enum(['true', 'false']).optional(),
  sortBy: z.enum(['registeredAt', 'displayName', 'uhid']).optional(),
  sortOrder: z.enum(['asc', 'desc']).optional(),
});

patientProfilesRouter.get('/', validate({ query: directoryQuerySchema }), async (req, res, next) => {
  try {
    await handleDirectoryList(req, res);
  } catch (err) {
    next(err);
  }
});

patientProfilesRouter.get('/search', validate({ query: directoryQuerySchema }), async (req, res, next) => {
  try {
    await handleDirectoryList(req, res);
  } catch (err) {
    next(err);
  }
});

// Lookup by UHID (resolves merged alias safely!)
patientProfilesRouter.get(
  '/by-uhid/:uhid',
  validate({ params: z.object({ uhid: z.string().trim().min(3).max(40) }) }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const uhid = getParam(req, 'uhid').trim().toUpperCase();
      const config = await patientAccessService.requireConfiguration(auth.organizationId);
      await patientAccessService.assertCapability(auth, 'PATIENT_SEARCH', 'READ');

      let resolvedPatient = await prisma.patient.findUnique({
        where: { organizationId_uhid: { organizationId: auth.organizationId, uhid } },
        include: {
          registrationBranch: { select: { id: true, branchCode: true, branchName: true } },
          branchRelationships: {
            where: { status: 'ACTIVE' },
            include: { branch: { select: { id: true, branchCode: true, branchName: true } } },
          },
        },
      });
      let resolvedFromAlias: string | null = null;

      if (!resolvedPatient) {
        const alias = await prisma.patientAlias.findUnique({
          where: { organizationId_oldUhid: { organizationId: auth.organizationId, oldUhid: uhid } },
        });
        if (alias) {
          resolvedFromAlias = uhid;
          resolvedPatient = await prisma.patient.findFirst({
            where: { id: alias.canonicalPatientId, organizationId: auth.organizationId },
            include: {
              registrationBranch: { select: { id: true, branchCode: true, branchName: true } },
              branchRelationships: {
                where: { status: 'ACTIVE' },
                include: { branch: { select: { id: true, branchCode: true, branchName: true } } },
              },
            },
          });
        }
      } else if (resolvedPatient.patientStatus === 'MERGED' && resolvedPatient.canonicalPatientId) {
        resolvedFromAlias = resolvedPatient.uhid;
        resolvedPatient = await prisma.patient.findFirst({
          where: { id: resolvedPatient.canonicalPatientId, organizationId: auth.organizationId },
          include: {
            registrationBranch: { select: { id: true, branchCode: true, branchName: true } },
            branchRelationships: {
              where: { status: 'ACTIVE' },
              include: { branch: { select: { id: true, branchCode: true, branchName: true } } },
            },
          },
        });
      }

      if (!resolvedPatient) {
        throw ApiError.notFound('Patient not found for UHID', 'PATIENT_NOT_FOUND');
      }

      const canSeeSensitive = await patientAccessService.hasCapability(
        auth.userId,
        'PATIENT_SENSITIVE_DATA_READ',
        'READ',
      );
      const formatted = formatPatientResponse(resolvedPatient, {
        maskContacts: !canSeeSensitive,
        minorAgeThreshold: config.minorAgeThreshold,
      });

      sendSuccess(res, 200, 'Patient located by UHID', {
        ...formatted,
        resolvedFromMergedUhid: resolvedFromAlias,
      });
    } catch (err) {
      next(err);
    }
  },
);

// Get patient details (branch-scoped, alias-aware, sensitive-contact gated)
patientProfilesRouter.get(
  '/:patientId',
  validate({ params: z.object({ patientId: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      const config = await patientAccessService.requireConfiguration(auth.organizationId);
      const patient = await patientAccessService.assertPatientBranchAccess(
        auth,
        patientId,
        'PATIENT_READ',
        'READ',
      );

      const canSeeSensitive = await patientAccessService.hasCapability(
        auth.userId,
        'PATIENT_SENSITIVE_DATA_READ',
        'READ',
      );

      const detail = await prisma.patient.findUniqueOrThrow({
        where: { id: patient.id },
        include: {
          registrationBranch: { select: { id: true, branchCode: true, branchName: true } },
          branchRelationships: {
            where: { status: 'ACTIVE' },
            include: { branch: { select: { id: true, branchCode: true, branchName: true } } },
          },
          identifiers: {
            where: { archivedAt: null },
            select: {
              id: true,
              identifierType: true,
              maskedValue: true,
              issuingAuthority: true,
              isPrimary: true,
              verificationStatus: true,
              verifiedAt: true,
            },
          },
          statusHistory: { orderBy: { changedAt: 'desc' }, take: 20 },
        },
      });

      sendSuccess(
        res,
        200,
        'Patient profile fetched',
        formatPatientResponse(detail, {
          maskContacts: !canSeeSensitive,
          minorAgeThreshold: config.minorAgeThreshold,
        }),
      );
    } catch (err) {
      next(err);
    }
  },
);

// Update patient demographics (optimistic locking with expectedVersion)
patientProfilesRouter.patch(
  '/:patientId',
  validate({
    params: z.object({ patientId: z.string().uuid() }),
    body: z.object({
      expectedVersion: z.number().int().min(1),
      title: z.string().trim().max(20).nullable().optional(),
      firstName: z.string().trim().min(1).max(100).optional(),
      middleName: z.string().trim().max(100).nullable().optional(),
      lastName: z.string().trim().max(100).nullable().optional(),
      dateOfBirth: isoDate.nullable().optional(),
      approximateAge: z.number().int().min(0).max(150).nullable().optional(),
      gender: genderEnum.optional(),
      bloodGroup: bloodGroupEnum.optional(),
      maritalStatus: maritalEnum.optional(),
      occupation: z.string().trim().max(120).nullable().optional(),
      preferredLanguage: z.string().trim().max(60).nullable().optional(),
      nationality: z.string().trim().max(60).nullable().optional(),
      preferredCommunicationChannel: commChannelEnum.optional(),
      communicationPreferences: z.record(z.string(), z.unknown()).optional(),
      referralSource: z.string().trim().max(120).nullable().optional(),
      referredBy: z.string().trim().max(150).nullable().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      const body = getValidatedBody<Record<string, unknown>>(req, res);
      const meta = getAuditMeta(req, res);
      const config = await patientAccessService.requireConfiguration(auth.organizationId);
      const existing = await patientAccessService.assertPatientBranchAccess(
        auth,
        patientId,
        'PATIENT_UPDATE',
        'WRITE',
      );

      if (existing.patientStatus === 'MERGED') {
        throw ApiError.conflict(
          'Merged patient records are read-only aliases. Update the canonical record instead.',
          'PATIENT_MERGED_READ_ONLY',
        );
      }

      const nextFirst = (body.firstName as string | undefined) ?? existing.firstName;
      const nextMiddle = body.middleName !== undefined ? (body.middleName as string | null) : existing.middleName;
      const nextLast = body.lastName !== undefined ? (body.lastName as string | null) : existing.lastName;
      const nextTitle = body.title !== undefined ? (body.title as string | null) : existing.title;
      const displayName = composePatientDisplayName({
        title: nextTitle,
        firstName: nextFirst,
        middleName: nextMiddle,
        lastName: nextLast,
      });

      const updated = await prisma.$transaction(async (tx) => {
        const resUpdate = await tx.patient.updateMany({
          where: { id: patientId, version: body.expectedVersion as number },
          data: {
            title: nextTitle,
            firstName: nextFirst,
            middleName: nextMiddle,
            lastName: nextLast,
            displayName,
            normalizedName: normalizePersonName(displayName),
            ...(body.dateOfBirth !== undefined
              ? {
                  dateOfBirth: body.dateOfBirth ? parseIsoDateOnly(body.dateOfBirth as string) : null,
                  ...(body.dateOfBirth ? { approximateAge: null, ageRecordedAt: null } : {}),
                }
              : {}),
            ...(body.approximateAge !== undefined
              ? {
                  approximateAge: body.approximateAge as number | null,
                  ageRecordedAt: body.approximateAge !== null ? new Date() : null,
                }
              : {}),
            ...(body.gender !== undefined ? { gender: body.gender as never } : {}),
            ...(body.bloodGroup !== undefined ? { bloodGroup: body.bloodGroup as never } : {}),
            ...(body.maritalStatus !== undefined ? { maritalStatus: body.maritalStatus as never } : {}),
            ...(body.occupation !== undefined ? { occupation: body.occupation as string | null } : {}),
            ...(body.preferredLanguage !== undefined ? { preferredLanguage: body.preferredLanguage as string | null } : {}),
            ...(body.nationality !== undefined ? { nationality: body.nationality as string | null } : {}),
            ...(body.preferredCommunicationChannel !== undefined
              ? { preferredCommunicationChannel: body.preferredCommunicationChannel as never }
              : {}),
            ...(body.communicationPreferences !== undefined
              ? { communicationPreferences: body.communicationPreferences as never }
              : {}),
            ...(body.referralSource !== undefined ? { referralSource: body.referralSource as string | null } : {}),
            ...(body.referredBy !== undefined ? { referredBy: body.referredBy as string | null } : {}),
            updatedBy: auth.userId,
            version: { increment: 1 },
          },
        });
        if (resUpdate.count === 0) {
          throw ApiError.conflict(
            'Patient record was modified concurrently. Refresh and retry.',
            'OPTIMISTIC_LOCK_CONFLICT',
          );
        }

        const fresh = await tx.patient.findUniqueOrThrow({ where: { id: patientId } });
        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'PATIENT_UPDATED',
            entityType: 'Patient',
            entityId: patientId,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { version: fresh.version, changedFields: Object.keys(body).filter((k) => k !== 'expectedVersion') },
          },
          tx,
        );
        await patientEventsService.publish(
          {
            organizationId: auth.organizationId,
            eventType: 'PATIENT_PROFILE_UPDATED',
            entityType: 'Patient',
            entityId: patientId,
            payload: { patientId, uhid: fresh.uhid, version: fresh.version },
          },
          tx,
        );
        return fresh;
      });

      sendSuccess(res, 200, 'Patient updated successfully', formatPatientResponse(updated, {
        minorAgeThreshold: config.minorAgeThreshold,
      }));
    } catch (err) {
      next(err);
    }
  },
);

// Complete provisional/emergency registration
patientProfilesRouter.post(
  '/:patientId/complete-registration',
  validate({
    params: z.object({ patientId: z.string().uuid() }),
    body: z.object({
      expectedVersion: z.number().int().min(1).optional(),
      dateOfBirth: isoDate.optional(),
      approximateAge: z.number().int().min(0).max(150).optional(),
      gender: genderEnum.optional(),
      bloodGroup: bloodGroupEnum.optional(),
      reason: z.string().trim().max(300).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      const body = getValidatedBody<Record<string, unknown>>(req, res);
      const meta = getAuditMeta(req, res);
      const existing = await patientAccessService.assertPatientBranchAccess(
        auth,
        patientId,
        'PATIENT_UPDATE',
        'WRITE',
      );
      if (existing.patientStatus !== 'PROVISIONAL') {
        throw ApiError.conflict(
          `Only PROVISIONAL patients can be completed (current status: ${existing.patientStatus})`,
          'INVALID_STATUS_TRANSITION',
        );
      }

      const updated = await prisma.$transaction(async (tx) => {
        const fresh = await tx.patient.update({
          where: { id: patientId },
          data: {
            patientStatus: 'ACTIVE',
            ...(body.dateOfBirth ? { dateOfBirth: parseIsoDateOnly(body.dateOfBirth as string) } : {}),
            ...(body.approximateAge !== undefined ? { approximateAge: body.approximateAge as number, ageRecordedAt: new Date() } : {}),
            ...(body.gender ? { gender: body.gender as never } : {}),
            ...(body.bloodGroup ? { bloodGroup: body.bloodGroup as never } : {}),
            updatedBy: auth.userId,
            version: { increment: 1 },
          },
        });
        await tx.patientStatusHistory.create({
          data: {
            organizationId: auth.organizationId,
            patientId,
            previousStatus: 'PROVISIONAL',
            newStatus: 'ACTIVE',
            reason: (body.reason as string | undefined) ?? 'Registration completed',
            changedBy: auth.userId,
          },
        });
        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'PATIENT_REGISTRATION_COMPLETED',
            entityType: 'Patient',
            entityId: patientId,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { uhid: fresh.uhid },
          },
          tx,
        );
        await patientEventsService.publish(
          {
            organizationId: auth.organizationId,
            eventType: 'PATIENT_REGISTRATION_COMPLETED',
            entityType: 'Patient',
            entityId: patientId,
            eventKey: `PATIENT_REG_COMPLETED:${patientId}`,
            payload: { patientId, uhid: fresh.uhid },
          },
          tx,
        );
        return fresh;
      });
      sendSuccess(res, 200, 'Provisional registration completed', formatPatientResponse(updated));
    } catch (err) {
      next(err);
    }
  },
);

// Archive / Restore / Status change
patientProfilesRouter.post(
  '/:patientId/archive',
  validate({
    params: z.object({ patientId: z.string().uuid() }),
    body: z.object({ reason: z.string().trim().min(3).max(500) }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      const body = getValidatedBody<{ reason: string }>(req, res);
      const meta = getAuditMeta(req, res);
      const existing = await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_ARCHIVE', 'WRITE');
      if (!ALLOWED_PATIENT_STATUS_TRANSITIONS[existing.patientStatus].has('ARCHIVED')) {
        throw ApiError.conflict(`Cannot archive patient in status ${existing.patientStatus}`, 'INVALID_STATUS_TRANSITION');
      }
      const updated = await prisma.$transaction(async (tx) => {
        const fresh = await tx.patient.update({
          where: { id: patientId },
          data: { patientStatus: 'ARCHIVED', archivedAt: new Date(), updatedBy: auth.userId, version: { increment: 1 } },
        });
        await tx.patientStatusHistory.create({
          data: { organizationId: auth.organizationId, patientId, previousStatus: existing.patientStatus, newStatus: 'ARCHIVED', reason: body.reason, changedBy: auth.userId },
        });
        await auditService.record({ organizationId: auth.organizationId, actorId: auth.userId, action: 'PATIENT_ARCHIVED', entityType: 'Patient', entityId: patientId, requestId: meta.requestId, metadata: { reason: body.reason } }, tx);
        return fresh;
      });
      sendSuccess(res, 200, 'Patient archived (records preserved)', formatPatientResponse(updated));
    } catch (err) {
      next(err);
    }
  },
);

patientProfilesRouter.post(
  '/:patientId/restore',
  validate({
    params: z.object({ patientId: z.string().uuid() }),
    body: z.object({ reason: z.string().trim().min(3).max(500) }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      const body = getValidatedBody<{ reason: string }>(req, res);
      const meta = getAuditMeta(req, res);
      const existing = await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_RESTORE', 'WRITE');
      if (existing.patientStatus !== 'ARCHIVED') {
        throw ApiError.conflict(`Only ARCHIVED patients can be restored (current status: ${existing.patientStatus})`, 'INVALID_STATUS_TRANSITION');
      }
      const updated = await prisma.$transaction(async (tx) => {
        const fresh = await tx.patient.update({
          where: { id: patientId },
          data: { patientStatus: 'ACTIVE', archivedAt: null, updatedBy: auth.userId, version: { increment: 1 } },
        });
        await tx.patientStatusHistory.create({
          data: { organizationId: auth.organizationId, patientId, previousStatus: 'ARCHIVED', newStatus: 'ACTIVE', reason: body.reason, changedBy: auth.userId },
        });
        await auditService.record({ organizationId: auth.organizationId, actorId: auth.userId, action: 'PATIENT_RESTORED', entityType: 'Patient', entityId: patientId, requestId: meta.requestId, metadata: { reason: body.reason } }, tx);
        return fresh;
      });
      sendSuccess(res, 200, 'Patient restored to ACTIVE status', formatPatientResponse(updated));
    } catch (err) {
      next(err);
    }
  },
);

patientProfilesRouter.post(
  '/:patientId/status',
  validate({
    params: z.object({ patientId: z.string().uuid() }),
    body: z.object({
      status: z.enum(['ACTIVE', 'INACTIVE', 'DECEASED']),
      reason: z.string().trim().min(5).max(500),
      deceasedAt: isoDate.optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      const body = getValidatedBody<{ status: 'ACTIVE' | 'INACTIVE' | 'DECEASED'; reason: string; deceasedAt?: string }>(req, res);
      const meta = getAuditMeta(req, res);
      const existing = await patientAccessService.assertPatientBranchAccess(
        auth,
        patientId,
        body.status === 'DECEASED' ? 'PATIENT_ARCHIVE' : 'PATIENT_UPDATE',
        'WRITE',
      );
      if (!ALLOWED_PATIENT_STATUS_TRANSITIONS[existing.patientStatus].has(body.status)) {
        throw ApiError.conflict(`Invalid status transition from ${existing.patientStatus} to ${body.status}`, 'INVALID_STATUS_TRANSITION');
      }
      const updated = await prisma.$transaction(async (tx) => {
        const fresh = await tx.patient.update({
          where: { id: patientId },
          data: {
            patientStatus: body.status,
            ...(body.status === 'DECEASED' ? { deceasedAt: body.deceasedAt ? parseIsoDateOnly(body.deceasedAt) : new Date() } : {}),
            ...(body.status === 'ACTIVE' && existing.patientStatus === 'DECEASED' ? { deceasedAt: null } : {}),
            updatedBy: auth.userId,
            version: { increment: 1 },
          },
        });
        await tx.patientStatusHistory.create({
          data: { organizationId: auth.organizationId, patientId, previousStatus: existing.patientStatus, newStatus: body.status, reason: body.reason, changedBy: auth.userId },
        });
        await auditService.record({ organizationId: auth.organizationId, actorId: auth.userId, action: 'PATIENT_STATUS_CHANGED', entityType: 'Patient', entityId: patientId, requestId: meta.requestId, metadata: { from: existing.patientStatus, to: body.status, reason: body.reason } }, tx);
        await patientEventsService.publish({ organizationId: auth.organizationId, eventType: 'PATIENT_STATUS_CHANGED', entityType: 'Patient', entityId: patientId, payload: { patientId, from: existing.patientStatus, to: body.status } }, tx);
        return fresh;
      });
      sendSuccess(res, 200, 'Patient status updated', formatPatientResponse(updated));
    } catch (err) {
      next(err);
    }
  },
);

// Patient photograph upload & private download
patientProfilesRouter.post(
  '/:patientId/photo',
  validate({ params: z.object({ patientId: z.string().uuid() }) }),
  validateWithPatientFileCleanup(patientFileUploadMiddleware),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_UPDATE', 'WRITE');
      const processed = await validatePatientUploadedFile(req.file, {
        allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
        maxSizeMB: 5,
      });
      const storageKey = buildPatientPhotoStorageKey(auth.organizationId, patientId, processed.extension);
      await storeEncryptedPrivateFile(storageKey, processed.buffer, processed.mimeType);
      await prisma.patient.update({
        where: { id: patientId },
        data: { photographStorageKey: storageKey, photographMimeType: processed.mimeType, updatedBy: auth.userId },
      });
      sendSuccess(res, 200, 'Patient photograph uploaded securely', { patientId, mimeType: processed.mimeType });
    } catch (err) {
      await cleanupTempFile(req.file);
      next(err);
    }
  },
);

patientProfilesRouter.get(
  '/:patientId/photo',
  validate({ params: z.object({ patientId: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      const patient = await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_READ', 'READ');
      if (!patient.photographStorageKey) {
        throw ApiError.notFound('Patient photograph not uploaded', 'PHOTO_NOT_FOUND');
      }
      const buffer = await readDecryptedPrivateFile(patient.photographStorageKey);
      res.setHeader('Content-Type', patient.photographMimeType ?? 'image/png');
      res.setHeader('Cache-Control', 'private, no-store');
      res.send(buffer);
    } catch (err) {
      next(err);
    }
  },
);

// Patient Identifiers (encrypted + blind index HMAC + masked — Aadhaar NEVER mandatory)
patientProfilesRouter.post(
  '/:patientId/identifiers',
  validate({
    params: z.object({ patientId: z.string().uuid() }),
    body: z.object({
      identifierType: z.enum(['AADHAAR', 'PAN', 'PASSPORT', 'DRIVING_LICENSE', 'VOTER_ID', 'ABHA_ID', 'INSURANCE_ID', 'LEGACY_UHID', 'EXTERNAL_PATIENT_ID', 'OTHER']),
      identifierValue: z.string().trim().min(3).max(80),
      issuingAuthority: z.string().trim().max(150).optional(),
      isPrimary: z.boolean().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      const body = getValidatedBody<{ identifierType: string; identifierValue: string; issuingAuthority?: string; isPrimary?: boolean }>(req, res);
      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_UPDATE', 'WRITE');

      const secret = getPatientIdentifierHmacSecret();
      const norm = body.identifierValue.replace(/\s+/g, '').toUpperCase();
      const encrypted = encryptIdentityDocument(Buffer.from(body.identifierValue.trim(), 'utf8')).toString('base64');
      const blindIndexHmac = hmacBlindIndex(norm, secret, `id:${body.identifierType}`);
      const maskedValue = maskIdentifierValue(body.identifierValue);

      const created = await prisma.patientIdentifier.create({
        data: {
          organizationId: auth.organizationId,
          patientId,
          identifierType: body.identifierType as never,
          encryptedValue: encrypted,
          blindIndexHmac,
          maskedValue,
          issuingAuthority: body.issuingAuthority ?? null,
          isPrimary: Boolean(body.isPrimary),
          createdBy: auth.userId,
        },
        select: {
          id: true,
          identifierType: true,
          maskedValue: true,
          issuingAuthority: true,
          isPrimary: true,
          verificationStatus: true,
          createdAt: true,
        },
      });
      await auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'PATIENT_UPDATED',
        entityType: 'PatientIdentifier',
        entityId: created.id,
        requestId: getAuditMeta(req, res).requestId,
        metadata: { patientId, identifierType: body.identifierType },
      });
      sendSuccess(res, 201, 'Patient identifier stored securely', created);
    } catch (err) {
      next(err);
    }
  },
);

patientProfilesRouter.post(
  '/:patientId/identifiers/:identifierId/verify',
  validate({
    params: z.object({ patientId: z.string().uuid(), identifierId: z.string().uuid() }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      const identifierId = getParam(req, 'identifierId');
      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_IDENTITY_VERIFY', 'WRITE');

      const existing = await prisma.patientIdentifier.findFirst({
        where: { id: identifierId, patientId, organizationId: auth.organizationId, archivedAt: null },
      });
      if (!existing) throw ApiError.notFound('Identifier not found', 'IDENTIFIER_NOT_FOUND');

      const updated = await prisma.patientIdentifier.update({
        where: { id: identifierId },
        data: { verificationStatus: 'VERIFIED', verifiedBy: auth.userId, verifiedAt: new Date() },
        select: { id: true, identifierType: true, maskedValue: true, verificationStatus: true, verifiedAt: true },
      });
      // Sanity check decryption works when authorized
      void decryptIdentityDocument(Buffer.from(existing.encryptedValue, 'base64'));
      sendSuccess(res, 200, 'Patient identifier verified', updated);
    } catch (err) {
      next(err);
    }
  },
);
