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
import { getAuditMeta, getAuth, getParam, getValidatedBody } from '../patient.helpers.js';

export const patientBranchesNestedRouter = Router();
patientBranchesNestedRouter.use(authenticate, requireOnboardedUser);

patientBranchesNestedRouter.get(
  '/:patientId/branches',
  validate({ params: z.object({ patientId: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_READ', 'READ');

      const rows = await prisma.patientBranchRelationship.findMany({
        where: { patientId, organizationId: auth.organizationId },
        include: { branch: { select: { id: true, branchCode: true, branchName: true, isActive: true } } },
        orderBy: [{ isRegistrationBranch: 'desc' }, { firstVisitedAt: 'asc' }],
      });
      sendSuccess(res, 200, 'Patient branch relationships fetched', rows);
    } catch (err) {
      next(err);
    }
  },
);

// Link existing organization patient to another authorized branch (keeps the SAME permanent UHID!)
patientBranchesNestedRouter.post(
  '/:patientId/branches',
  validate({
    params: z.object({ patientId: z.string().uuid() }),
    body: z.object({
      branchId: z.string().uuid(),
      relationshipType: z.enum(['TREATMENT', 'REFERRAL']).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      const body = getValidatedBody<{ branchId: string; relationshipType?: 'TREATMENT' | 'REFERRAL' }>(req, res);
      await patientAccessService.assertCapability(auth, 'PATIENT_BRANCH_ACCESS', 'WRITE', body.branchId);

      const [patient, branch] = await Promise.all([
        prisma.patient.findFirst({
          where: { id: patientId, organizationId: auth.organizationId },
          select: { id: true, uhid: true, patientStatus: true },
        }),
        prisma.branch.findFirst({
          where: { id: body.branchId, organizationId: auth.organizationId, isActive: true, deletedAt: null },
          select: { id: true, branchCode: true, branchName: true },
        }),
      ]);
      if (!patient) throw ApiError.notFound('Patient not found in organization', 'PATIENT_NOT_FOUND');
      if (!branch) throw ApiError.notFound('Active branch not found in organization', 'BRANCH_NOT_FOUND');
      if (patient.patientStatus === 'MERGED') {
        throw ApiError.conflict('Cannot link a merged alias patient to a branch', 'PATIENT_MERGED_READ_ONLY');
      }

      const rel = await prisma.patientBranchRelationship.upsert({
        where: { patientId_branchId: { patientId, branchId: body.branchId } },
        create: {
          organizationId: auth.organizationId,
          patientId,
          branchId: body.branchId,
          isRegistrationBranch: false,
          relationshipType: body.relationshipType ?? 'TREATMENT',
          linkedBy: auth.userId,
        },
        update: { status: 'ACTIVE', lastVisitedAt: new Date() },
        include: { branch: { select: { id: true, branchCode: true, branchName: true } } },
      });

      await auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'PATIENT_BRANCH_LINKED',
        entityType: 'PatientBranchRelationship',
        entityId: rel.id,
        requestId: getAuditMeta(req, res).requestId,
        metadata: { patientId, uhid: patient.uhid, branchId: body.branchId },
      });

      sendSuccess(res, 200, 'Patient linked to branch (permanent UHID preserved)', {
        uhid: patient.uhid,
        relationship: rel,
      });
    } catch (err) {
      next(err);
    }
  },
);

// Explicit doctor-patient care relationship management (required for Phase 16 Doctor clinical access!)
patientBranchesNestedRouter.get(
  '/:patientId/care-relationships',
  validate({ params: z.object({ patientId: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_READ', 'READ');

      const rows = await prisma.patientCareRelationship.findMany({
        where: { patientId, organizationId: auth.organizationId },
        include: {
          doctor: { select: { id: true, doctorCode: true, professionalDisplayName: true } },
          branch: { select: { id: true, branchCode: true, branchName: true } },
        },
        orderBy: { createdAt: 'desc' },
      });
      sendSuccess(res, 200, 'Patient care relationships fetched', rows);
    } catch (err) {
      next(err);
    }
  },
);

patientBranchesNestedRouter.post(
  '/:patientId/care-relationships',
  validate({
    params: z.object({ patientId: z.string().uuid() }),
    body: z.object({
      doctorId: z.string().uuid(),
      branchId: z.string().uuid(),
      sourceType: z.enum(['ASSIGNED', 'APPOINTMENT', 'REFERRAL']).optional(),
      sourceRefId: z.string().trim().max(120).optional(),
      validUntil: z.string().datetime().optional(),
      reason: z.string().trim().max(500).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      const body = getValidatedBody<{
        doctorId: string;
        branchId: string;
        sourceType?: 'ASSIGNED' | 'APPOINTMENT' | 'REFERRAL';
        sourceRefId?: string;
        validUntil?: string;
        reason?: string;
      }>(req, res);

      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_BRANCH_ACCESS', 'WRITE');

      const [doctor, branch] = await Promise.all([
        prisma.doctorProfile.findFirst({
          where: { id: body.doctorId, organizationId: auth.organizationId, profileStatus: 'ACTIVE', archivedAt: null },
          select: { id: true, doctorCode: true },
        }),
        prisma.branch.findFirst({
          where: { id: body.branchId, organizationId: auth.organizationId, isActive: true, deletedAt: null },
          select: { id: true },
        }),
      ]);
      if (!doctor) throw ApiError.notFound('Active doctor profile not found in organization', 'DOCTOR_NOT_FOUND');
      if (!branch) throw ApiError.notFound('Active branch not found in organization', 'BRANCH_NOT_FOUND');

      const rel = await prisma.$transaction(async (tx) => {
        // Ensure patient is linked to treatment branch as well
        await tx.patientBranchRelationship.upsert({
          where: { patientId_branchId: { patientId, branchId: body.branchId } },
          create: {
            organizationId: auth.organizationId,
            patientId,
            branchId: body.branchId,
            relationshipType: 'TREATMENT',
            linkedBy: auth.userId,
          },
          update: { status: 'ACTIVE', lastVisitedAt: new Date() },
        });
        const created = await tx.patientCareRelationship.create({
          data: {
            organizationId: auth.organizationId,
            patientId,
            doctorId: body.doctorId,
            branchId: body.branchId,
            sourceType: body.sourceType ?? 'ASSIGNED',
            sourceRefId: body.sourceRefId ?? null,
            validUntil: body.validUntil ? new Date(body.validUntil) : null,
            reason: body.reason ?? null,
            status: 'ACTIVE',
            grantedBy: auth.userId,
          },
        });
        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'PATIENT_CARE_RELATIONSHIP_GRANTED',
            entityType: 'PatientCareRelationship',
            entityId: created.id,
            requestId: getAuditMeta(req, res).requestId,
            metadata: { patientId, doctorId: body.doctorId, branchId: body.branchId },
          },
          tx,
        );
        return created;
      });

      sendSuccess(res, 201, 'Doctor care relationship granted', rel);
    } catch (err) {
      next(err);
    }
  },
);

patientBranchesNestedRouter.post(
  '/:patientId/care-relationships/:id/revoke',
  validate({
    params: z.object({ patientId: z.string().uuid(), id: z.string().uuid() }),
    body: z.object({ reason: z.string().trim().min(3).max(500).optional() }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      const relId = getParam(req, 'id');
      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_BRANCH_ACCESS', 'WRITE');

      const updated = await prisma.patientCareRelationship.updateMany({
        where: { id: relId, patientId, organizationId: auth.organizationId, status: 'ACTIVE' },
        data: { status: 'REVOKED', revokedAt: new Date(), revokedBy: auth.userId },
      });
      if (updated.count === 0) throw ApiError.notFound('Active care relationship not found', 'CARE_RELATIONSHIP_NOT_FOUND');

      await auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'PATIENT_CARE_RELATIONSHIP_REVOKED',
        entityType: 'PatientCareRelationship',
        entityId: relId,
        requestId: getAuditMeta(req, res).requestId,
      });
      sendSuccess(res, 200, 'Doctor care relationship revoked', { revoked: true });
    } catch (err) {
      next(err);
    }
  },
);
