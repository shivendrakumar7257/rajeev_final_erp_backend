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
import { doctorAccessService } from '../doctor-access/doctor-access.service.js';
import { isPrismaUniqueError } from '../doctor.constants.js';
import { getAuditMeta, getAuth, getParam, getValidatedBody, getValidatedQuery } from '../doctor.helpers.js';

const sectionSchema = z.array(z.record(z.string(), z.unknown())).min(1);

export const doctorTemplatesRouter = Router();
doctorTemplatesRouter.use(authenticate, requireOnboardedUser);

doctorTemplatesRouter.post(
  '/',
  validate({
    body: z.object({
      templateCode: z.string().min(2).max(60),
      name: z.string().min(2).max(160),
      description: z.string().max(1000).optional(),
      templateType: z.enum([
        'CONSULTATION',
        'HOMOEOPATHY_CASE_TAKING',
        'CLINICAL_EXAMINATION',
        'PRESCRIPTION',
        'INVESTIGATION_REQUEST',
        'FOLLOW_UP',
        'GENERAL_ADVICE',
      ]),
      ownershipScope: z.enum(['ORGANIZATION', 'BRANCH', 'DOCTOR']).optional(),
      branchId: z.string().uuid().optional(),
      doctorId: z.string().uuid().optional(),
      sections: sectionSchema,
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const body = getValidatedBody<{
        templateCode: string;
        name: string;
        description?: string;
        templateType:
          | 'CONSULTATION'
          | 'HOMOEOPATHY_CASE_TAKING'
          | 'CLINICAL_EXAMINATION'
          | 'PRESCRIPTION'
          | 'INVESTIGATION_REQUEST'
          | 'FOLLOW_UP'
          | 'GENERAL_ADVICE';
        ownershipScope?: 'ORGANIZATION' | 'BRANCH' | 'DOCTOR';
        branchId?: string;
        doctorId?: string;
        sections: Array<Record<string, unknown>>;
      }>(req, res);
      await doctorAccessService.assertCapability(auth, 'DOCTOR_TEMPLATE_MANAGE', 'WRITE', body.branchId);

      try {
        const created = await prisma.$transaction(async (tx) => {
          const tpl = await tx.doctorClinicalTemplate.create({
            data: {
              organizationId: auth.organizationId,
              branchId: body.branchId ?? null,
              doctorId: body.doctorId ?? null,
              templateCode: body.templateCode.trim().toUpperCase(),
              name: body.name.trim(),
              description: body.description?.trim() ?? null,
              templateType: body.templateType,
              ownershipScope: body.ownershipScope ?? 'ORGANIZATION',
              currentVersion: 1,
              createdBy: auth.userId,
              versions: {
                create: {
                  version: 1,
                  sections: body.sections as Prisma.InputJsonValue,
                  isPublished: false,
                  createdBy: auth.userId,
                },
              },
            },
            include: { versions: true },
          });
          await auditService.record(
            {
              organizationId: auth.organizationId,
              actorId: auth.userId,
              action: 'DOCTOR_TEMPLATE_CREATED',
              entityType: 'DoctorClinicalTemplate',
              entityId: tpl.id,
              requestId: getAuditMeta(req, res).requestId,
            },
            tx,
          );
          return tpl;
        });
        sendSuccess(res, 201, 'Clinical template created', created);
      } catch (err) {
        if (isPrismaUniqueError(err)) {
          throw ApiError.conflict('Template code already exists', 'TEMPLATE_DUPLICATE');
        }
        throw err;
      }
    } catch (err) {
      next(err);
    }
  },
);

doctorTemplatesRouter.get(
  '/',
  validate({
    query: z.object({
      templateType: z
        .enum([
          'CONSULTATION',
          'HOMOEOPATHY_CASE_TAKING',
          'CLINICAL_EXAMINATION',
          'PRESCRIPTION',
          'INVESTIGATION_REQUEST',
          'FOLLOW_UP',
          'GENERAL_ADVICE',
        ])
        .optional(),
      includeArchived: z.coerce.boolean().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      await doctorAccessService.assertCapability(auth, 'DOCTOR_PROFILE_READ', 'READ');
      const q = getValidatedQuery<{ templateType?: string; includeArchived?: boolean }>(res);
      const templates = await prisma.doctorClinicalTemplate.findMany({
        where: {
          organizationId: auth.organizationId,
          ...(q.includeArchived ? {} : { archivedAt: null }),
          ...(q.templateType
            ? { templateType: q.templateType as Prisma.EnumDoctorTemplateTypeFilter }
            : {}),
        },
        include: { versions: { orderBy: { version: 'desc' }, take: 5 } },
        orderBy: { name: 'asc' },
      });
      sendSuccess(res, 200, 'Clinical templates fetched', { templates });
    } catch (err) {
      next(err);
    }
  },
);

doctorTemplatesRouter.post(
  '/:id/versions',
  validate({
    params: z.object({ id: z.string().uuid() }),
    body: z.object({ sections: sectionSchema, publish: z.boolean().optional() }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const body = getValidatedBody<{ sections: Array<Record<string, unknown>>; publish?: boolean }>(req, res);
      await doctorAccessService.assertCapability(auth, 'DOCTOR_TEMPLATE_MANAGE', 'WRITE');
      const tpl = await prisma.doctorClinicalTemplate.findFirst({
        where: { id: getParam(req, 'id'), organizationId: auth.organizationId },
      });
      if (!tpl) throw ApiError.notFound('Template not found', 'TEMPLATE_NOT_FOUND');

      const nextVer = tpl.currentVersion + 1;
      const version = await prisma.$transaction(async (tx) => {
        const v = await tx.doctorClinicalTemplateVersion.create({
          data: {
            templateId: tpl.id,
            version: nextVer,
            sections: body.sections as Prisma.InputJsonValue,
            isPublished: Boolean(body.publish),
            publishedAt: body.publish ? new Date() : null,
            publishedBy: body.publish ? auth.userId : null,
            createdBy: auth.userId,
          },
        });
        await tx.doctorClinicalTemplate.update({
          where: { id: tpl.id },
          data: { currentVersion: nextVer, updatedBy: auth.userId },
        });
        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: body.publish ? 'DOCTOR_TEMPLATE_PUBLISHED' : 'DOCTOR_TEMPLATE_UPDATED',
            entityType: 'DoctorClinicalTemplate',
            entityId: tpl.id,
            requestId: getAuditMeta(req, res).requestId,
            metadata: { version: nextVer },
          },
          tx,
        );
        return v;
      });
      sendSuccess(res, 201, 'Template version created (historical clinical records unchanged)', version);
    } catch (err) {
      next(err);
    }
  },
);

doctorTemplatesRouter.post(
  '/:id/archive',
  validate({ params: z.object({ id: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      await doctorAccessService.assertCapability(auth, 'DOCTOR_TEMPLATE_MANAGE', 'WRITE');
      const updated = await prisma.doctorClinicalTemplate.updateMany({
        where: { id: getParam(req, 'id'), organizationId: auth.organizationId },
        data: { status: 'ARCHIVED', archivedAt: new Date(), updatedBy: auth.userId },
      });
      if (updated.count === 0) throw ApiError.notFound('Template not found', 'TEMPLATE_NOT_FOUND');
      sendSuccess(res, 200, 'Template archived', { archived: true });
    } catch (err) {
      next(err);
    }
  },
);

doctorTemplatesRouter.post(
  '/:id/restore',
  validate({ params: z.object({ id: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      await doctorAccessService.assertCapability(auth, 'DOCTOR_TEMPLATE_MANAGE', 'WRITE');
      const updated = await prisma.doctorClinicalTemplate.updateMany({
        where: { id: getParam(req, 'id'), organizationId: auth.organizationId },
        data: { status: 'ACTIVE', archivedAt: null, updatedBy: auth.userId },
      });
      if (updated.count === 0) throw ApiError.notFound('Template not found', 'TEMPLATE_NOT_FOUND');
      sendSuccess(res, 200, 'Template restored', { restored: true });
    } catch (err) {
      next(err);
    }
  },
);
