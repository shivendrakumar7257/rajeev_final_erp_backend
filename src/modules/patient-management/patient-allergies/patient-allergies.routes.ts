import type { Prisma } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../../config/database.js';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { ApiError } from '../../../utils/apiError.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { auditService } from '../../audit/audit.service.js';
import { doctorAccessService } from '../../doctor-management/doctor-access/doctor-access.service.js';
import { patientAccessService } from '../patient-access/patient-access.service.js';
import { formatDateOnly, isValidIsoCalendarDate, parseIsoDateOnly } from '../patient.constants.js';
import { getAuditMeta, getAuth, getParam, getValidatedBody } from '../patient.helpers.js';

const isoDate = z.string().refine((v) => isValidIsoCalendarDate(v), 'Invalid YYYY-MM-DD date');

export const patientAllergiesNestedRouter = Router();
patientAllergiesNestedRouter.use(authenticate, requireOnboardedUser);

patientAllergiesNestedRouter.get(
  '/:patientId/allergies',
  validate({ params: z.object({ patientId: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_ALLERGY_READ', 'READ');

      const doc = await doctorAccessService.resolveActiveDoctorForUser(auth.userId, auth.organizationId);
      if (doc) {
        const hasCare = await patientAccessService.verifyDoctorCareRelationship(auth.organizationId, doc.doctorId, patientId);
        const canAllSensitive = await patientAccessService.hasCapability(auth.userId, 'PATIENT_SENSITIVE_DATA_READ', 'READ');
        if (!hasCare && !canAllSensitive) {
          throw ApiError.forbidden('Care relationship required to view patient allergies', 'CARE_RELATIONSHIP_REQUIRED');
        }
      }

      const rows = await prisma.patientAllergy.findMany({
        where: { organizationId: auth.organizationId, patientId, status: 'ACTIVE' },
        include: { versions: { orderBy: { version: 'desc' }, take: 10 } },
        orderBy: { createdAt: 'desc' },
      });

      sendSuccess(
        res,
        200,
        'Patient allergies fetched',
        rows.map((r) => ({ ...r, dateIdentified: r.dateIdentified ? formatDateOnly(r.dateIdentified) : null })),
      );
    } catch (err) {
      next(err);
    }
  },
);

patientAllergiesNestedRouter.post(
  '/:patientId/allergies',
  validate({
    params: z.object({ patientId: z.string().uuid() }),
    body: z.object({
      allergenName: z.string().trim().min(2).max(200),
      allergenType: z.enum(['MEDICATION', 'FOOD', 'ENVIRONMENTAL', 'OTHER']).optional(),
      reactionDescription: z.string().trim().max(1000).optional(),
      severity: z.enum(['MILD', 'MODERATE', 'SEVERE', 'UNKNOWN']).optional(),
      dateIdentified: isoDate.optional(),
      allergyState: z.enum([
        'KNOWN_ALLERGY',
        'NO_KNOWN_ALLERGIES',
        'INFORMATION_UNAVAILABLE',
        'PENDING_VERIFICATION',
        'ENTERED_IN_ERROR',
      ]).optional(),
      clinicalNotes: z.string().trim().max(1000).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      const body = getValidatedBody<Record<string, unknown>>(req, res);
      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_ALLERGY_WRITE', 'WRITE');

      const activeDoc = await doctorAccessService.resolveActiveDoctorForUser(auth.userId, auth.organizationId);

      const created = await prisma.$transaction(async (tx) => {
        const row = await tx.patientAllergy.create({
          data: {
            organizationId: auth.organizationId,
            patientId,
            allergenName: (body.allergenName as string).trim(),
            allergenType: (body.allergenType as never) ?? 'OTHER',
            reactionDescription: (body.reactionDescription as string | undefined)?.trim() || null,
            // Never auto-determine severity — defaults to UNKNOWN unless explicitly provided
            severity: (body.severity as never) ?? 'UNKNOWN',
            dateIdentified: body.dateIdentified ? parseIsoDateOnly(body.dateIdentified as string) : null,
            source: activeDoc ? 'CLINICIAN_REVIEWED' : 'PATIENT_REPORTED',
            allergyState: (body.allergyState as never) ?? 'PENDING_VERIFICATION',
            verificationStatus: activeDoc ? 'VERIFIED' : 'UNVERIFIED',
            recordedBy: auth.userId,
            reviewedBy: activeDoc ? auth.userId : null,
            reviewedAt: activeDoc ? new Date() : null,
            clinicalNotes: (body.clinicalNotes as string | undefined)?.trim() || null,
            version: 1,
          },
        });
        await tx.patientAllergyVersion.create({
          data: { allergyId: row.id, version: 1, snapshot: row as unknown as Prisma.InputJsonValue, reason: 'Initial allergy entry', changedBy: auth.userId },
        });
        await auditService.record({
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'PATIENT_ALLERGY_ADDED',
          entityType: 'PatientAllergy',
          entityId: row.id,
          requestId: getAuditMeta(req, res).requestId,
          metadata: { patientId, allergenType: row.allergenType, allergyState: row.allergyState },
        }, tx);
        return row;
      });
      sendSuccess(res, 201, 'Allergy record added', created);
    } catch (err) {
      next(err);
    }
  },
);

patientAllergiesNestedRouter.patch(
  '/:patientId/allergies/:id',
  validate({
    params: z.object({ patientId: z.string().uuid(), id: z.string().uuid() }),
    body: z.object({
      expectedVersion: z.number().int().min(1),
      reason: z.string().trim().min(3).max(500),
      severity: z.enum(['MILD', 'MODERATE', 'SEVERE', 'UNKNOWN']).optional(),
      reactionDescription: z.string().trim().max(1000).optional(),
      allergyState: z.enum([
        'KNOWN_ALLERGY',
        'NO_KNOWN_ALLERGIES',
        'INFORMATION_UNAVAILABLE',
        'PENDING_VERIFICATION',
        'ENTERED_IN_ERROR',
      ]).optional(),
      verify: z.boolean().optional(),
      archive: z.boolean().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      const allergyId = getParam(req, 'id');
      const body = getValidatedBody<Record<string, unknown>>(req, res);
      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_ALLERGY_WRITE', 'WRITE');

      const activeDoc = await doctorAccessService.resolveActiveDoctorForUser(auth.userId, auth.organizationId);
      if (body.verify && !activeDoc) {
        throw ApiError.forbidden('Only an active clinician may verify allergy records', 'DOCTOR_PROFILE_REQUIRED');
      }

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.patientAllergy.findFirst({
          where: { id: allergyId, patientId, organizationId: auth.organizationId },
        });
        if (!existing) throw ApiError.notFound('Allergy record not found', 'ALLERGY_NOT_FOUND');
        if (existing.version !== body.expectedVersion) {
          throw ApiError.conflict('Allergy record modified concurrently', 'OPTIMISTIC_LOCK_CONFLICT');
        }
        const fresh = await tx.patientAllergy.update({
          where: { id: allergyId },
          data: {
            ...(body.severity !== undefined ? { severity: body.severity as never } : {}),
            ...(body.reactionDescription !== undefined ? { reactionDescription: body.reactionDescription as string } : {}),
            ...(body.allergyState !== undefined ? { allergyState: body.allergyState as never } : {}),
            ...(body.verify && activeDoc
              ? { verificationStatus: 'VERIFIED', source: 'CLINICIAN_REVIEWED', reviewedBy: auth.userId, reviewedAt: new Date() }
              : {}),
            ...(body.archive ? { status: 'ARCHIVED', archivedAt: new Date(), archiveReason: body.reason as string } : {}),
            version: { increment: 1 },
          },
        });
        await tx.patientAllergyVersion.create({
          data: { allergyId, version: fresh.version, snapshot: fresh as unknown as Prisma.InputJsonValue, reason: body.reason as string, changedBy: auth.userId },
        });
        await auditService.record({
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: body.archive ? 'PATIENT_ALLERGY_ARCHIVED' : body.verify ? 'PATIENT_ALLERGY_VERIFIED' : 'PATIENT_ALLERGY_UPDATED',
          entityType: 'PatientAllergy',
          entityId: allergyId,
          requestId: getAuditMeta(req, res).requestId,
          metadata: { patientId, version: fresh.version },
        }, tx);
        return fresh;
      });
      sendSuccess(res, 200, 'Allergy record updated (history preserved)', updated);
    } catch (err) {
      next(err);
    }
  },
);
