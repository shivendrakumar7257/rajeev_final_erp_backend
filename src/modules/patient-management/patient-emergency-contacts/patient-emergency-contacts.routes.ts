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

export const patientEmergencyContactsNestedRouter = Router();
patientEmergencyContactsNestedRouter.use(authenticate, requireOnboardedUser);

patientEmergencyContactsNestedRouter.get(
  '/:patientId/emergency-contacts',
  validate({ params: z.object({ patientId: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_READ', 'READ');
      const rows = await prisma.patientEmergencyContact.findMany({
        where: { patientId, organizationId: auth.organizationId, archivedAt: null },
        orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
      });
      sendSuccess(res, 200, 'Emergency contacts fetched', rows);
    } catch (err) {
      next(err);
    }
  },
);

patientEmergencyContactsNestedRouter.post(
  '/:patientId/emergency-contacts',
  validate({
    params: z.object({ patientId: z.string().uuid() }),
    body: z.object({
      name: z.string().trim().min(1).max(150),
      relationship: z.string().trim().min(1).max(80),
      mobile: z.string().trim().min(7).max(20),
      alternateMobile: z.string().trim().min(7).max(20).optional(),
      email: z.string().trim().email().optional(),
      address: z.string().trim().max(500).optional(),
      isPrimary: z.boolean().optional(),
      remarks: z.string().trim().max(500).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      const body = getValidatedBody<Record<string, unknown>>(req, res);
      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_UPDATE', 'WRITE');

      const created = await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`ec:${patientId}`}))`;
        if (body.isPrimary) {
          await tx.patientEmergencyContact.updateMany({
            where: { patientId, isPrimary: true, archivedAt: null },
            data: { isPrimary: false, updatedBy: auth.userId },
          });
        }
        const row = await tx.patientEmergencyContact.create({
          data: {
            organizationId: auth.organizationId,
            patientId,
            name: (body.name as string).trim(),
            relationship: (body.relationship as string).trim(),
            mobile: (body.mobile as string).trim(),
            alternateMobile: (body.alternateMobile as string | undefined)?.trim() || null,
            email: (body.email as string | undefined)?.trim() || null,
            address: (body.address as string | undefined)?.trim() || null,
            isPrimary: Boolean(body.isPrimary),
            remarks: (body.remarks as string | undefined)?.trim() || null,
            createdBy: auth.userId,
          },
        });
        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'PATIENT_EMERGENCY_CONTACT_ADDED',
            entityType: 'PatientEmergencyContact',
            entityId: row.id,
            requestId: getAuditMeta(req, res).requestId,
          },
          tx,
        );
        return row;
      });
      sendSuccess(res, 201, 'Emergency contact added', created);
    } catch (err) {
      next(err);
    }
  },
);

patientEmergencyContactsNestedRouter.patch(
  '/:patientId/emergency-contacts/:id',
  validate({
    params: z.object({ patientId: z.string().uuid(), id: z.string().uuid() }),
    body: z.object({
      name: z.string().trim().min(1).max(150).optional(),
      relationship: z.string().trim().min(1).max(80).optional(),
      mobile: z.string().trim().min(7).max(20).optional(),
      alternateMobile: z.string().trim().min(7).max(20).nullable().optional(),
      email: z.string().trim().email().nullable().optional(),
      address: z.string().trim().max(500).nullable().optional(),
      isPrimary: z.boolean().optional(),
      remarks: z.string().trim().max(500).nullable().optional(),
      archive: z.boolean().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      const ecId = getParam(req, 'id');
      const body = getValidatedBody<Record<string, unknown>>(req, res);
      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_UPDATE', 'WRITE');

      const updated = await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`ec:${patientId}`}))`;
        const existing = await tx.patientEmergencyContact.findFirst({
          where: { id: ecId, patientId, organizationId: auth.organizationId, archivedAt: null },
        });
        if (!existing) throw ApiError.notFound('Emergency contact not found', 'EMERGENCY_CONTACT_NOT_FOUND');

        if (body.isPrimary === true && !body.archive) {
          await tx.patientEmergencyContact.updateMany({
            where: { patientId, isPrimary: true, archivedAt: null, id: { not: ecId } },
            data: { isPrimary: false, updatedBy: auth.userId },
          });
        }
        const row = await tx.patientEmergencyContact.update({
          where: { id: ecId },
          data: {
            ...(body.name !== undefined ? { name: (body.name as string).trim() } : {}),
            ...(body.relationship !== undefined ? { relationship: (body.relationship as string).trim() } : {}),
            ...(body.mobile !== undefined ? { mobile: (body.mobile as string).trim() } : {}),
            ...(body.alternateMobile !== undefined ? { alternateMobile: body.alternateMobile as string | null } : {}),
            ...(body.email !== undefined ? { email: body.email as string | null } : {}),
            ...(body.address !== undefined ? { address: body.address as string | null } : {}),
            ...(body.remarks !== undefined ? { remarks: body.remarks as string | null } : {}),
            ...(body.isPrimary !== undefined ? { isPrimary: body.archive ? false : Boolean(body.isPrimary) } : {}),
            ...(body.archive ? { archivedAt: new Date(), isPrimary: false } : {}),
            updatedBy: auth.userId,
          },
        });
        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: body.archive ? 'PATIENT_EMERGENCY_CONTACT_REMOVED' : 'PATIENT_EMERGENCY_CONTACT_UPDATED',
            entityType: 'PatientEmergencyContact',
            entityId: ecId,
            requestId: getAuditMeta(req, res).requestId,
          },
          tx,
        );
        return row;
      });
      sendSuccess(res, 200, body.archive ? 'Emergency contact removed' : 'Emergency contact updated', updated);
    } catch (err) {
      next(err);
    }
  },
);
