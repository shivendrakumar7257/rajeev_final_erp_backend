import type { PatientRepresentativeScope } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import type { PrismaDbClient } from '../../audit/audit.repository.js';
import { auditService } from '../../audit/audit.service.js';
import { patientAccessService } from '../patient-access/patient-access.service.js';
import { patientEventsService } from '../patient-notifications/patient-events.service.js';
import { isMinorPatient, UUID_REGEX } from '../patient.constants.js';
import { getAuditMeta, getAuth, getParam, getValidatedBody } from '../patient.helpers.js';

const scopeEnum = z.enum([
  'BOOK_APPOINTMENT',
  'VIEW_APPOINTMENTS',
  'CANCEL_APPOINTMENT',
  'VIEW_INVOICES',
  'MAKE_PAYMENT',
  'VIEW_PRESCRIPTIONS',
  'VIEW_LAB_REPORTS',
  'VIEW_AUTHORIZED_MEDICAL_RECORDS',
]);

const authorityTypeEnum = z.enum([
  'MINOR_GUARDIAN',
  'FAMILY_REPRESENTATIVE',
  'CAREGIVER',
  'APPOINTMENT_REPRESENTATIVE',
  'BILLING_REPRESENTATIVE',
]);

export class PatientGuardiansService {
  /**
   * Live DB enforcement of representative authorization.
   * NEVER relies on scheduled jobs to expire permissions.
   */
  public async verifyRepresentativeScope(
    input: {
      organizationId: string;
      patientId: string;
      representativeId?: string;
      representativePatientId?: string;
      scope: PatientRepresentativeScope;
    },
    db: PrismaDbClient = prisma,
  ): Promise<{ allowed: boolean; reason: string; representativeId?: string }> {
    if (!UUID_REGEX.test(input.organizationId) || !UUID_REGEX.test(input.patientId)) {
      return { allowed: false, reason: 'INVALID_IDENTIFIER' };
    }

    const now = new Date();
    const candidates = await db.patientRepresentative.findMany({
      where: {
        organizationId: input.organizationId,
        patientId: input.patientId,
        ...(input.representativeId ? { id: input.representativeId } : {}),
        ...(input.representativePatientId
          ? { representativePatientId: input.representativePatientId }
          : {}),
      },
      include: {
        grants: { where: { scope: input.scope } },
        patient: {
          select: { dateOfBirth: true, approximateAge: true, ageRecordedAt: true, organizationId: true },
        },
      },
    });

    if (candidates.length === 0) {
      return { allowed: false, reason: 'REPRESENTATIVE_NOT_FOUND' };
    }

    const config = await db.patientConfiguration.findUnique({
      where: { organizationId: input.organizationId },
      select: { minorAgeThreshold: true },
    });
    const minorThreshold = config?.minorAgeThreshold ?? 18;

    for (const rep of candidates) {
      if (rep.status === 'REVOKED' || rep.revokedAt !== null) continue;
      if (rep.status !== 'ACTIVE') continue;
      if (rep.validFrom > now) continue;
      if (rep.validUntil && rep.validUntil <= now) continue;

      // Minor-to-adult transition guard: do NOT continue MINOR_GUARDIAN access indefinitely once adult!
      if (rep.authorityType === 'MINOR_GUARDIAN' && !isMinorPatient(rep.patient, minorThreshold)) {
        continue;
      }

      const grant = rep.grants.find((g) => g.scope === input.scope && g.isGranted && !g.revokedAt);
      if (grant) {
        return { allowed: true, reason: 'AUTHORIZED', representativeId: rep.id };
      }
    }

    return { allowed: false, reason: 'AUTHORIZATION_MISSING_EXPIRED_REVOKED_OR_OUT_OF_SCOPE' };
  }
}

export const patientGuardiansService = new PatientGuardiansService();

export const patientGuardiansNestedRouter = Router();
patientGuardiansNestedRouter.use(authenticate, requireOnboardedUser);

patientGuardiansNestedRouter.get(
  '/:patientId/representatives',
  validate({ params: z.object({ patientId: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_READ', 'READ');

      const now = new Date();
      const rows = await prisma.patientRepresentative.findMany({
        where: { organizationId: auth.organizationId, patientId },
        include: { grants: true },
        orderBy: { createdAt: 'desc' },
      });

      const enriched = rows.map((r) => ({
        ...r,
        isCurrentlyEffective:
          r.status === 'ACTIVE' &&
          !r.revokedAt &&
          r.validFrom <= now &&
          (!r.validUntil || r.validUntil > now),
      }));

      sendSuccess(res, 200, 'Patient representatives fetched', enriched);
    } catch (err) {
      next(err);
    }
  },
);

patientGuardiansNestedRouter.post(
  '/:patientId/representatives',
  validate({
    params: z.object({ patientId: z.string().uuid() }),
    body: z.object({
      representativePatientId: z.string().uuid().optional(),
      representativeIdentityReference: z.string().trim().max(120).optional(),
      representativeName: z.string().trim().min(2).max(150),
      relationship: z.string().trim().min(2).max(80),
      contactReference: z.string().trim().max(120).optional(),
      authorityType: authorityTypeEnum,
      scopes: z.array(scopeEnum).min(1),
      validFrom: z.string().datetime().optional(),
      validUntil: z.string().datetime().nullable().optional(),
      proofDocumentId: z.string().uuid().optional(),
      consentReference: z.string().trim().max(120).optional(),
      approveImmediately: z.boolean().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      const body = getValidatedBody<{
        representativePatientId?: string;
        representativeIdentityReference?: string;
        representativeName: string;
        relationship: string;
        contactReference?: string;
        authorityType: z.infer<typeof authorityTypeEnum>;
        scopes: PatientRepresentativeScope[];
        validFrom?: string;
        validUntil?: string | null;
        proofDocumentId?: string;
        consentReference?: string;
        approveImmediately?: boolean;
      }>(req, res);
      const meta = getAuditMeta(req, res);

      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_GUARDIAN_MANAGE', 'WRITE');

      if (body.representativePatientId === patientId) {
        throw ApiError.validation([
          { field: 'representativePatientId', message: 'A patient cannot be their own representative' },
        ]);
      }

      if (body.representativePatientId) {
        const repPat = await prisma.patient.findFirst({
          where: { id: body.representativePatientId, organizationId: auth.organizationId },
          select: { id: true },
        });
        if (!repPat) {
          throw ApiError.notFound('Representative patient record not found in organization', 'PATIENT_NOT_FOUND');
        }
        // Prevent circular guardianship
        const reverse = await prisma.patientRepresentative.findFirst({
          where: {
            organizationId: auth.organizationId,
            patientId: body.representativePatientId,
            representativePatientId: patientId,
            status: 'ACTIVE',
            revokedAt: null,
          },
        });
        if (reverse) {
          throw ApiError.conflict('Circular representative/guardian relationship is not allowed', 'GUARDIAN_CYCLE_ERROR');
        }
      }

      const validFrom = body.validFrom ? new Date(body.validFrom) : new Date();
      const validUntil = body.validUntil ? new Date(body.validUntil) : null;
      if (validUntil && validUntil <= validFrom) {
        throw ApiError.validation([{ field: 'validUntil', message: 'validUntil must be after validFrom' }]);
      }

      const created = await prisma.$transaction(async (tx) => {
        const uniqueScopes = Array.from(new Set(body.scopes));
        const approveNow = Boolean(body.approveImmediately);
        const rep = await tx.patientRepresentative.create({
          data: {
            organizationId: auth.organizationId,
            patientId,
            representativePatientId: body.representativePatientId ?? null,
            representativeIdentityReference: body.representativeIdentityReference ?? null,
            representativeName: body.representativeName,
            relationship: body.relationship,
            contactReference: body.contactReference ?? null,
            authorityType: body.authorityType,
            validFrom,
            validUntil,
            proofDocumentId: body.proofDocumentId ?? null,
            consentReference: body.consentReference ?? null,
            status: approveNow ? 'ACTIVE' : 'PENDING',
            verificationStatus: approveNow ? 'VERIFIED' : 'UNVERIFIED',
            approvedBy: approveNow ? auth.userId : null,
            approvedAt: approveNow ? new Date() : null,
            createdBy: auth.userId,
            grants: {
              createMany: {
                data: uniqueScopes.map((scope) => ({
                  scope,
                  isGranted: true,
                  grantedBy: auth.userId,
                })),
              },
            },
          },
          include: { grants: true },
        });

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'PATIENT_REPRESENTATIVE_GRANTED',
            entityType: 'PatientRepresentative',
            entityId: rep.id,
            requestId: meta.requestId,
            metadata: {
              patientId,
              authorityType: body.authorityType,
              scopes: uniqueScopes,
              status: rep.status,
            },
          },
          tx,
        );
        await patientEventsService.publish(
          {
            organizationId: auth.organizationId,
            eventType: 'PATIENT_REPRESENTATIVE_GRANTED',
            entityType: 'PatientRepresentative',
            entityId: rep.id,
            payload: { patientId, authorityType: body.authorityType, scopes: uniqueScopes },
          },
          tx,
        );
        return rep;
      });

      sendSuccess(res, 201, 'Representative authorization recorded', created);
    } catch (err) {
      next(err);
    }
  },
);

patientGuardiansNestedRouter.post(
  '/:patientId/representatives/:id/check-scope',
  validate({
    params: z.object({ patientId: z.string().uuid(), id: z.string().uuid() }),
    body: z.object({ scope: scopeEnum }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      const repId = getParam(req, 'id');
      const body = getValidatedBody<{ scope: PatientRepresentativeScope }>(req, res);
      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_READ', 'READ');

      const result = await patientGuardiansService.verifyRepresentativeScope({
        organizationId: auth.organizationId,
        patientId,
        representativeId: repId,
        scope: body.scope,
      });

      await auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'PATIENT_REPRESENTATIVE_ACCESSED',
        entityType: 'PatientRepresentative',
        entityId: repId,
        requestId: getAuditMeta(req, res).requestId,
        metadata: { patientId, scope: body.scope, allowed: result.allowed, reason: result.reason },
      });

      sendSuccess(res, 200, result.allowed ? 'Authorization valid' : 'Authorization denied', result);
    } catch (err) {
      next(err);
    }
  },
);

patientGuardiansNestedRouter.post(
  '/:patientId/representatives/:id/revoke',
  validate({
    params: z.object({ patientId: z.string().uuid(), id: z.string().uuid() }),
    body: z.object({ reason: z.string().trim().min(3).max(500) }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      const repId = getParam(req, 'id');
      const body = getValidatedBody<{ reason: string }>(req, res);
      const meta = getAuditMeta(req, res);
      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_GUARDIAN_MANAGE', 'WRITE');

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.patientRepresentative.findFirst({
          where: { id: repId, patientId, organizationId: auth.organizationId },
        });
        if (!existing) throw ApiError.notFound('Representative authorization not found', 'REPRESENTATIVE_NOT_FOUND');

        const now = new Date();
        const rep = await tx.patientRepresentative.update({
          where: { id: repId },
          data: { status: 'REVOKED', revokedAt: now, revokedBy: auth.userId, revocationReason: body.reason },
        });
        await tx.patientRepresentativeGrant.updateMany({
          where: { representativeId: repId, revokedAt: null },
          data: { revokedAt: now, revokedBy: auth.userId, revocationReason: body.reason },
        });
        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'PATIENT_REPRESENTATIVE_REVOKED',
            entityType: 'PatientRepresentative',
            entityId: repId,
            requestId: meta.requestId,
            metadata: { patientId, reason: body.reason },
          },
          tx,
        );
        await patientEventsService.publish(
          {
            organizationId: auth.organizationId,
            eventType: 'PATIENT_REPRESENTATIVE_REVOKED',
            entityType: 'PatientRepresentative',
            entityId: repId,
            eventKey: `PATIENT_REP_REVOKED:${repId}`,
            payload: { patientId, representativeId: repId },
          },
          tx,
        );
        return rep;
      });
      sendSuccess(res, 200, 'Representative authorization revoked immediately', updated);
    } catch (err) {
      next(err);
    }
  },
);
