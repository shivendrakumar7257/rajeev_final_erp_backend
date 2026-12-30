import PDFDocument from 'pdfkit';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../../config/database.js';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { ApiError } from '../../../utils/apiError.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { auditService } from '../../audit/audit.service.js';
import { resolveUnicodeFonts } from '../../hrms/id-cards/id-card.pdf.js';
import { patientAccessService } from '../patient-access/patient-access.service.js';
import { patientEventsService } from '../patient-notifications/patient-events.service.js';
import { getAuditMeta, getAuth, getParam, getValidatedBody } from '../patient.helpers.js';

const consentCategoryEnum = z.enum([
  'REGISTRATION_ACKNOWLEDGMENT',
  'CLINICAL_TREATMENT',
  'DATA_SHARING',
  'ONLINE_CONSULTATION',
  'FAMILY_REPRESENTATIVE',
  'WHATSAPP_COMMUNICATION',
  'EMAIL_COMMUNICATION',
  'SMS_COMMUNICATION',
  'CLINICAL_PHOTOGRAPHY',
  'MARKETING_COMMUNICATION',
  'PHOTO_PUBLICATION',
]);

const consentMethodEnum = z.enum([
  'DIGITAL_SIGNATURE',
  'PAPER_SIGNED',
  'VERBAL_RECORDED',
  'OTP_CONFIRMED',
  'PORTAL_ACCEPTED',
  'REPRESENTATIVE_SIGNED',
]);

export async function generateConsentPdfBuffer(data: {
  organizationName: string;
  organizationAddress?: string | null;
  patientName: string;
  uhid: string;
  consentType: string;
  consentPurpose: string;
  consentTextSnapshot: string;
  language: string;
  consentMethod: string;
  grantedBy: string;
  grantedAtIso: string;
  status: string;
  withdrawnAtIso?: string | null;
  withdrawalReason?: string | null;
  templateVersion?: number | null;
  isSample?: boolean;
}): Promise<Buffer> {
  const fonts = resolveUnicodeFonts();
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.registerFont('Regular', fonts.regular);
    doc.registerFont('Bold', fonts.bold);

    if (data.isSample) {
      doc.save().font('Bold').fontSize(40).fillColor('#E2E8F0').rotate(-30, { origin: [300, 420] })
        .text('SAMPLE — FICTIONAL', 120, 400, { align: 'center' }).restore();
    }

    doc.font('Bold').fontSize(16).fillColor('#0F4C81').text(data.organizationName, { align: 'center' });
    if (data.organizationAddress) {
      doc.font('Regular').fontSize(9).fillColor('#475569').text(data.organizationAddress, { align: 'center' });
    }
    doc.moveDown(0.8);
    doc.font('Bold').fontSize(13).fillColor('#0F172A').text('PATIENT CONSENT RECORD', { align: 'center' });
    doc.moveTo(48, doc.y + 4).lineTo(547, doc.y + 4).strokeColor('#CBD5E1').stroke();
    doc.moveDown(1);

    const row = (label: string, val: string) => {
      doc.font('Bold').fontSize(9.5).fillColor('#334155').text(`${label}: `, { continued: true });
      doc.font('Regular').fillColor('#0F172A').text(val);
    };
    row('Patient Name', data.patientName);
    row('UHID', data.uhid);
    row('Consent Category', data.consentType);
    row('Template Version', data.templateVersion ? `v${data.templateVersion}` : 'Custom');
    row('Language', data.language);
    row('Method', data.consentMethod);
    row('Granted By', data.grantedBy);
    row('Granted At (UTC)', data.grantedAtIso);
    row('Current Status', data.status);
    if (data.withdrawnAtIso) {
      row('Withdrawn At (UTC)', data.withdrawnAtIso);
      row('Withdrawal Reason', data.withdrawalReason ?? 'N/A');
    }

    doc.moveDown(1);
    doc.font('Bold').fontSize(10.5).fillColor('#0F4C81').text('Purpose');
    doc.font('Regular').fontSize(9.5).fillColor('#1E293B').text(data.consentPurpose, { align: 'justify' });

    doc.moveDown(0.8);
    doc.font('Bold').fontSize(10.5).fillColor('#0F4C81').text('Exact Accepted Consent Text (Snapshot)');
    doc.moveDown(0.2);
    doc.font('Regular').fontSize(9.5).fillColor('#1E293B').text(data.consentTextSnapshot, { align: 'justify', lineGap: 3 });

    doc.moveDown(2);
    doc.font('Regular').fontSize(8.5).fillColor('#64748B').text(
      'Note: Marketing consent is strictly separate from clinical treatment consent. Consent withdrawal applies prospectively and does not automatically erase legally retained clinical or financial records.',
      { align: 'left' },
    );

    doc.end();
  });
}

export const patientConsentTemplatesRouter = Router();
patientConsentTemplatesRouter.use(authenticate, requireOnboardedUser);

patientConsentTemplatesRouter.get('/', async (req, res, next) => {
  try {
    const auth = getAuth(req);
    await patientAccessService.requireConfiguration(auth.organizationId);
    const rows = await prisma.patientConsentTemplate.findMany({
      where: { organizationId: auth.organizationId, isActive: true },
      include: { versions: { orderBy: { version: 'desc' } } },
      orderBy: { templateCode: 'asc' },
    });
    sendSuccess(res, 200, 'Consent templates fetched', rows);
  } catch (err) {
    next(err);
  }
});

patientConsentTemplatesRouter.post(
  '/',
  validate({
    body: z.object({
      templateCode: z.string().trim().min(2).max(50).regex(/^[A-Z0-9_-]+$/),
      category: consentCategoryEnum,
      title: z.string().trim().min(3).max(160),
      description: z.string().trim().max(500).optional(),
      language: z.string().trim().min(2).max(10).optional(),
      purposeText: z.string().trim().min(5).max(1000),
      bodyText: z.string().trim().min(10).max(10000),
      publish: z.boolean().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const body = getValidatedBody<Record<string, unknown>>(req, res);
      await patientAccessService.assertCapability(auth, 'PATIENT_CONSENT_CREATE', 'WRITE');

      const created = await prisma.$transaction(async (tx) => {
        const publishNow = Boolean(body.publish);
        const tpl = await tx.patientConsentTemplate.create({
          data: {
            organizationId: auth.organizationId,
            templateCode: body.templateCode as string,
            category: body.category as never,
            title: body.title as string,
            description: (body.description as string | undefined) ?? null,
            currentVersion: 1,
            createdBy: auth.userId,
            versions: {
              create: {
                version: 1,
                language: (body.language as string | undefined) ?? 'en',
                purposeText: body.purposeText as string,
                bodyText: body.bodyText as string,
                isPublished: publishNow,
                publishedAt: publishNow ? new Date() : null,
                publishedBy: publishNow ? auth.userId : null,
                createdBy: auth.userId,
              },
            },
          },
          include: { versions: true },
        });
        await auditService.record({
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: publishNow ? 'PATIENT_CONSENT_TEMPLATE_PUBLISHED' : 'PATIENT_CONSENT_TEMPLATE_CREATED',
          entityType: 'PatientConsentTemplate',
          entityId: tpl.id,
          requestId: getAuditMeta(req, res).requestId,
        }, tx);
        return tpl;
      });
      sendSuccess(res, 201, 'Consent template created', created);
    } catch (err) {
      next(err);
    }
  },
);

patientConsentTemplatesRouter.post(
  '/:id/versions',
  validate({
    params: z.object({ id: z.string().uuid() }),
    body: z.object({
      language: z.string().trim().min(2).max(10).optional(),
      purposeText: z.string().trim().min(5).max(1000),
      bodyText: z.string().trim().min(10).max(10000),
      publish: z.boolean().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const tplId = getParam(req, 'id');
      const body = getValidatedBody<Record<string, unknown>>(req, res);
      await patientAccessService.assertCapability(auth, 'PATIENT_CONSENT_CREATE', 'WRITE');

      const updated = await prisma.$transaction(async (tx) => {
        const tpl = await tx.patientConsentTemplate.findFirst({
          where: { id: tplId, organizationId: auth.organizationId },
        });
        if (!tpl) throw ApiError.notFound('Consent template not found', 'TEMPLATE_NOT_FOUND');
        const nextVer = tpl.currentVersion + 1;
        const publishNow = Boolean(body.publish);
        const ver = await tx.patientConsentTemplateVersion.create({
          data: {
            templateId: tplId,
            version: nextVer,
            language: (body.language as string | undefined) ?? 'en',
            purposeText: body.purposeText as string,
            bodyText: body.bodyText as string,
            isPublished: publishNow,
            publishedAt: publishNow ? new Date() : null,
            publishedBy: publishNow ? auth.userId : null,
            createdBy: auth.userId,
          },
        });
        await tx.patientConsentTemplate.update({
          where: { id: tplId },
          data: { currentVersion: nextVer },
        });
        return ver;
      });
      sendSuccess(res, 201, 'New consent template version created', updated);
    } catch (err) {
      next(err);
    }
  },
);

export const patientConsentsNestedRouter = Router();
patientConsentsNestedRouter.use(authenticate, requireOnboardedUser);

patientConsentsNestedRouter.get(
  '/:patientId/consents',
  validate({ params: z.object({ patientId: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_CONSENT_READ', 'READ');

      const now = new Date();
      const rows = await prisma.patientConsent.findMany({
        where: { organizationId: auth.organizationId, patientId },
        orderBy: { grantedAt: 'desc' },
      });
      sendSuccess(
        res,
        200,
        'Patient consents fetched',
        rows.map((c) => ({
          ...c,
          isCurrentlyValid:
            c.status === 'ACTIVE' &&
            !c.withdrawnAt &&
            c.validFrom <= now &&
            (!c.validUntil || c.validUntil > now),
        })),
      );
    } catch (err) {
      next(err);
    }
  },
);

patientConsentsNestedRouter.post(
  '/:patientId/consents',
  validate({
    params: z.object({ patientId: z.string().uuid() }),
    body: z.object({
      consentType: consentCategoryEnum,
      consentTemplateId: z.string().uuid().optional(),
      templateVersion: z.number().int().min(1).optional(),
      branchId: z.string().uuid().optional(),
      consentPurpose: z.string().trim().min(3).max(1000).optional(),
      consentTextSnapshot: z.string().trim().min(10).max(10000).optional(),
      language: z.string().trim().min(2).max(10).optional(),
      consentMethod: consentMethodEnum,
      grantedBy: z.string().trim().min(2).max(150),
      representativeReference: z.string().trim().max(150).optional(),
      validUntil: z.string().datetime().optional(),
      supportingDocumentId: z.string().uuid().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      const body = getValidatedBody<Record<string, unknown>>(req, res);
      const meta = getAuditMeta(req, res);
      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_CONSENT_CREATE', 'WRITE');

      let purpose = body.consentPurpose as string | undefined;
      let textSnapshot = body.consentTextSnapshot as string | undefined;
      let language = (body.language as string | undefined) ?? 'en';
      let tplVersion: number | null = null;

      if (body.consentTemplateId) {
        const tpl = await prisma.patientConsentTemplate.findFirst({
          where: { id: body.consentTemplateId as string, organizationId: auth.organizationId },
          include: { versions: true },
        });
        if (!tpl) throw ApiError.notFound('Consent template not found', 'TEMPLATE_NOT_FOUND');
        const targetVer = (body.templateVersion as number | undefined) ?? tpl.currentVersion;
        const verRow = tpl.versions.find((v) => v.version === targetVer);
        if (!verRow) throw ApiError.notFound('Consent template version not found', 'TEMPLATE_VERSION_NOT_FOUND');
        purpose = purpose ?? verRow.purposeText;
        textSnapshot = verRow.bodyText; // Preserve exact wording from template version
        language = verRow.language;
        tplVersion = verRow.version;
      }

      if (!purpose || !textSnapshot) {
        throw ApiError.validation([
          { field: 'consentTextSnapshot', message: 'Provide either a consentTemplateId or explicit consentPurpose & consentTextSnapshot' },
        ]);
      }

      const created = await prisma.$transaction(async (tx) => {
        const row = await tx.patientConsent.create({
          data: {
            organizationId: auth.organizationId,
            patientId,
            branchId: (body.branchId as string | undefined) ?? null,
            consentType: body.consentType as never,
            consentTemplateId: (body.consentTemplateId as string | undefined) ?? null,
            templateVersion: tplVersion,
            consentPurpose: purpose!,
            consentTextSnapshot: textSnapshot!,
            language,
            consentMethod: body.consentMethod as never,
            grantedBy: body.grantedBy as string,
            representativeReference: (body.representativeReference as string | undefined) ?? null,
            validUntil: body.validUntil ? new Date(body.validUntil as string) : null,
            supportingDocumentId: (body.supportingDocumentId as string | undefined) ?? null,
            recordedBy: auth.userId,
            status: 'ACTIVE',
          },
        });
        await auditService.record({
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'PATIENT_CONSENT_RECORDED',
          entityType: 'PatientConsent',
          entityId: row.id,
          requestId: meta.requestId,
          metadata: { patientId, consentType: body.consentType, templateVersion: tplVersion },
        }, tx);
        await patientEventsService.publish({
          organizationId: auth.organizationId,
          eventType: 'PATIENT_CONSENT_RECORDED',
          entityType: 'PatientConsent',
          entityId: row.id,
          payload: { patientId, consentType: body.consentType, templateVersion: tplVersion },
        }, tx);
        return row;
      });
      sendSuccess(res, 201, 'Patient consent recorded with exact wording snapshot', created);
    } catch (err) {
      next(err);
    }
  },
);

patientConsentsNestedRouter.post(
  '/:patientId/consents/:id/withdraw',
  validate({
    params: z.object({ patientId: z.string().uuid(), id: z.string().uuid() }),
    body: z.object({ reason: z.string().trim().min(3).max(500) }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      const consentId = getParam(req, 'id');
      const body = getValidatedBody<{ reason: string }>(req, res);
      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_CONSENT_REVOKE', 'WRITE');

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.patientConsent.findFirst({
          where: { id: consentId, patientId, organizationId: auth.organizationId },
        });
        if (!existing) throw ApiError.notFound('Consent record not found', 'CONSENT_NOT_FOUND');
        if (existing.status === 'WITHDRAWN') {
          throw ApiError.conflict('Consent is already withdrawn', 'CONSENT_ALREADY_WITHDRAWN');
        }
        const row = await tx.patientConsent.update({
          where: { id: consentId },
          data: { status: 'WITHDRAWN', withdrawnAt: new Date(), withdrawnBy: auth.userId, withdrawalReason: body.reason },
        });
        await auditService.record({
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'PATIENT_CONSENT_WITHDRAWN',
          entityType: 'PatientConsent',
          entityId: consentId,
          requestId: getAuditMeta(req, res).requestId,
          metadata: { patientId, consentType: existing.consentType, reason: body.reason },
        }, tx);
        await patientEventsService.publish({
          organizationId: auth.organizationId,
          eventType: 'PATIENT_CONSENT_WITHDRAWN',
          entityType: 'PatientConsent',
          entityId: consentId,
          payload: { patientId, consentType: existing.consentType },
        }, tx);
        return row;
      });
      sendSuccess(res, 200, 'Consent withdrawn immediately (historical records preserved)', updated);
    } catch (err) {
      next(err);
    }
  },
);

patientConsentsNestedRouter.get(
  '/:patientId/consents/:id/pdf',
  validate({ params: z.object({ patientId: z.string().uuid(), id: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      const consentId = getParam(req, 'id');
      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_CONSENT_READ', 'READ');

      const consent = await prisma.patientConsent.findFirst({
        where: { id: consentId, patientId, organizationId: auth.organizationId },
        include: {
          organization: { select: { name: true, address: true } },
          patient: { select: { displayName: true, uhid: true } },
        },
      });
      if (!consent) throw ApiError.notFound('Consent record not found', 'CONSENT_NOT_FOUND');

      const buf = await generateConsentPdfBuffer({
        organizationName: consent.organization.name,
        organizationAddress: consent.organization.address,
        patientName: consent.patient.displayName,
        uhid: consent.patient.uhid,
        consentType: consent.consentType,
        consentPurpose: consent.consentPurpose,
        consentTextSnapshot: consent.consentTextSnapshot,
        language: consent.language,
        consentMethod: consent.consentMethod,
        grantedBy: consent.grantedBy,
        grantedAtIso: consent.grantedAt.toISOString(),
        status: consent.status,
        withdrawnAtIso: consent.withdrawnAt?.toISOString() ?? null,
        withdrawalReason: consent.withdrawalReason,
        templateVersion: consent.templateVersion,
      });

      await auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'PATIENT_CONSENT_PDF_GENERATED',
        entityType: 'PatientConsent',
        entityId: consentId,
        requestId: getAuditMeta(req, res).requestId,
      });

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="consent-${consent.patient.uhid}.pdf"`);
      res.setHeader('Cache-Control', 'private, no-store');
      res.send(buf);
    } catch (err) {
      next(err);
    }
  },
);
