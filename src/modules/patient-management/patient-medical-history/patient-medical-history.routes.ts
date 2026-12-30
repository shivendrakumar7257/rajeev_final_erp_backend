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
const categoryEnum = z.enum([
  'PREVIOUS_CONDITION',
  'CHRONIC_CONDITION',
  'SURGICAL_HISTORY',
  'HOSPITALIZATION',
  'FAMILY_MEDICAL_HISTORY',
  'CURRENT_MEDICATION',
  'PREVIOUS_TREATMENT',
  'LIFESTYLE',
  'OTHER',
]);

export const patientMedicalHistoryNestedRouter = Router();
patientMedicalHistoryNestedRouter.use(authenticate, requireOnboardedUser);

patientMedicalHistoryNestedRouter.get(
  '/:patientId/medical-history',
  validate({ params: z.object({ patientId: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_MEDICAL_HISTORY_READ', 'READ');

      // Enforce care relationship if actor is a doctor without explicit sensitive org override
      const doc = await doctorAccessService.resolveActiveDoctorForUser(auth.userId, auth.organizationId);
      if (doc) {
        const hasCare = await patientAccessService.verifyDoctorCareRelationship(auth.organizationId, doc.doctorId, patientId);
        const canAllSensitive = await patientAccessService.hasCapability(auth.userId, 'PATIENT_SENSITIVE_DATA_READ', 'READ');
        if (!hasCare && !canAllSensitive) {
          throw ApiError.forbidden('Care relationship required to view patient medical history', 'CARE_RELATIONSHIP_REQUIRED');
        }
      }

      const rows = await prisma.patientMedicalHistory.findMany({
        where: { organizationId: auth.organizationId, patientId },
        include: { versions: { orderBy: { version: 'desc' }, take: 10 } },
        orderBy: [{ currentStatus: 'asc' }, { updatedAt: 'desc' }],
      });

      await auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'PATIENT_SENSITIVE_DATA_ACCESSED',
        entityType: 'PatientMedicalHistory',
        entityId: patientId,
        requestId: getAuditMeta(req, res).requestId,
        metadata: { count: rows.length },
      });

      sendSuccess(
        res,
        200,
        'Patient medical history fetched',
        rows.map((r) => ({
          ...r,
          onsetDate: r.onsetDate ? formatDateOnly(r.onsetDate) : null,
          endDate: r.endDate ? formatDateOnly(r.endDate) : null,
        })),
      );
    } catch (err) {
      next(err);
    }
  },
);

patientMedicalHistoryNestedRouter.post(
  '/:patientId/medical-history',
  validate({
    params: z.object({ patientId: z.string().uuid() }),
    body: z.object({
      historyCategory: categoryEnum,
      conditionName: z.string().trim().min(2).max(200),
      description: z.string().trim().max(2000).optional(),
      onsetDate: isoDate.optional(),
      endDate: isoDate.optional(),
      approximateDateIndicator: z.boolean().optional(),
      currentStatus: z.enum(['ACTIVE', 'INACTIVE', 'RESOLVED', 'ENTERED_IN_ERROR']).optional(),
      source: z.enum(['PATIENT_REPORTED', 'STAFF_RECORDED', 'CLINICIAN_REVIEWED', 'ENCOUNTER_DERIVED', 'IMPORTED']).optional(),
      reportedBy: z.string().trim().max(120).optional(),
      clinicalReference: z.string().trim().max(120).optional(),
      isSensitive: z.boolean().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      const body = getValidatedBody<Record<string, unknown>>(req, res);
      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_MEDICAL_HISTORY_WRITE', 'WRITE');

      if (body.onsetDate && body.endDate && (body.endDate as string) < (body.onsetDate as string)) {
        throw ApiError.validation([{ field: 'endDate', message: 'endDate cannot be earlier than onsetDate' }]);
      }

      const activeDoc = await doctorAccessService.resolveActiveDoctorForUser(auth.userId, auth.organizationId);
      const requestedSource = (body.source as string | undefined) ?? (activeDoc ? 'CLINICIAN_REVIEWED' : 'PATIENT_REPORTED');
      if (requestedSource === 'CLINICIAN_REVIEWED' && !activeDoc) {
        throw ApiError.forbidden('Only active clinicians may mark history as CLINICIAN_REVIEWED', 'DOCTOR_PROFILE_REQUIRED');
      }

      const created = await prisma.$transaction(async (tx) => {
        const row = await tx.patientMedicalHistory.create({
          data: {
            organizationId: auth.organizationId,
            patientId,
            historyCategory: body.historyCategory as never,
            conditionName: (body.conditionName as string).trim(),
            description: (body.description as string | undefined)?.trim() || null,
            onsetDate: body.onsetDate ? parseIsoDateOnly(body.onsetDate as string) : null,
            endDate: body.endDate ? parseIsoDateOnly(body.endDate as string) : null,
            approximateDateIndicator: Boolean(body.approximateDateIndicator),
            currentStatus: (body.currentStatus as never) ?? 'ACTIVE',
            source: requestedSource as never,
            reportedBy: (body.reportedBy as string | undefined) ?? null,
            recordedBy: auth.userId,
            reviewedBy: activeDoc ? auth.userId : null,
            reviewedAt: activeDoc ? new Date() : null,
            verificationStatus: activeDoc ? 'VERIFIED' : 'UNVERIFIED',
            clinicalReference: (body.clinicalReference as string | undefined) ?? null,
            isSensitive: Boolean(body.isSensitive),
            version: 1,
          },
        });
        await tx.patientMedicalHistoryVersion.create({
          data: {
            historyId: row.id,
            version: 1,
            snapshot: row as unknown as Prisma.InputJsonValue,
            reason: 'Initial record',
            changedBy: auth.userId,
          },
        });
        await auditService.record({
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'PATIENT_MEDICAL_HISTORY_ADDED',
          entityType: 'PatientMedicalHistory',
          entityId: row.id,
          requestId: getAuditMeta(req, res).requestId,
          metadata: { patientId, historyCategory: body.historyCategory, source: requestedSource },
        }, tx);
        return row;
      });

      sendSuccess(res, 201, 'Medical history entry recorded', {
        ...created,
        onsetDate: created.onsetDate ? formatDateOnly(created.onsetDate) : null,
        endDate: created.endDate ? formatDateOnly(created.endDate) : null,
      });
    } catch (err) {
      next(err);
    }
  },
);

patientMedicalHistoryNestedRouter.patch(
  '/:patientId/medical-history/:id',
  validate({
    params: z.object({ patientId: z.string().uuid(), id: z.string().uuid() }),
    body: z.object({
      expectedVersion: z.number().int().min(1),
      reason: z.string().trim().min(3).max(500),
      description: z.string().trim().max(2000).optional(),
      currentStatus: z.enum(['ACTIVE', 'INACTIVE', 'RESOLVED', 'ENTERED_IN_ERROR']).optional(),
      endDate: isoDate.nullable().optional(),
      markReviewed: z.boolean().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      const historyId = getParam(req, 'id');
      const body = getValidatedBody<Record<string, unknown>>(req, res);
      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_MEDICAL_HISTORY_WRITE', 'WRITE');

      const activeDoc = await doctorAccessService.resolveActiveDoctorForUser(auth.userId, auth.organizationId);

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.patientMedicalHistory.findFirst({
          where: { id: historyId, patientId, organizationId: auth.organizationId },
        });
        if (!existing) throw ApiError.notFound('Medical history record not found', 'HISTORY_NOT_FOUND');

        if ((existing.verificationStatus === 'VERIFIED' || body.markReviewed) && !activeDoc) {
          throw ApiError.forbidden(
            'Only an authorized active clinician may modify or review verified clinical history',
            'DOCTOR_PROFILE_REQUIRED',
          );
        }
        if (existing.version !== body.expectedVersion) {
          throw ApiError.conflict('History record modified concurrently. Refresh and retry.', 'OPTIMISTIC_LOCK_CONFLICT');
        }

        const fresh = await tx.patientMedicalHistory.update({
          where: { id: historyId },
          data: {
            ...(body.description !== undefined ? { description: body.description as string } : {}),
            ...(body.currentStatus !== undefined ? { currentStatus: body.currentStatus as never } : {}),
            ...(body.endDate !== undefined ? { endDate: body.endDate ? parseIsoDateOnly(body.endDate as string) : null } : {}),
            ...(body.markReviewed && activeDoc
              ? { verificationStatus: 'VERIFIED', source: 'CLINICIAN_REVIEWED', reviewedBy: auth.userId, reviewedAt: new Date() }
              : {}),
            version: { increment: 1 },
          },
        });
        await tx.patientMedicalHistoryVersion.create({
          data: {
            historyId,
            version: fresh.version,
            snapshot: fresh as unknown as Prisma.InputJsonValue,
            reason: body.reason as string,
            changedBy: auth.userId,
          },
        });
        await auditService.record({
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: body.markReviewed ? 'PATIENT_MEDICAL_HISTORY_REVIEWED' : 'PATIENT_MEDICAL_HISTORY_UPDATED',
          entityType: 'PatientMedicalHistory',
          entityId: historyId,
          requestId: getAuditMeta(req, res).requestId,
          metadata: { patientId, version: fresh.version },
        }, tx);
        return fresh;
      });
      sendSuccess(res, 200, 'Medical history updated (version preserved)', updated);
    } catch (err) {
      next(err);
    }
  },
);
