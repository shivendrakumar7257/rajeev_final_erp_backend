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
import { isValidPostalCode } from '../patient.constants.js';
import { getAuditMeta, getAuth, getParam, getValidatedBody } from '../patient.helpers.js';

const addressTypeEnum = z.enum(['CURRENT', 'PERMANENT', 'HOME', 'OFFICE', 'OTHER']);

export const patientAddressesNestedRouter = Router();
patientAddressesNestedRouter.use(authenticate, requireOnboardedUser);

patientAddressesNestedRouter.get(
  '/:patientId/addresses',
  validate({ params: z.object({ patientId: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_READ', 'READ');
      const rows = await prisma.patientAddress.findMany({
        where: { patientId, organizationId: auth.organizationId, archivedAt: null },
        include: { history: { orderBy: { changedAt: 'desc' }, take: 10 } },
        orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
      });
      sendSuccess(res, 200, 'Patient addresses fetched', rows);
    } catch (err) {
      next(err);
    }
  },
);

patientAddressesNestedRouter.post(
  '/:patientId/addresses',
  validate({
    params: z.object({ patientId: z.string().uuid() }),
    body: z.object({
      addressType: addressTypeEnum.optional(),
      addressLine1: z.string().trim().min(2).max(250),
      addressLine2: z.string().trim().max(250).optional(),
      landmark: z.string().trim().max(150).optional(),
      village: z.string().trim().max(120).optional(),
      city: z.string().trim().min(1).max(120),
      district: z.string().trim().max(120).optional(),
      state: z.string().trim().min(1).max(120),
      country: z.string().trim().min(2).max(100).optional(),
      postalCode: z.string().trim().min(3).max(16),
      isPrimary: z.boolean().optional(),
      isPermanent: z.boolean().optional(),
      isCommunicationAddress: z.boolean().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      const body = getValidatedBody<Record<string, unknown>>(req, res);
      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_UPDATE', 'WRITE');

      const country = (body.country as string | undefined) ?? 'India';
      if (!isValidPostalCode(body.postalCode as string, country)) {
        throw ApiError.validation([{ field: 'postalCode', message: `Invalid postal code for ${country}` }]);
      }

      const created = await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`addr:${patientId}`}))`;
        if (body.isPrimary) {
          await tx.patientAddress.updateMany({
            where: { patientId, isPrimary: true, archivedAt: null },
            data: { isPrimary: false, updatedBy: auth.userId },
          });
        }
        const row = await tx.patientAddress.create({
          data: {
            organizationId: auth.organizationId,
            patientId,
            addressType: (body.addressType as never) ?? 'CURRENT',
            addressLine1: (body.addressLine1 as string).trim(),
            addressLine2: (body.addressLine2 as string | undefined)?.trim() || null,
            landmark: (body.landmark as string | undefined)?.trim() || null,
            village: (body.village as string | undefined)?.trim() || null,
            city: (body.city as string).trim(),
            district: (body.district as string | undefined)?.trim() || null,
            state: (body.state as string).trim(),
            country,
            postalCode: (body.postalCode as string).trim(),
            isPrimary: Boolean(body.isPrimary),
            isPermanent: Boolean(body.isPermanent),
            isCommunicationAddress: Boolean(body.isCommunicationAddress),
            createdBy: auth.userId,
          },
        });
        await tx.patientAddressHistory.create({
          data: {
            organizationId: auth.organizationId,
            addressId: row.id,
            patientId,
            action: 'ADDED',
            snapshot: row as unknown as Prisma.InputJsonValue,
            changedBy: auth.userId,
          },
        });
        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'PATIENT_ADDRESS_ADDED',
            entityType: 'PatientAddress',
            entityId: row.id,
            requestId: getAuditMeta(req, res).requestId,
          },
          tx,
        );
        return row;
      });
      sendSuccess(res, 201, 'Patient address added', created);
    } catch (err) {
      next(err);
    }
  },
);

patientAddressesNestedRouter.patch(
  '/:patientId/addresses/:id',
  validate({
    params: z.object({ patientId: z.string().uuid(), id: z.string().uuid() }),
    body: z.object({
      addressType: addressTypeEnum.optional(),
      addressLine1: z.string().trim().min(2).max(250).optional(),
      addressLine2: z.string().trim().max(250).nullable().optional(),
      landmark: z.string().trim().max(150).nullable().optional(),
      village: z.string().trim().max(120).nullable().optional(),
      city: z.string().trim().min(1).max(120).optional(),
      district: z.string().trim().max(120).nullable().optional(),
      state: z.string().trim().min(1).max(120).optional(),
      country: z.string().trim().min(2).max(100).optional(),
      postalCode: z.string().trim().min(3).max(16).optional(),
      isPrimary: z.boolean().optional(),
      isPermanent: z.boolean().optional(),
      isCommunicationAddress: z.boolean().optional(),
      archive: z.boolean().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      const addressId = getParam(req, 'id');
      const body = getValidatedBody<Record<string, unknown>>(req, res);
      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_UPDATE', 'WRITE');

      const updated = await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`addr:${patientId}`}))`;
        const existing = await tx.patientAddress.findFirst({
          where: { id: addressId, patientId, organizationId: auth.organizationId, archivedAt: null },
        });
        if (!existing) throw ApiError.notFound('Address not found', 'ADDRESS_NOT_FOUND');

        const nextCountry = (body.country as string | undefined) ?? existing.country;
        const nextPostal = (body.postalCode as string | undefined) ?? existing.postalCode;
        if (!isValidPostalCode(nextPostal, nextCountry)) {
          throw ApiError.validation([{ field: 'postalCode', message: `Invalid postal code for ${nextCountry}` }]);
        }

        if (body.isPrimary === true && !body.archive) {
          await tx.patientAddress.updateMany({
            where: { patientId, isPrimary: true, archivedAt: null, id: { not: addressId } },
            data: { isPrimary: false, updatedBy: auth.userId },
          });
        }

        const row = await tx.patientAddress.update({
          where: { id: addressId },
          data: {
            ...(body.addressType !== undefined ? { addressType: body.addressType as never } : {}),
            ...(body.addressLine1 !== undefined ? { addressLine1: (body.addressLine1 as string).trim() } : {}),
            ...(body.addressLine2 !== undefined ? { addressLine2: body.addressLine2 as string | null } : {}),
            ...(body.landmark !== undefined ? { landmark: body.landmark as string | null } : {}),
            ...(body.village !== undefined ? { village: body.village as string | null } : {}),
            ...(body.city !== undefined ? { city: (body.city as string).trim() } : {}),
            ...(body.district !== undefined ? { district: body.district as string | null } : {}),
            ...(body.state !== undefined ? { state: (body.state as string).trim() } : {}),
            country: nextCountry,
            postalCode: nextPostal,
            ...(body.isPrimary !== undefined ? { isPrimary: body.archive ? false : Boolean(body.isPrimary) } : {}),
            ...(body.isPermanent !== undefined ? { isPermanent: Boolean(body.isPermanent) } : {}),
            ...(body.isCommunicationAddress !== undefined
              ? { isCommunicationAddress: Boolean(body.isCommunicationAddress) }
              : {}),
            ...(body.archive ? { archivedAt: new Date(), isPrimary: false } : {}),
            updatedBy: auth.userId,
          },
        });
        await tx.patientAddressHistory.create({
          data: {
            organizationId: auth.organizationId,
            addressId,
            patientId,
            action: body.archive ? 'ARCHIVED' : 'UPDATED',
            snapshot: row as unknown as Prisma.InputJsonValue,
            changedBy: auth.userId,
          },
        });
        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: body.archive ? 'PATIENT_ADDRESS_ARCHIVED' : 'PATIENT_ADDRESS_UPDATED',
            entityType: 'PatientAddress',
            entityId: addressId,
            requestId: getAuditMeta(req, res).requestId,
          },
          tx,
        );
        return row;
      });
      sendSuccess(res, 200, body.archive ? 'Patient address archived' : 'Patient address updated', updated);
    } catch (err) {
      next(err);
    }
  },
);
