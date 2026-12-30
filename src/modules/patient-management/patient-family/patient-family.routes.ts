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
import { isPrismaUniqueError } from '../patient.constants.js';
import { getAuditMeta, getAuth, getParam, getValidatedBody } from '../patient.helpers.js';

const relationshipEnum = z.enum([
  'FATHER',
  'MOTHER',
  'SON',
  'DAUGHTER',
  'SPOUSE',
  'BROTHER',
  'SISTER',
  'GUARDIAN',
  'DEPENDENT',
  'OTHER',
]);

export const patientFamilyNestedRouter = Router();
patientFamilyNestedRouter.use(authenticate, requireOnboardedUser);

patientFamilyNestedRouter.get(
  '/:patientId/family',
  validate({ params: z.object({ patientId: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_READ', 'READ');

      const [outgoing, incoming] = await Promise.all([
        prisma.patientFamilyRelationship.findMany({
          where: { organizationId: auth.organizationId, fromPatientId: patientId, isActive: true },
          include: {
            toPatient: {
              select: { id: true, uhid: true, displayName: true, gender: true, patientStatus: true },
            },
          },
          orderBy: { createdAt: 'desc' },
        }),
        prisma.patientFamilyRelationship.findMany({
          where: { organizationId: auth.organizationId, toPatientId: patientId, isActive: true },
          include: {
            fromPatient: {
              select: { id: true, uhid: true, displayName: true, gender: true, patientStatus: true },
            },
          },
          orderBy: { createdAt: 'desc' },
        }),
      ]);

      sendSuccess(res, 200, 'Family relationships fetched (does NOT imply medical record access)', {
        outgoing,
        incoming,
      });
    } catch (err) {
      next(err);
    }
  },
);

patientFamilyNestedRouter.post(
  '/:patientId/family',
  validate({
    params: z.object({ patientId: z.string().uuid() }),
    body: z.object({
      toPatientId: z.string().uuid(),
      relationshipType: relationshipEnum,
      sharedContactRef: z.string().trim().max(120).optional(),
      remarks: z.string().trim().max(500).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const fromPatientId = getParam(req, 'patientId');
      const body = getValidatedBody<{
        toPatientId: string;
        relationshipType: z.infer<typeof relationshipEnum>;
        sharedContactRef?: string;
        remarks?: string;
      }>(req, res);
      const meta = getAuditMeta(req, res);

      await patientAccessService.assertPatientBranchAccess(auth, fromPatientId, 'PATIENT_FAMILY_MANAGE', 'WRITE');

      if (fromPatientId === body.toPatientId) {
        throw ApiError.validation([{ field: 'toPatientId', message: 'A patient cannot have a family relationship with themselves' }]);
      }

      const target = await prisma.patient.findFirst({
        where: { id: body.toPatientId, organizationId: auth.organizationId },
        select: { id: true, patientStatus: true },
      });
      if (!target) {
        throw ApiError.notFound('Related patient not found in organization', 'PATIENT_NOT_FOUND');
      }

      // Prevent guardian cycles when relationshipType is GUARDIAN
      if (body.relationshipType === 'GUARDIAN') {
        const reverseGuardian = await prisma.patientFamilyRelationship.findFirst({
          where: {
            organizationId: auth.organizationId,
            fromPatientId: body.toPatientId,
            toPatientId: fromPatientId,
            relationshipType: 'GUARDIAN',
            isActive: true,
          },
        });
        if (reverseGuardian) {
          throw ApiError.conflict('Invalid circular guardian relationship detected', 'GUARDIAN_CYCLE_ERROR');
        }
      }

      try {
        const created = await prisma.$transaction(async (tx) => {
          const row = await tx.patientFamilyRelationship.create({
            data: {
              organizationId: auth.organizationId,
              fromPatientId,
              toPatientId: body.toPatientId,
              relationshipType: body.relationshipType,
              sharedContactRef: body.sharedContactRef ?? null,
              remarks: body.remarks ?? null,
              createdBy: auth.userId,
            },
            include: {
              toPatient: { select: { id: true, uhid: true, displayName: true } },
            },
          });
          await auditService.record(
            {
              organizationId: auth.organizationId,
              actorId: auth.userId,
              action: 'PATIENT_FAMILY_RELATIONSHIP_CREATED',
              entityType: 'PatientFamilyRelationship',
              entityId: row.id,
              requestId: meta.requestId,
              metadata: { fromPatientId, toPatientId: body.toPatientId, relationshipType: body.relationshipType },
            },
            tx,
          );
          await patientEventsService.publish(
            {
              organizationId: auth.organizationId,
              eventType: 'PATIENT_FAMILY_RELATIONSHIP_REQUESTED',
              entityType: 'PatientFamilyRelationship',
              entityId: row.id,
              payload: { fromPatientId, toPatientId: body.toPatientId, relationshipType: body.relationshipType },
            },
            tx,
          );
          return row;
        });
        sendSuccess(res, 201, 'Family relationship created (no medical record access granted automatically)', created);
      } catch (err) {
        if (isPrismaUniqueError(err)) {
          throw ApiError.conflict('This active family relationship already exists', 'DUPLICATE_FAMILY_RELATIONSHIP');
        }
        throw err;
      }
    } catch (err) {
      next(err);
    }
  },
);

patientFamilyNestedRouter.patch(
  '/:patientId/family/:id',
  validate({
    params: z.object({ patientId: z.string().uuid(), id: z.string().uuid() }),
    body: z.object({
      relationshipType: relationshipEnum.optional(),
      verificationStatus: z.enum(['UNVERIFIED', 'PARTIALLY_VERIFIED', 'VERIFIED', 'REJECTED']).optional(),
      remarks: z.string().trim().max(500).nullable().optional(),
      remove: z.boolean().optional(),
      removalReason: z.string().trim().max(500).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      const relId = getParam(req, 'id');
      const body = getValidatedBody<Record<string, unknown>>(req, res);
      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_FAMILY_MANAGE', 'WRITE');

      const existing = await prisma.patientFamilyRelationship.findFirst({
        where: { id: relId, organizationId: auth.organizationId, fromPatientId: patientId, isActive: true },
      });
      if (!existing) throw ApiError.notFound('Active family relationship not found', 'FAMILY_RELATIONSHIP_NOT_FOUND');

      const updated = await prisma.patientFamilyRelationship.update({
        where: { id: relId },
        data: {
          ...(body.relationshipType !== undefined ? { relationshipType: body.relationshipType as never } : {}),
          ...(body.verificationStatus !== undefined ? { verificationStatus: body.verificationStatus as never } : {}),
          ...(body.remarks !== undefined ? { remarks: body.remarks as string | null } : {}),
          ...(body.remove
            ? { isActive: false, removedAt: new Date(), removedBy: auth.userId, removalReason: (body.removalReason as string | undefined) ?? 'Removed by authorized staff' }
            : {}),
          updatedBy: auth.userId,
        },
      });
      await auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: body.remove ? 'PATIENT_FAMILY_RELATIONSHIP_REMOVED' : 'PATIENT_FAMILY_RELATIONSHIP_UPDATED',
        entityType: 'PatientFamilyRelationship',
        entityId: relId,
        requestId: getAuditMeta(req, res).requestId,
      });
      sendSuccess(res, 200, body.remove ? 'Family relationship removed' : 'Family relationship updated', updated);
    } catch (err) {
      next(err);
    }
  },
);
