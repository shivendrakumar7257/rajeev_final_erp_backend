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
import { patientAccessService } from '../patient-access/patient-access.service.js';
import { patientEventsService } from '../patient-notifications/patient-events.service.js';
import { buildPagination, formatDateOnly } from '../patient.constants.js';
import { getAuditMeta, getAuth, getParam, getValidatedBody, getValidatedQuery } from '../patient.helpers.js';

export const patientMergeRouter = Router();
patientMergeRouter.use(authenticate, requireOnboardedUser);

patientMergeRouter.get(
  '/',
  validate({
    query: z.object({
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(20),
      status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'EXECUTED', 'BLOCKED', 'CANCELLED']).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const q = getValidatedQuery<{ page: number; limit: number; status?: string }>(res);
      await patientAccessService.assertCapability(auth, 'PATIENT_MERGE_REQUEST', 'READ');

      const where = {
        organizationId: auth.organizationId,
        ...(q.status ? { status: q.status as never } : {}),
      };
      const [total, rows] = await Promise.all([
        prisma.patientMergeRequest.count({ where }),
        prisma.patientMergeRequest.findMany({
          where,
          include: {
            sourcePatient: { select: { id: true, uhid: true, displayName: true, patientStatus: true } },
            targetPatient: { select: { id: true, uhid: true, displayName: true, patientStatus: true } },
            execution: true,
          },
          orderBy: { requestedAt: 'desc' },
          skip: (q.page - 1) * q.limit,
          take: q.limit,
        }),
      ]);
      sendSuccess(res, 200, 'Patient merge requests fetched', {
        requests: rows,
        pagination: buildPagination(q.page, q.limit, total),
      });
    } catch (err) {
      next(err);
    }
  },
);

patientMergeRouter.get(
  '/:id',
  validate({ params: z.object({ id: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const id = getParam(req, 'id');
      await patientAccessService.assertCapability(auth, 'PATIENT_MERGE_REQUEST', 'READ');
      const row = await prisma.patientMergeRequest.findFirst({
        where: { id, organizationId: auth.organizationId },
        include: {
          sourcePatient: { select: { id: true, uhid: true, displayName: true, gender: true, dateOfBirth: true, patientStatus: true } },
          targetPatient: { select: { id: true, uhid: true, displayName: true, gender: true, dateOfBirth: true, patientStatus: true } },
          execution: true,
        },
      });
      if (!row) throw ApiError.notFound('Merge request not found', 'MERGE_REQUEST_NOT_FOUND');
      sendSuccess(res, 200, 'Merge request details fetched', row);
    } catch (err) {
      next(err);
    }
  },
);

// Step 1: Request merge + generate impact preview & conflict flags (NO auto-merge!)
patientMergeRouter.post(
  '/',
  validate({
    body: z.object({
      sourcePatientId: z.string().uuid(),
      targetPatientId: z.string().uuid(),
      reason: z.string().trim().min(10).max(1000),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const body = getValidatedBody<{ sourcePatientId: string; targetPatientId: string; reason: string }>(req, res);
      await patientAccessService.assertCapability(auth, 'PATIENT_MERGE_REQUEST', 'WRITE');

      if (body.sourcePatientId === body.targetPatientId) {
        throw ApiError.validation([{ field: 'targetPatientId', message: 'Cannot merge a patient into themselves' }]);
      }

      const [source, target] = await Promise.all([
        prisma.patient.findFirst({ where: { id: body.sourcePatientId, organizationId: auth.organizationId } }),
        prisma.patient.findFirst({ where: { id: body.targetPatientId, organizationId: auth.organizationId } }),
      ]);
      if (!source || !target) throw ApiError.notFound('Source or target patient not found in organization', 'PATIENT_NOT_FOUND');
      if (source.patientStatus === 'MERGED') throw ApiError.conflict('Source patient is already merged', 'ALREADY_MERGED');
      if (target.patientStatus === 'MERGED') throw ApiError.conflict('Target patient is a merged alias; select canonical record', 'TARGET_IS_MERGED');

      // Conflict detection
      const conflictFlags: string[] = [];
      if (source.dateOfBirth && target.dateOfBirth && formatDateOnly(source.dateOfBirth) !== formatDateOnly(target.dateOfBirth)) {
        conflictFlags.push('DIFFERENT_DATE_OF_BIRTH');
      }
      if (source.gender !== 'UNKNOWN' && target.gender !== 'UNKNOWN' && source.gender !== target.gender) {
        conflictFlags.push('DIFFERENT_GENDER');
      }
      if (source.portalAccountRef && target.portalAccountRef && source.portalAccountRef !== target.portalAccountRef) {
        conflictFlags.push('DIFFERENT_PORTAL_ACCOUNTS');
      }

      const [docsCount, historyCount, allergyCount, consentCount, repCount, encounterCount] = await Promise.all([
        prisma.patientDocument.count({ where: { patientId: source.id, organizationId: auth.organizationId, archivedAt: null } }),
        prisma.patientMedicalHistory.count({ where: { patientId: source.id, organizationId: auth.organizationId } }),
        prisma.patientAllergy.count({ where: { patientId: source.id, organizationId: auth.organizationId, status: 'ACTIVE' } }),
        prisma.patientConsent.count({ where: { patientId: source.id, organizationId: auth.organizationId, status: 'ACTIVE' } }),
        prisma.patientRepresentative.count({ where: { patientId: source.id, organizationId: auth.organizationId, status: 'ACTIVE' } }),
        prisma.clinicalEncounter.count({ where: { patientId: source.id, organizationId: auth.organizationId } }),
      ]);

      const impactPreview = {
        sourceUhid: source.uhid,
        targetUhid: target.uhid,
        recordsToLinkOrReview: {
          documents: docsCount,
          medicalHistory: historyCount,
          allergies: allergyCount,
          activeConsentsNotAutoTransferred: consentCount,
          activeRepresentativesNotAutoTransferred: repCount,
          clinicalEncountersPreserved: encounterCount,
        },
        safetyNotes: [
          'Old UHID will remain permanently traceable via PatientAlias.',
          'Guardian/representative grants, consents, family links, and portal credentials are NOT auto-merged.',
          'Signed clinical encounters and prescriptions retain original historical attribution.',
        ],
      };

      const created = await prisma.$transaction(async (tx) => {
        const reqRow = await tx.patientMergeRequest.create({
          data: {
            organizationId: auth.organizationId,
            sourcePatientId: source.id,
            targetPatientId: target.id,
            reason: body.reason,
            impactPreview: impactPreview as Prisma.InputJsonValue,
            conflictFlags: conflictFlags as Prisma.InputJsonValue,
            status: 'PENDING',
            requestedBy: auth.userId,
          },
        });
        await auditService.record({
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'PATIENT_MERGE_REQUESTED',
          entityType: 'PatientMergeRequest',
          entityId: reqRow.id,
          requestId: getAuditMeta(req, res).requestId,
          metadata: { sourcePatientId: source.id, targetPatientId: target.id, conflictFlags },
        }, tx);
        await patientEventsService.publish({
          organizationId: auth.organizationId,
          eventType: 'PATIENT_MERGE_REQUESTED',
          entityType: 'PatientMergeRequest',
          entityId: reqRow.id,
          payload: { sourceUhid: source.uhid, targetUhid: target.uhid, conflictCount: conflictFlags.length },
        }, tx);
        return reqRow;
      });

      sendSuccess(res, 201, 'Patient merge request created with impact preview (separate reviewer approval required)', created);
    } catch (err) {
      next(err);
    }
  },
);

// Step 2: Approve & execute transaction-safe merge (NO self-approval, row-locked, cycle-safe!)
patientMergeRouter.post(
  '/:id/approve',
  validate({
    params: z.object({ id: z.string().uuid() }),
    body: z.object({ reviewNotes: z.string().trim().min(5).max(500) }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const mergeId = getParam(req, 'id');
      const body = getValidatedBody<{ reviewNotes: string }>(req, res);
      const meta = getAuditMeta(req, res);
      await patientAccessService.assertCapability(auth, 'PATIENT_MERGE_APPROVE', 'WRITE');

      const result = await prisma.$transaction(async (tx) => {
        const lockedReq = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id" FROM "patient_merge_requests"
          WHERE "id" = ${mergeId}::uuid AND "organization_id" = ${auth.organizationId}::uuid
          FOR UPDATE
        `;
        if (lockedReq.length === 0) throw ApiError.notFound('Merge request not found', 'MERGE_REQUEST_NOT_FOUND');

        const reqRow = await tx.patientMergeRequest.findUniqueOrThrow({ where: { id: mergeId } });
        if (reqRow.status !== 'PENDING') {
          throw ApiError.conflict(`Merge request cannot be approved from status ${reqRow.status}`, 'INVALID_MERGE_STATUS');
        }
        // STRICT maker-checker rule: requester CANNOT self-approve!
        if (reqRow.requestedBy === auth.userId) {
          throw ApiError.forbidden('Self-approval of patient merges is forbidden. A separate authorized reviewer must approve.', 'SELF_APPROVAL_FORBIDDEN');
        }

        // Lock both patient rows in deterministic UUID order to prevent deadlocks & conflicting merges
        const [firstId, secondId] =
          reqRow.sourcePatientId < reqRow.targetPatientId
            ? [reqRow.sourcePatientId, reqRow.targetPatientId]
            : [reqRow.targetPatientId, reqRow.sourcePatientId];
        await tx.$queryRaw`
          SELECT "id" FROM "patients"
          WHERE "id" IN (${firstId}::uuid, ${secondId}::uuid)
            AND "organization_id" = ${auth.organizationId}::uuid
          ORDER BY "id"
          FOR UPDATE
        `;

        const [source, target] = await Promise.all([
          tx.patient.findUniqueOrThrow({ where: { id: reqRow.sourcePatientId } }),
          tx.patient.findUniqueOrThrow({ where: { id: reqRow.targetPatientId } }),
        ]);

        if (source.patientStatus === 'MERGED' || target.patientStatus === 'MERGED') {
          await tx.patientMergeRequest.update({
            where: { id: mergeId },
            data: { status: 'BLOCKED', reviewedBy: auth.userId, reviewedAt: new Date(), reviewNotes: 'Blocked: one of the records was already merged concurrently.' },
          });
          throw ApiError.conflict('Cannot execute merge: one of the patient records is already merged', 'MERGE_CONFLICT');
        }

        // Prevent merge cycles
        const reverseAlias = await tx.patientAlias.findFirst({
          where: { oldPatientId: target.id, canonicalPatientId: source.id },
        });
        if (reverseAlias) {
          throw ApiError.conflict('Merge cycle detected', 'MERGE_CYCLE_ERROR');
        }

        // Check if different portal accounts exist — block automatic merge if conflicting!
        if (source.portalAccountRef && target.portalAccountRef && source.portalAccountRef !== target.portalAccountRef) {
          await tx.patientMergeRequest.update({
            where: { id: mergeId },
            data: { status: 'BLOCKED', reviewedBy: auth.userId, reviewedAt: new Date(), reviewNotes: 'Blocked: distinct portal accounts must be reconciled manually.' },
          });
          throw ApiError.conflict('Merge blocked due to conflicting portal accounts', 'MERGE_PORTAL_CONFLICT');
        }

        // Safely move non-authorization clinical history/docs/allergies/branches to canonical patient
        // NOTE: Do NOT automatically transfer guardian/representative grants, consents, family links, or portal credentials!
        const [movedDocs, movedHist, movedAllergies, movedAddresses, movedEmergency] = await Promise.all([
          tx.patientDocument.updateMany({ where: { patientId: source.id }, data: { patientId: target.id } }),
          tx.patientMedicalHistory.updateMany({ where: { patientId: source.id }, data: { patientId: target.id } }),
          tx.patientAllergy.updateMany({ where: { patientId: source.id }, data: { patientId: target.id } }),
          tx.patientAddress.updateMany({ where: { patientId: source.id, isPrimary: false }, data: { patientId: target.id } }),
          tx.patientEmergencyContact.updateMany({ where: { patientId: source.id, isPrimary: false }, data: { patientId: target.id } }),
        ]);

        // Mark source patient as restricted MERGED alias (NEVER deleted!)
        await tx.patient.update({
          where: { id: source.id },
          data: {
            patientStatus: 'MERGED',
            canonicalPatientId: target.id,
            updatedBy: auth.userId,
            version: { increment: 1 },
          },
        });
        await tx.patientStatusHistory.create({
          data: {
            organizationId: auth.organizationId,
            patientId: source.id,
            previousStatus: source.patientStatus,
            newStatus: 'MERGED',
            reason: `Merged into canonical UHID ${target.uhid} (mergeRequest: ${mergeId})`,
            changedBy: auth.userId,
          },
        });

        // Re-point any existing aliases pointing to source so chains stay flat
        await tx.patientAlias.updateMany({
          where: { canonicalPatientId: source.id, organizationId: auth.organizationId },
          data: { canonicalPatientId: target.id },
        });

        const execution = await tx.patientMergeExecution.create({
          data: {
            organizationId: auth.organizationId,
            mergeRequestId: mergeId,
            sourceUhid: source.uhid,
            targetUhid: target.uhid,
            movedCounts: {
              documents: movedDocs.count,
              medicalHistory: movedHist.count,
              allergies: movedAllergies.count,
              nonPrimaryAddresses: movedAddresses.count,
              nonPrimaryEmergencyContacts: movedEmergency.count,
              guardiansAutoTransferred: 0,
              consentsAutoTransferred: 0,
              familyLinksAutoTransferred: 0,
            },
            preservedNotes:
              'Original UHID preserved via PatientAlias. Signed clinical encounters/prescriptions preserve original attribution. Guardian grants, consents, family links, and portal accounts were NOT auto-merged.',
            executedBy: auth.userId,
          },
        });

        await tx.patientAlias.create({
          data: {
            organizationId: auth.organizationId,
            oldPatientId: source.id,
            oldUhid: source.uhid,
            canonicalPatientId: target.id,
            mergeExecutionId: execution.id,
          },
        });

        const approvedReq = await tx.patientMergeRequest.update({
          where: { id: mergeId },
          data: {
            status: 'EXECUTED',
            reviewedBy: auth.userId,
            reviewedAt: new Date(),
            reviewNotes: body.reviewNotes,
            version: { increment: 1 },
          },
        });

        await auditService.record({
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'PATIENT_MERGE_EXECUTED',
          entityType: 'PatientMergeRequest',
          entityId: mergeId,
          requestId: meta.requestId,
          metadata: { sourceUhid: source.uhid, targetUhid: target.uhid, executionId: execution.id },
        }, tx);
        await patientEventsService.publish({
          organizationId: auth.organizationId,
          eventType: 'PATIENT_RECORDS_MERGED',
          entityType: 'PatientMergeExecution',
          entityId: execution.id,
          eventKey: `PATIENT_MERGED:${execution.id}`,
          payload: { sourcePatientId: source.id, targetPatientId: target.id, sourceUhid: source.uhid, targetUhid: target.uhid },
        }, tx);

        return { request: approvedReq, execution };
      });

      sendSuccess(res, 200, 'Patient records merged safely (old UHID preserved as alias)', result);
    } catch (err) {
      next(err);
    }
  },
);

patientMergeRouter.post(
  '/:id/reject',
  validate({
    params: z.object({ id: z.string().uuid() }),
    body: z.object({ reviewNotes: z.string().trim().min(5).max(500) }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const mergeId = getParam(req, 'id');
      const body = getValidatedBody<{ reviewNotes: string }>(req, res);
      await patientAccessService.assertCapability(auth, 'PATIENT_MERGE_APPROVE', 'WRITE');

      const existing = await prisma.patientMergeRequest.findFirst({
        where: { id: mergeId, organizationId: auth.organizationId },
      });
      if (!existing) throw ApiError.notFound('Merge request not found', 'MERGE_REQUEST_NOT_FOUND');
      if (existing.status !== 'PENDING') {
        throw ApiError.conflict(`Cannot reject merge request in status ${existing.status}`, 'INVALID_MERGE_STATUS');
      }
      const updated = await prisma.patientMergeRequest.update({
        where: { id: mergeId },
        data: { status: 'REJECTED', reviewedBy: auth.userId, reviewedAt: new Date(), reviewNotes: body.reviewNotes },
      });
      await auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'PATIENT_MERGE_REJECTED',
        entityType: 'PatientMergeRequest',
        entityId: mergeId,
        requestId: getAuditMeta(req, res).requestId,
      });
      sendSuccess(res, 200, 'Patient merge request rejected', updated);
    } catch (err) {
      next(err);
    }
  },
);
