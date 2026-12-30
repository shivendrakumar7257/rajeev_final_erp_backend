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
import {
  normalizeEmail,
  normalizePhoneNumber,
} from '../patient.constants.js';
import { getAuditMeta, getAuth, getParam, getValidatedBody } from '../patient.helpers.js';

const contactTypeEnum = z.enum(['MOBILE', 'ALTERNATE_MOBILE', 'WHATSAPP', 'EMAIL']);

export const patientContactsNestedRouter = Router();
patientContactsNestedRouter.use(authenticate, requireOnboardedUser);

patientContactsNestedRouter.get(
  '/:patientId/contacts',
  validate({ params: z.object({ patientId: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_READ', 'READ');
      const contacts = await prisma.patientContact.findMany({
        where: { patientId, organizationId: auth.organizationId, status: { not: 'ARCHIVED' } },
        include: { history: { orderBy: { changedAt: 'desc' }, take: 10 } },
        orderBy: [{ contactType: 'asc' }, { isPrimary: 'desc' }, { createdAt: 'asc' }],
      });
      sendSuccess(res, 200, 'Patient contacts fetched', contacts);
    } catch (err) {
      next(err);
    }
  },
);

patientContactsNestedRouter.post(
  '/:patientId/contacts',
  validate({
    params: z.object({ patientId: z.string().uuid() }),
    body: z.object({
      contactType: contactTypeEnum,
      contactValue: z.string().trim().min(5).max(160),
      countryCode: z.string().trim().max(8).optional(),
      isPrimary: z.boolean().optional(),
      isWhatsappEnabled: z.boolean().optional(),
      belongsTo: z.string().trim().max(40).optional(),
      communicationConsent: z.boolean().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      const body = getValidatedBody<{
        contactType: 'MOBILE' | 'ALTERNATE_MOBILE' | 'WHATSAPP' | 'EMAIL';
        contactValue: string;
        countryCode?: string;
        isPrimary?: boolean;
        isWhatsappEnabled?: boolean;
        belongsTo?: string;
        communicationConsent?: boolean;
      }>(req, res);
      const meta = getAuditMeta(req, res);
      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_CONTACT_UPDATE', 'WRITE');

      const norm =
        body.contactType === 'EMAIL'
          ? normalizeEmail(body.contactValue)
          : normalizePhoneNumber(body.contactValue, body.countryCode ?? '+91');
      if (!norm) {
        throw ApiError.validation([{ field: 'contactValue', message: 'Invalid contact format' }]);
      }

      const created = await prisma.$transaction(async (tx) => {
        // Advisory lock serializes concurrent primary contact selection for same patient+type
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`contact:${patientId}:${body.contactType}`}))`;
        if (body.isPrimary) {
          await tx.patientContact.updateMany({
            where: { patientId, contactType: body.contactType, isPrimary: true, status: 'ACTIVE' },
            data: { isPrimary: false, updatedBy: auth.userId },
          });
        }
        const row = await tx.patientContact.create({
          data: {
            organizationId: auth.organizationId,
            patientId,
            contactType: body.contactType,
            contactValue: body.contactValue.trim(),
            normalizedValue: norm,
            countryCode: body.contactType === 'EMAIL' ? null : (body.countryCode ?? '+91'),
            isPrimary: Boolean(body.isPrimary),
            isWhatsappEnabled: Boolean(body.isWhatsappEnabled || body.contactType === 'WHATSAPP'),
            belongsTo: body.belongsTo ?? 'SELF',
            communicationConsent: Boolean(body.communicationConsent),
            createdBy: auth.userId,
          },
        });
        await tx.patientContactHistory.create({
          data: {
            organizationId: auth.organizationId,
            contactId: row.id,
            patientId,
            action: 'ADDED',
            newValue: norm,
            changedBy: auth.userId,
          },
        });
        if (body.isPrimary) {
          if (body.contactType === 'MOBILE') {
            await tx.patient.update({
              where: { id: patientId },
              data: { mobileNumber: body.contactValue.trim(), normalizedMobileNumber: norm, updatedBy: auth.userId },
            });
          } else if (body.contactType === 'EMAIL') {
            await tx.patient.update({
              where: { id: patientId },
              data: { email: body.contactValue.trim(), normalizedEmail: norm, updatedBy: auth.userId },
            });
          } else if (body.contactType === 'WHATSAPP') {
            await tx.patient.update({
              where: { id: patientId },
              data: { whatsappNumber: body.contactValue.trim(), updatedBy: auth.userId },
            });
          }
        }
        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'PATIENT_CONTACT_ADDED',
            entityType: 'PatientContact',
            entityId: row.id,
            requestId: meta.requestId,
            metadata: { patientId, contactType: body.contactType, isPrimary: Boolean(body.isPrimary) },
          },
          tx,
        );
        return row;
      });

      sendSuccess(res, 201, 'Patient contact added', created);
    } catch (err) {
      next(err);
    }
  },
);

patientContactsNestedRouter.patch(
  '/:patientId/contacts/:id',
  validate({
    params: z.object({ patientId: z.string().uuid(), id: z.string().uuid() }),
    body: z.object({
      contactValue: z.string().trim().min(5).max(160).optional(),
      isPrimary: z.boolean().optional(),
      isWhatsappEnabled: z.boolean().optional(),
      belongsTo: z.string().trim().max(40).optional(),
      communicationConsent: z.boolean().optional(),
      status: z.enum(['ACTIVE', 'INACTIVE', 'ARCHIVED']).optional(),
      reason: z.string().trim().max(300).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      const contactId = getParam(req, 'id');
      const body = getValidatedBody<Record<string, unknown>>(req, res);
      const meta = getAuditMeta(req, res);
      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_CONTACT_UPDATE', 'WRITE');

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.patientContact.findFirst({
          where: { id: contactId, patientId, organizationId: auth.organizationId },
        });
        if (!existing) throw ApiError.notFound('Patient contact not found', 'CONTACT_NOT_FOUND');

        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`contact:${patientId}:${existing.contactType}`}))`;

        let nextNorm = existing.normalizedValue;
        let valueChanged = false;
        if (typeof body.contactValue === 'string') {
          const parsed =
            existing.contactType === 'EMAIL'
              ? normalizeEmail(body.contactValue)
              : normalizePhoneNumber(body.contactValue, existing.countryCode ?? '+91');
          if (!parsed) throw ApiError.validation([{ field: 'contactValue', message: 'Invalid contact format' }]);
          nextNorm = parsed;
          valueChanged = parsed !== existing.normalizedValue;
        }

        if (body.isPrimary === true) {
          await tx.patientContact.updateMany({
            where: { patientId, contactType: existing.contactType, isPrimary: true, status: 'ACTIVE', id: { not: contactId } },
            data: { isPrimary: false, updatedBy: auth.userId },
          });
        }

        const nextStatus = (body.status as 'ACTIVE' | 'INACTIVE' | 'ARCHIVED' | undefined) ?? existing.status;

        const row = await tx.patientContact.update({
          where: { id: contactId },
          data: {
            ...(typeof body.contactValue === 'string'
              ? { contactValue: body.contactValue.trim(), normalizedValue: nextNorm }
              : {}),
            // Changing a verified contact MUST invalidate verification immediately!
            ...(valueChanged
              ? { isVerified: false, verifiedAt: null, verificationMethod: null }
              : {}),
            ...(body.isPrimary !== undefined ? { isPrimary: nextStatus === 'ACTIVE' ? Boolean(body.isPrimary) : false } : {}),
            ...(body.isWhatsappEnabled !== undefined ? { isWhatsappEnabled: Boolean(body.isWhatsappEnabled) } : {}),
            ...(body.belongsTo !== undefined ? { belongsTo: body.belongsTo as string } : {}),
            ...(body.communicationConsent !== undefined ? { communicationConsent: Boolean(body.communicationConsent) } : {}),
            status: nextStatus,
            updatedBy: auth.userId,
          },
        });

        await tx.patientContactHistory.create({
          data: {
            organizationId: auth.organizationId,
            contactId,
            patientId,
            action: valueChanged ? 'VALUE_CHANGED_VERIFICATION_RESET' : 'UPDATED',
            previousValue: existing.normalizedValue,
            newValue: nextNorm,
            reason: (body.reason as string | undefined) ?? null,
            changedBy: auth.userId,
          },
        });

        if (row.isPrimary && row.status === 'ACTIVE') {
          if (row.contactType === 'MOBILE') {
            await tx.patient.update({
              where: { id: patientId },
              data: { mobileNumber: row.contactValue, normalizedMobileNumber: row.normalizedValue, updatedBy: auth.userId },
            });
          } else if (row.contactType === 'EMAIL') {
            await tx.patient.update({
              where: { id: patientId },
              data: { email: row.contactValue, normalizedEmail: row.normalizedValue, updatedBy: auth.userId },
            });
          } else if (row.contactType === 'WHATSAPP') {
            await tx.patient.update({
              where: { id: patientId },
              data: { whatsappNumber: row.contactValue, updatedBy: auth.userId },
            });
          }
        }

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'PATIENT_CONTACT_UPDATED',
            entityType: 'PatientContact',
            entityId: contactId,
            requestId: meta.requestId,
            metadata: { patientId, valueChanged, verificationReset: valueChanged && existing.isVerified },
          },
          tx,
        );
        return row;
      });

      sendSuccess(res, 200, 'Patient contact updated', updated);
    } catch (err) {
      next(err);
    }
  },
);
