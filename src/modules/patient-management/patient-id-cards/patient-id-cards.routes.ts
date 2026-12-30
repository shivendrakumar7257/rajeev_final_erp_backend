import crypto from 'node:crypto';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { prisma } from '../../../config/database.js';
import { env } from '../../../config/env.js';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { ApiError } from '../../../utils/apiError.js';
import { extractClientIp } from '../../../utils/device.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { auditService } from '../../audit/audit.service.js';
import { patientAccessService } from '../patient-access/patient-access.service.js';
import {
  buildPatientIdCardStorageKey,
  readDecryptedPrivateFile,
  storeEncryptedPrivateFile,
} from '../patient-documents/patient-upload.js';
import { patientEventsService } from '../patient-notifications/patient-events.service.js';
import {
  formatDateOnly,
  generateOpaqueVerificationToken,
  hashOpaqueToken,
} from '../patient.constants.js';
import { getAuditMeta, getAuth, getParam, getValidatedBody } from '../patient.helpers.js';
import {
  generatePatientIdCardA4Pdf,
  generatePatientIdCardBulkPdf,
  generatePatientIdCardCr80Pdf,
  type PatientIdCardRenderData,
} from './patient-id-card.pdf.js';

export const patientIdCardsNestedRouter = Router();
patientIdCardsNestedRouter.use(authenticate, requireOnboardedUser);

async function issueCardInternal(
  auth: { userId: string; organizationId: string },
  patientId: string,
  options: { reissueReason?: string; layout?: 'CR80' | 'A4' },
  requestId: string,
) {
  const config = await patientAccessService.requireConfiguration(auth.organizationId);
  const patient = await prisma.patient.findFirst({
    where: { id: patientId, organizationId: auth.organizationId },
    include: {
      organization: { select: { name: true, address: true, phone: true } },
      registrationBranch: { select: { branchName: true, branchAddress: true, branchMobile: true } },
      emergencyContacts: { where: { isPrimary: true, archivedAt: null }, take: 1 },
    },
  });
  if (!patient) throw ApiError.notFound('Patient not found', 'PATIENT_NOT_FOUND');

  let photoBuffer: Buffer | null = null;
  if (patient.photographStorageKey) {
    photoBuffer = await readDecryptedPrivateFile(patient.photographStorageKey).catch(() => null);
  }

  const { token, hash, hint } = generateOpaqueVerificationToken();
  const cardNumber = `PID-${patient.uhid}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const verificationUrl = `${env.PATIENT_ID_CARD_VERIFICATION_BASE_URL}/${token}`;

  const existingActive = await prisma.patientIdCard.findMany({
    where: { patientId, organizationId: auth.organizationId, status: 'ACTIVE' },
  });
  const nextVersion = existingActive.length > 0 ? Math.max(...existingActive.map((c) => c.cardVersion)) + 1 : 1;

  const ec = patient.emergencyContacts[0];
  const renderData: PatientIdCardRenderData = {
    organizationName: patient.organization.name,
    clinicAddress: patient.registrationBranch.branchAddress || patient.organization.address || '',
    contactPhone: patient.registrationBranch.branchMobile || patient.organization.phone || '',
    primaryColor: config.cardPrimaryColor,
    secondaryColor: config.cardSecondaryColor,
    patientName: patient.displayName,
    uhid: patient.uhid,
    registrationDateIso: formatDateOnly(patient.registrationDate),
    cardNumber,
    verificationUrl, // Opaque token ONLY — zero PHI!
    instructions: config.cardInstructions,
    emergencyContactName: config.cardShowEmergencyContact && ec ? ec.name : null,
    emergencyContactPhone: config.cardShowEmergencyContact && ec ? ec.mobile : null,
    photoBuffer,
  };

  const pdfBuffer =
    options.layout === 'A4'
      ? await generatePatientIdCardA4Pdf(renderData)
      : await generatePatientIdCardCr80Pdf(renderData);

  const storageKey = buildPatientIdCardStorageKey(auth.organizationId, patientId);
  await storeEncryptedPrivateFile(storageKey, pdfBuffer, 'application/pdf');

  const card = await prisma.$transaction(async (tx) => {
    if (existingActive.length > 0) {
      await tx.patientIdCard.updateMany({
        where: { patientId, organizationId: auth.organizationId, status: 'ACTIVE' },
        data: { status: 'REISSUED', revokedAt: new Date(), revokedBy: auth.userId, revocationReason: options.reissueReason ?? 'Reissued' },
      });
    }
    const created = await tx.patientIdCard.create({
      data: {
        organizationId: auth.organizationId,
        patientId,
        cardNumber,
        cardVersion: nextVersion,
        verificationHash: hash,
        verificationHint: hint,
        status: 'ACTIVE',
        pdfStorageKey: storageKey,
        issuedBy: auth.userId,
        reissueReason: options.reissueReason ?? null,
      },
      select: {
        id: true,
        patientId: true,
        cardNumber: true,
        cardVersion: true,
        verificationHint: true,
        status: true,
        issuedAt: true,
      },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: options.reissueReason ? 'PATIENT_ID_CARD_REISSUED' : 'PATIENT_ID_CARD_GENERATED',
      entityType: 'PatientIdCard',
      entityId: created.id,
      requestId,
      metadata: { patientId, cardNumber, version: nextVersion },
    }, tx);
    await patientEventsService.publish({
      organizationId: auth.organizationId,
      eventType: 'PATIENT_ID_CARD_GENERATED',
      entityType: 'PatientIdCard',
      entityId: created.id,
      payload: { patientId, cardNumber, version: nextVersion },
    }, tx);
    return created;
  });

  return { card, pdfBuffer, verificationTokenHint: hint };
}

patientIdCardsNestedRouter.post(
  '/:patientId/id-card',
  validate({
    params: z.object({ patientId: z.string().uuid() }),
    body: z.object({ layout: z.enum(['CR80', 'A4']).optional() }).optional(),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      const body = (req.body as { layout?: 'CR80' | 'A4' } | undefined) ?? {};
      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_ID_CARD_GENERATE', 'WRITE');
      const result = await issueCardInternal(auth, patientId, { layout: body.layout }, getAuditMeta(req, res).requestId ?? 'unknown');
      sendSuccess(res, 201, 'Patient ID card generated securely', result.card);
    } catch (err) {
      next(err);
    }
  },
);

patientIdCardsNestedRouter.get(
  '/:patientId/id-card/pdf',
  validate({
    params: z.object({ patientId: z.string().uuid() }),
    query: z.object({ layout: z.enum(['CR80', 'A4']).optional() }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_ID_CARD_GENERATE', 'READ');

      const latest = await prisma.patientIdCard.findFirst({
        where: { patientId, organizationId: auth.organizationId, status: 'ACTIVE' },
        orderBy: { issuedAt: 'desc' },
      });
      if (!latest || !latest.pdfStorageKey) {
        throw ApiError.notFound('No active ID card found. Generate one first.', 'ID_CARD_NOT_FOUND');
      }
      const pdfBuffer = await readDecryptedPrivateFile(latest.pdfStorageKey);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${latest.cardNumber}.pdf"`);
      res.setHeader('Cache-Control', 'private, no-store');
      res.send(pdfBuffer);
    } catch (err) {
      next(err);
    }
  },
);

patientIdCardsNestedRouter.post(
  '/:patientId/id-card/reissue',
  validate({
    params: z.object({ patientId: z.string().uuid() }),
    body: z.object({ reason: z.string().trim().min(3).max(400), layout: z.enum(['CR80', 'A4']).optional() }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      const body = getValidatedBody<{ reason: string; layout?: 'CR80' | 'A4' }>(req, res);
      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_ID_CARD_REISSUE', 'WRITE');
      const result = await issueCardInternal(auth, patientId, { reissueReason: body.reason, layout: body.layout }, getAuditMeta(req, res).requestId ?? 'unknown');
      sendSuccess(res, 201, 'Patient ID card reissued (previous QR reference invalidated)', result.card);
    } catch (err) {
      next(err);
    }
  },
);

patientIdCardsNestedRouter.post(
  '/:patientId/id-card/revoke',
  validate({
    params: z.object({ patientId: z.string().uuid() }),
    body: z.object({ reason: z.string().trim().min(3).max(400) }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      const body = getValidatedBody<{ reason: string }>(req, res);
      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_ID_CARD_REISSUE', 'WRITE');
      const updated = await prisma.patientIdCard.updateMany({
        where: { patientId, organizationId: auth.organizationId, status: 'ACTIVE' },
        data: { status: 'REVOKED', revokedAt: new Date(), revokedBy: auth.userId, revocationReason: body.reason },
      });
      if (updated.count === 0) throw ApiError.notFound('No active ID card to revoke', 'ID_CARD_NOT_FOUND');
      await auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'PATIENT_ID_CARD_REVOKED',
        entityType: 'PatientIdCard',
        entityId: patientId,
        requestId: getAuditMeta(req, res).requestId,
        metadata: { revokedCount: updated.count, reason: body.reason },
      });
      sendSuccess(res, 200, 'Patient ID card revoked', { revokedCount: updated.count });
    } catch (err) {
      next(err);
    }
  },
);

// Bulk PDF generation endpoint
export const patientIdCardsBulkRouter = Router();
patientIdCardsBulkRouter.use(authenticate, requireOnboardedUser);

patientIdCardsBulkRouter.post(
  '/bulk-pdf',
  validate({
    body: z.object({ patientIds: z.array(z.string().uuid()).min(1).max(50) }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const body = getValidatedBody<{ patientIds: string[] }>(req, res);
      await patientAccessService.assertCapability(auth, 'PATIENT_ID_CARD_GENERATE', 'WRITE');
      const config = await patientAccessService.requireConfiguration(auth.organizationId);

      const patients = await prisma.patient.findMany({
        where: { id: { in: body.patientIds }, organizationId: auth.organizationId },
        include: {
          organization: { select: { name: true, address: true, phone: true } },
          registrationBranch: { select: { branchAddress: true, branchMobile: true } },
        },
      });
      if (patients.length === 0) throw ApiError.notFound('No matching patients found', 'PATIENT_NOT_FOUND');

      const renderItems: PatientIdCardRenderData[] = patients.map((p) => {
        const { token } = generateOpaqueVerificationToken();
        return {
          organizationName: p.organization.name,
          clinicAddress: p.registrationBranch.branchAddress || p.organization.address || '',
          contactPhone: p.registrationBranch.branchMobile || p.organization.phone || '',
          primaryColor: config.cardPrimaryColor,
          secondaryColor: config.cardSecondaryColor,
          patientName: p.displayName,
          uhid: p.uhid,
          registrationDateIso: formatDateOnly(p.registrationDate),
          cardNumber: `PID-${p.uhid}-BLK`,
          verificationUrl: `${env.PATIENT_ID_CARD_VERIFICATION_BASE_URL}/${token}`,
          instructions: config.cardInstructions,
        };
      });

      const pdfBuffer = await generatePatientIdCardBulkPdf(renderItems);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="patient-id-cards-bulk.pdf"');
      res.setHeader('Cache-Control', 'private, no-store');
      res.send(pdfBuffer);
    } catch (err) {
      next(err);
    }
  },
);

// Public opaque QR verification endpoint — ZERO medical history, ZERO PII, strictly rate-limited!
export const publicPatientCardVerifyRouter = Router();
const verifyLimiter = rateLimit({ windowMs: 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false });

publicPatientCardVerifyRouter.get(
  '/patient-cards/verify/:token',
  verifyLimiter,
  validate({ params: z.object({ token: z.string().trim().min(16).max(128) }) }),
  async (req, res, next) => {
    try {
      const token = getParam(req, 'token');
      const hash = hashOpaqueToken(token);
      const card = await prisma.patientIdCard.findUnique({
        where: { verificationHash: hash },
        include: {
          organization: { select: { name: true, patientConfiguration: { select: { publicCardVerifyEnabled: true } } } },
        },
      });
      if (!card) {
        sendSuccess(res, 200, 'Verification checked', { valid: false, status: 'NOT_FOUND' });
        return;
      }

      const publicAllowed =
        env.PATIENT_ID_CARD_PUBLIC_VERIFICATION_ENABLED ||
        card.organization.patientConfiguration?.publicCardVerifyEnabled === true;
      if (!publicAllowed) {
        throw ApiError.forbidden('Public patient card verification is disabled', 'VERIFICATION_DISABLED');
      }

      const outcome =
        card.status === 'ACTIVE' && (!card.expiresAt || card.expiresAt > new Date())
          ? 'VALID'
          : card.status === 'REISSUED'
            ? 'REISSUED'
            : card.status === 'REVOKED'
              ? 'REVOKED'
              : 'EXPIRED';

      await prisma.patientIdCardVerification.create({
        data: { cardId: card.id, outcome, ipAddress: extractClientIp(req.ip) },
      });

      // Strictly minimal non-PHI verification response
      sendSuccess(res, 200, 'Patient card verification checked', {
        valid: outcome === 'VALID',
        status: outcome,
        organizationName: card.organization.name,
        cardNumber: card.cardNumber,
        issuedAt: card.issuedAt.toISOString(),
        note: 'Card verification confirms registration card status only and grants no medical record access.',
      });
    } catch (err) {
      next(err);
    }
  },
);
