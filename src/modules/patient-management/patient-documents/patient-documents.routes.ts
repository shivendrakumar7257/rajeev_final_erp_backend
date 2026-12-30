import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../../config/database.js';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { ApiError } from '../../../utils/apiError.js';
import { encryptIdentityDocument } from '../../../utils/encryption.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { auditService } from '../../audit/audit.service.js';
import { patientAccessService } from '../patient-access/patient-access.service.js';
import { patientEventsService } from '../patient-notifications/patient-events.service.js';
import {
  isValidIsoCalendarDate,
  maskIdentifierValue,
  parseIsoDateOnly,
  sanitizeDownloadFilename,
} from '../patient.constants.js';
import { getAuditMeta, getAuth, getParam, getValidatedBody } from '../patient.helpers.js';
import {
  buildPatientDocumentStorageKey,
  cleanupTempFile,
  patientFileUploadMiddleware,
  readDecryptedPrivateFile,
  storeEncryptedPrivateFile,
  validatePatientUploadedFile,
  validateWithPatientFileCleanup,
} from './patient-upload.js';

const isoDate = z.string().refine((v) => isValidIsoCalendarDate(v), 'Invalid YYYY-MM-DD date');
const visibilityEnum = z.enum(['ADMIN_ONLY', 'RECEPTION_ALLOWED', 'CLINICAL_TEAM', 'DOCTOR_ONLY', 'PATIENT_VISIBLE']);

export const patientDocumentCategoriesRouter = Router();
patientDocumentCategoriesRouter.use(authenticate, requireOnboardedUser);

patientDocumentCategoriesRouter.get('/', async (req, res, next) => {
  try {
    const auth = getAuth(req);
    await patientAccessService.requireConfiguration(auth.organizationId);
    const categories = await prisma.patientDocumentCategory.findMany({
      where: { organizationId: auth.organizationId, isActive: true },
      orderBy: { name: 'asc' },
    });
    sendSuccess(res, 200, 'Patient document categories fetched', categories);
  } catch (err) {
    next(err);
  }
});

patientDocumentCategoriesRouter.post(
  '/',
  validate({
    body: z.object({
      code: z.string().trim().min(2).max(50).regex(/^[A-Z0-9_]+$/),
      name: z.string().trim().min(2).max(120),
      description: z.string().trim().max(400).optional(),
      defaultVisibility: visibilityEnum.optional(),
      requiresVerification: z.boolean().optional(),
      tracksExpiry: z.boolean().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const body = getValidatedBody<{
        code: string;
        name: string;
        description?: string;
        defaultVisibility?: 'ADMIN_ONLY' | 'RECEPTION_ALLOWED' | 'CLINICAL_TEAM' | 'DOCTOR_ONLY' | 'PATIENT_VISIBLE';
        requiresVerification?: boolean;
        tracksExpiry?: boolean;
      }>(req, res);
      await patientAccessService.assertCapability(auth, 'PATIENT_DOCUMENT_UPLOAD', 'WRITE');
      const created = await prisma.patientDocumentCategory.create({
        data: {
          organizationId: auth.organizationId,
          code: body.code,
          name: body.name,
          description: body.description ?? null,
          defaultVisibility: body.defaultVisibility ?? 'CLINICAL_TEAM',
          requiresVerification: body.requiresVerification ?? true,
          tracksExpiry: body.tracksExpiry ?? false,
          createdBy: auth.userId,
        },
      });
      sendSuccess(res, 201, 'Document category created', created);
    } catch (err) {
      next(err);
    }
  },
);

export const patientDocumentsNestedRouter = Router();
patientDocumentsNestedRouter.use(authenticate, requireOnboardedUser);

patientDocumentsNestedRouter.get(
  '/:patientId/documents',
  validate({ params: z.object({ patientId: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_DOCUMENT_READ', 'READ');

      const canReadSensitive = await patientAccessService.hasCapability(
        auth.userId,
        'PATIENT_SENSITIVE_DATA_READ',
        'READ',
      );

      const docs = await prisma.patientDocument.findMany({
        where: {
          organizationId: auth.organizationId,
          patientId,
          archivedAt: null,
          ...(canReadSensitive ? {} : { visibilityClassification: { notIn: ['DOCTOR_ONLY'] } }),
        },
        include: {
          category: { select: { id: true, code: true, name: true } },
          versions: {
            select: {
              id: true,
              versionNumber: true,
              originalFileName: true,
              mimeType: true,
              fileSize: true,
              verificationStatus: true,
              verifiedAt: true,
              createdAt: true,
            },
            orderBy: { versionNumber: 'desc' },
          },
        },
        orderBy: { createdAt: 'desc' },
      });

      sendSuccess(res, 200, 'Patient documents fetched', docs);
    } catch (err) {
      next(err);
    }
  },
);

patientDocumentsNestedRouter.post(
  '/:patientId/documents',
  validate({ params: z.object({ patientId: z.string().uuid() }) }),
  validateWithPatientFileCleanup(patientFileUploadMiddleware),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      const meta = getAuditMeta(req, res);
      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_DOCUMENT_UPLOAD', 'WRITE');

      const bodySchema = z.object({
        categoryId: z.string().uuid(),
        documentName: z.string().trim().min(2).max(160),
        documentNumber: z.string().trim().max(80).optional(),
        issuingAuthority: z.string().trim().max(150).optional(),
        issueDate: isoDate.optional(),
        expiryDate: isoDate.optional(),
        visibilityClassification: visibilityEnum.optional(),
        replaceDocumentId: z.string().uuid().optional(),
      });
      const parsed = bodySchema.safeParse(req.body);
      if (!parsed.success) {
        throw ApiError.validation(parsed.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })));
      }
      const body = parsed.data;

      if (body.issueDate && body.expiryDate && body.expiryDate < body.issueDate) {
        throw ApiError.validation([{ field: 'expiryDate', message: 'expiryDate must be on or after issueDate' }]);
      }

      const category = await prisma.patientDocumentCategory.findFirst({
        where: { id: body.categoryId, organizationId: auth.organizationId, isActive: true },
      });
      if (!category) throw ApiError.notFound('Document category not found', 'CATEGORY_NOT_FOUND');

      const processed = await validatePatientUploadedFile(req.file);
      const storageKey = buildPatientDocumentStorageKey(auth.organizationId, patientId, processed.extension);
      const { checksumSha256 } = await storeEncryptedPrivateFile(storageKey, processed.buffer, processed.mimeType);

      const saved = await prisma.$transaction(async (tx) => {
        if (body.replaceDocumentId) {
          const existingDoc = await tx.patientDocument.findFirst({
            where: { id: body.replaceDocumentId, patientId, organizationId: auth.organizationId, archivedAt: null },
          });
          if (!existingDoc) throw ApiError.notFound('Document to replace not found', 'DOCUMENT_NOT_FOUND');
          const nextVer = existingDoc.currentVersion + 1;
          await tx.patientDocumentVersion.create({
            data: {
              documentId: existingDoc.id,
              versionNumber: nextVer,
              storageKey,
              originalFileName: processed.originalFileName,
              mimeType: processed.mimeType,
              fileSize: processed.size,
              checksumSha256,
              verificationStatus: 'UNVERIFIED',
              uploadedBy: auth.userId,
            },
          });
          const updated = await tx.patientDocument.update({
            where: { id: existingDoc.id },
            data: {
              currentVersion: nextVer,
              verificationStatus: 'UNVERIFIED',
              verifiedAt: null,
              verifiedBy: null,
              rejectionReason: null,
              ...(body.expiryDate ? { expiryDate: parseIsoDateOnly(body.expiryDate) } : {}),
            },
            include: { versions: { orderBy: { versionNumber: 'desc' }, select: { versionNumber: true, originalFileName: true, mimeType: true, fileSize: true, verificationStatus: true } } },
          });
          await auditService.record({ organizationId: auth.organizationId, actorId: auth.userId, action: 'PATIENT_DOCUMENT_UPLOADED', entityType: 'PatientDocument', entityId: updated.id, requestId: meta.requestId, metadata: { patientId, versionNumber: nextVer, replacement: true } }, tx);
          return updated;
        }

        const doc = await tx.patientDocument.create({
          data: {
            organizationId: auth.organizationId,
            patientId,
            categoryId: body.categoryId,
            documentName: body.documentName,
            documentNumberMasked: body.documentNumber ? maskIdentifierValue(body.documentNumber) : null,
            documentNumberEncrypted: body.documentNumber
              ? encryptIdentityDocument(Buffer.from(body.documentNumber, 'utf8')).toString('base64')
              : null,
            issuingAuthority: body.issuingAuthority ?? null,
            issueDate: body.issueDate ? parseIsoDateOnly(body.issueDate) : null,
            expiryDate: body.expiryDate ? parseIsoDateOnly(body.expiryDate) : null,
            currentVersion: 1,
            verificationStatus: 'UNVERIFIED',
            visibilityClassification: body.visibilityClassification ?? category.defaultVisibility,
            uploadedBy: auth.userId,
            versions: {
              create: {
                versionNumber: 1,
                storageKey,
                originalFileName: processed.originalFileName,
                mimeType: processed.mimeType,
                fileSize: processed.size,
                checksumSha256,
                verificationStatus: 'UNVERIFIED',
                uploadedBy: auth.userId,
              },
            },
          },
          include: { versions: { select: { versionNumber: true, originalFileName: true, mimeType: true, fileSize: true, verificationStatus: true } } },
        });
        await auditService.record({ organizationId: auth.organizationId, actorId: auth.userId, action: 'PATIENT_DOCUMENT_UPLOADED', entityType: 'PatientDocument', entityId: doc.id, requestId: meta.requestId, metadata: { patientId, categoryCode: category.code } }, tx);
        await patientEventsService.publish({ organizationId: auth.organizationId, eventType: 'PATIENT_DOCUMENT_UPLOADED', entityType: 'PatientDocument', entityId: doc.id, payload: { patientId, categoryCode: category.code } }, tx);
        return doc;
      });

      sendSuccess(res, 201, 'Patient document uploaded securely (encrypted)', saved);
    } catch (err) {
      await cleanupTempFile(req.file);
      next(err);
    }
  },
);

patientDocumentsNestedRouter.get(
  '/:patientId/documents/:id/download',
  validate({
    params: z.object({ patientId: z.string().uuid(), id: z.string().uuid() }),
    query: z.object({ version: z.coerce.number().int().min(1).optional() }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      const docId = getParam(req, 'id');
      const meta = getAuditMeta(req, res);
      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_DOCUMENT_READ', 'READ');

      const doc = await prisma.patientDocument.findFirst({
        where: { id: docId, patientId, organizationId: auth.organizationId, archivedAt: null },
        include: { versions: { orderBy: { versionNumber: 'desc' } } },
      });
      if (!doc) throw ApiError.notFound('Document not found', 'DOCUMENT_NOT_FOUND');

      if (doc.visibilityClassification === 'DOCTOR_ONLY') {
        const canSensitive = await patientAccessService.hasCapability(auth.userId, 'PATIENT_SENSITIVE_DATA_READ', 'READ');
        if (!canSensitive) {
          throw ApiError.forbidden('Doctor-only document access restricted', 'PATIENT_FORBIDDEN');
        }
      }

      const requestedVer = typeof req.query.version === 'string' ? Number(req.query.version) : doc.currentVersion;
      const versionRow = doc.versions.find((v) => v.versionNumber === requestedVer);
      if (!versionRow) throw ApiError.notFound('Document version not found', 'DOCUMENT_VERSION_NOT_FOUND');

      const buffer = await readDecryptedPrivateFile(versionRow.storageKey);

      await prisma.patientDocumentAccessLog.create({
        data: {
          organizationId: auth.organizationId,
          documentId: doc.id,
          versionNumber: versionRow.versionNumber,
          accessedBy: auth.userId,
          accessType: 'DOWNLOAD',
          ipAddress: meta.ipAddress,
          requestId: meta.requestId,
        },
      });
      await auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'PATIENT_DOCUMENT_DOWNLOADED',
        entityType: 'PatientDocument',
        entityId: doc.id,
        requestId: meta.requestId,
        metadata: { patientId, versionNumber: versionRow.versionNumber },
      });

      res.setHeader('Content-Type', versionRow.mimeType);
      res.setHeader('Content-Disposition', `attachment; filename="${sanitizeDownloadFilename(versionRow.originalFileName, 'patient-document')}"`);
      res.setHeader('Cache-Control', 'private, no-store');
      res.send(buffer);
    } catch (err) {
      next(err);
    }
  },
);

patientDocumentsNestedRouter.post(
  '/:patientId/documents/:id/verify',
  validate({
    params: z.object({ patientId: z.string().uuid(), id: z.string().uuid() }),
    body: z.object({ expectedVersion: z.number().int().min(1) }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      const docId = getParam(req, 'id');
      const body = getValidatedBody<{ expectedVersion: number }>(req, res);
      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_DOCUMENT_VERIFY', 'WRITE');

      const updated = await prisma.$transaction(async (tx) => {
        const doc = await tx.patientDocument.findFirst({
          where: { id: docId, patientId, organizationId: auth.organizationId, archivedAt: null },
        });
        if (!doc) throw ApiError.notFound('Document not found', 'DOCUMENT_NOT_FOUND');
        // Prevent verification of stale document versions!
        if (doc.currentVersion !== body.expectedVersion) {
          throw ApiError.conflict(
            `Cannot verify stale document version ${body.expectedVersion}. Latest version is ${doc.currentVersion}.`,
            'STALE_DOCUMENT_VERSION',
          );
        }
        const now = new Date();
        await tx.patientDocumentVersion.update({
          where: { documentId_versionNumber: { documentId: docId, versionNumber: body.expectedVersion } },
          data: { verificationStatus: 'VERIFIED', verifiedBy: auth.userId, verifiedAt: now },
        });
        const fresh = await tx.patientDocument.update({
          where: { id: docId },
          data: { verificationStatus: 'VERIFIED', verifiedBy: auth.userId, verifiedAt: now, rejectionReason: null },
        });
        await auditService.record({ organizationId: auth.organizationId, actorId: auth.userId, action: 'PATIENT_DOCUMENT_VERIFIED', entityType: 'PatientDocument', entityId: docId, requestId: getAuditMeta(req, res).requestId, metadata: { patientId, version: body.expectedVersion } }, tx);
        await patientEventsService.publish({ organizationId: auth.organizationId, eventType: 'PATIENT_DOCUMENT_VERIFIED', entityType: 'PatientDocument', entityId: docId, payload: { patientId, documentId: docId, version: body.expectedVersion } }, tx);
        return fresh;
      });
      sendSuccess(res, 200, 'Document verified', updated);
    } catch (err) {
      next(err);
    }
  },
);

patientDocumentsNestedRouter.post(
  '/:patientId/documents/:id/reject',
  validate({
    params: z.object({ patientId: z.string().uuid(), id: z.string().uuid() }),
    body: z.object({ expectedVersion: z.number().int().min(1), reason: z.string().trim().min(3).max(500) }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      const docId = getParam(req, 'id');
      const body = getValidatedBody<{ expectedVersion: number; reason: string }>(req, res);
      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_DOCUMENT_VERIFY', 'WRITE');

      const updated = await prisma.$transaction(async (tx) => {
        const doc = await tx.patientDocument.findFirst({
          where: { id: docId, patientId, organizationId: auth.organizationId, archivedAt: null },
        });
        if (!doc) throw ApiError.notFound('Document not found', 'DOCUMENT_NOT_FOUND');
        if (doc.currentVersion !== body.expectedVersion) {
          throw ApiError.conflict(`Cannot reject stale document version ${body.expectedVersion}.`, 'STALE_DOCUMENT_VERSION');
        }
        await tx.patientDocumentVersion.update({
          where: { documentId_versionNumber: { documentId: docId, versionNumber: body.expectedVersion } },
          data: { verificationStatus: 'REJECTED', rejectionReason: body.reason },
        });
        const fresh = await tx.patientDocument.update({
          where: { id: docId },
          data: { verificationStatus: 'REJECTED', rejectionReason: body.reason },
        });
        await auditService.record({ organizationId: auth.organizationId, actorId: auth.userId, action: 'PATIENT_DOCUMENT_REJECTED', entityType: 'PatientDocument', entityId: docId, requestId: getAuditMeta(req, res).requestId, metadata: { patientId, reason: body.reason } }, tx);
        return fresh;
      });
      sendSuccess(res, 200, 'Document rejected', updated);
    } catch (err) {
      next(err);
    }
  },
);

patientDocumentsNestedRouter.post(
  '/:patientId/documents/:id/archive',
  validate({
    params: z.object({ patientId: z.string().uuid(), id: z.string().uuid() }),
    body: z.object({ reason: z.string().trim().min(3).max(500) }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      const docId = getParam(req, 'id');
      const body = getValidatedBody<{ reason: string }>(req, res);
      await patientAccessService.assertPatientBranchAccess(auth, patientId, 'PATIENT_DOCUMENT_ARCHIVE', 'WRITE');
      const doc = await prisma.patientDocument.updateMany({
        where: { id: docId, patientId, organizationId: auth.organizationId, archivedAt: null },
        data: { archivedAt: new Date(), archivedBy: auth.userId, archiveReason: body.reason },
      });
      if (doc.count === 0) throw ApiError.notFound('Active document not found', 'DOCUMENT_NOT_FOUND');
      await auditService.record({ organizationId: auth.organizationId, actorId: auth.userId, action: 'PATIENT_DOCUMENT_ARCHIVED', entityType: 'PatientDocument', entityId: docId, requestId: getAuditMeta(req, res).requestId, metadata: { patientId, reason: body.reason } });
      sendSuccess(res, 200, 'Document archived', { archived: true });
    } catch (err) {
      next(err);
    }
  },
);
