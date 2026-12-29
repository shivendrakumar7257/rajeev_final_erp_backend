import type { NextFunction, Request, Response } from 'express';
import { extractClientIp, extractUserAgent } from '../../../utils/device.js';
import { sendSuccess } from '../../../utils/response.js';
import type { RequestAuditMeta } from '../../admins/admin.types.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import { documentManagementService } from './document.service.js';
import { cleanupTempFile } from './document.upload.js';

function getMeta(req: Request, res: Response): RequestAuditMeta {
  return {
    requestId: res.locals.requestId ?? null,
    ipAddress: extractClientIp(req.ip),
    userAgent: extractUserAgent(req.header('user-agent')),
  };
}

function streamPrivateFile(
  res: Response,
  file: { buffer: Buffer; mimeType: string; fileName: string },
) {
  res.setHeader('Content-Type', file.mimeType);
  res.setHeader('Content-Length', String(file.buffer.byteLength));
  res.setHeader('Content-Disposition', `attachment; filename="${file.fileName}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.status(200).send(file.buffer);
}

// Categories
export async function createDocumentCategoryController(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await documentManagementService.createCategory(req.auth!, res.locals.validated!.body as never, getMeta(req, res));
    sendSuccess(res, 201, 'Document category created successfully', result);
  } catch (err) { next(err); }
}

export async function listDocumentCategoriesController(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await documentManagementService.listCategories(req.auth!, res.locals.validated!.query as never);
    sendSuccess(res, 200, 'Document categories fetched successfully', result);
  } catch (err) { next(err); }
}

export async function getDocumentCategoryController(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = res.locals.validated!.params as { id: string };
    const result = await documentManagementService.getCategoryById(req.auth!, id);
    sendSuccess(res, 200, 'Document category fetched successfully', result);
  } catch (err) { next(err); }
}

export async function updateDocumentCategoryController(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = res.locals.validated!.params as { id: string };
    const result = await documentManagementService.updateCategory(req.auth!, id, res.locals.validated!.body as never, getMeta(req, res));
    sendSuccess(res, 200, 'Document category updated successfully', result);
  } catch (err) { next(err); }
}

export async function updateDocumentCategoryStatusController(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = res.locals.validated!.params as { id: string };
    const { isActive } = res.locals.validated!.body as { isActive: boolean };
    const result = await documentManagementService.updateCategoryStatus(req.auth!, id, isActive, getMeta(req, res));
    sendSuccess(res, 200, 'Document category status updated successfully', result);
  } catch (err) { next(err); }
}

export async function deleteDocumentCategoryController(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = res.locals.validated!.params as { id: string };
    await documentManagementService.deleteCategory(req.auth!, id, getMeta(req, res));
    sendSuccess(res, 200, 'Document category deleted successfully', { deleted: true });
  } catch (err) { next(err); }
}

export async function restoreDocumentCategoryController(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = res.locals.validated!.params as { id: string };
    const result = await documentManagementService.restoreCategory(req.auth!, id, getMeta(req, res));
    sendSuccess(res, 200, 'Document category restored successfully', result);
  } catch (err) { next(err); }
}

// Employee Documents
export async function uploadEmployeeDocumentController(req: Request, res: Response, next: NextFunction) {
  try {
    const { employeeId } = res.locals.validated!.params as { employeeId: string };
    const result = await documentManagementService.uploadDocument(
      req.auth!,
      employeeId,
      res.locals.validated!.body as never,
      req.file,
      'HR',
      getMeta(req, res),
    );
    sendSuccess(res, 201, 'Document uploaded successfully', result);
  } catch (err) {
    next(err);
  } finally {
    await cleanupTempFile(req.file);
  }
}

export async function listEmployeeDocumentsController(req: Request, res: Response, next: NextFunction) {
  try {
    const { employeeId } = res.locals.validated!.params as { employeeId: string };
    const result = await documentManagementService.listEmployeeDocuments(
      req.auth!,
      employeeId,
      res.locals.validated!.query as never,
      'HR',
    );
    sendSuccess(res, 200, 'Employee documents fetched successfully', result);
  } catch (err) { next(err); }
}

export async function getDocumentController(req: Request, res: Response, next: NextFunction) {
  try {
    const { documentId } = res.locals.validated!.params as { documentId: string };
    const result = await documentManagementService.getDocumentById(req.auth!, documentId);
    sendSuccess(res, 200, 'Document fetched successfully', result);
  } catch (err) { next(err); }
}

export async function downloadDocumentController(req: Request, res: Response, next: NextFunction) {
  try {
    const { documentId } = res.locals.validated!.params as { documentId: string };
    const file = await documentManagementService.downloadDocumentVersion(
      req.auth!,
      documentId,
      undefined,
      'HR',
      getMeta(req, res),
    );
    streamPrivateFile(res, file);
  } catch (err) { next(err); }
}

export async function uploadDocumentVersionController(req: Request, res: Response, next: NextFunction) {
  try {
    const { documentId } = res.locals.validated!.params as { documentId: string };
    const result = await documentManagementService.uploadNewVersion(
      req.auth!,
      documentId,
      res.locals.validated!.body as never,
      req.file,
      getMeta(req, res),
    );
    sendSuccess(res, 201, 'Document version uploaded successfully', result);
  } catch (err) {
    next(err);
  } finally {
    await cleanupTempFile(req.file);
  }
}

export async function listDocumentVersionsController(req: Request, res: Response, next: NextFunction) {
  try {
    const { documentId } = res.locals.validated!.params as { documentId: string };
    const result = await documentManagementService.listDocumentVersions(req.auth!, documentId);
    sendSuccess(res, 200, 'Document versions fetched successfully', result);
  } catch (err) { next(err); }
}

export async function downloadDocumentVersionController(req: Request, res: Response, next: NextFunction) {
  try {
    const { documentId, versionId } = res.locals.validated!.params as { documentId: string; versionId: string };
    const file = await documentManagementService.downloadDocumentVersion(
      req.auth!,
      documentId,
      versionId,
      'HR',
      getMeta(req, res),
    );
    streamPrivateFile(res, file);
  } catch (err) { next(err); }
}

export async function verifyDocumentVersionController(req: Request, res: Response, next: NextFunction) {
  try {
    const { documentId, versionId } = res.locals.validated!.params as { documentId: string; versionId: string };
    const body = res.locals.validated!.body as { expectedRowVersion?: number };
    const result = await documentManagementService.reviewDocumentVersion(
      req.auth!,
      documentId,
      versionId,
      'VERIFIED',
      body,
      getMeta(req, res),
    );
    sendSuccess(res, 200, 'Document version verified successfully', result);
  } catch (err) { next(err); }
}

export async function rejectDocumentVersionController(req: Request, res: Response, next: NextFunction) {
  try {
    const { documentId, versionId } = res.locals.validated!.params as { documentId: string; versionId: string };
    const body = res.locals.validated!.body as { reason: string; expectedRowVersion?: number };
    const result = await documentManagementService.reviewDocumentVersion(
      req.auth!,
      documentId,
      versionId,
      'REJECTED',
      body,
      getMeta(req, res),
    );
    sendSuccess(res, 200, 'Document version rejected', result);
  } catch (err) { next(err); }
}

export async function requestReuploadController(req: Request, res: Response, next: NextFunction) {
  try {
    const { documentId, versionId } = res.locals.validated!.params as { documentId: string; versionId: string };
    const body = res.locals.validated!.body as { reason: string; expectedRowVersion?: number };
    const result = await documentManagementService.reviewDocumentVersion(
      req.auth!,
      documentId,
      versionId,
      'REUPLOAD_REQUIRED',
      body,
      getMeta(req, res),
    );
    sendSuccess(res, 200, 'Re-upload requested for document version', result);
  } catch (err) { next(err); }
}

export async function deleteDocumentController(req: Request, res: Response, next: NextFunction) {
  try {
    const { documentId } = res.locals.validated!.params as { documentId: string };
    await documentManagementService.softDeleteDocument(req.auth!, documentId, getMeta(req, res));
    sendSuccess(res, 200, 'Document deleted successfully', { deleted: true });
  } catch (err) { next(err); }
}

export async function restoreDocumentController(req: Request, res: Response, next: NextFunction) {
  try {
    const { documentId } = res.locals.validated!.params as { documentId: string };
    const result = await documentManagementService.restoreDocument(req.auth!, documentId, getMeta(req, res));
    sendSuccess(res, 200, 'Document restored successfully', result);
  } catch (err) { next(err); }
}

export async function listExpiringDocumentsController(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await documentManagementService.listExpiringOrExpiredDocuments(
      req.auth!,
      'EXPIRING',
      res.locals.validated!.query as never,
    );
    sendSuccess(res, 200, 'Expiring documents fetched successfully', result);
  } catch (err) { next(err); }
}

export async function listExpiredDocumentsController(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await documentManagementService.listExpiringOrExpiredDocuments(
      req.auth!,
      'EXPIRED',
      res.locals.validated!.query as never,
    );
    sendSuccess(res, 200, 'Expired documents fetched successfully', result);
  } catch (err) { next(err); }
}

// Self-service
export async function listMyDocumentsController(req: Request, res: Response, next: NextFunction) {
  try {
    const own = await hrmsAccessService.requireOwnEmployeeProfile(req.auth!);
    const result = await documentManagementService.listEmployeeDocuments(
      req.auth!,
      own.id,
      res.locals.validated!.query as never,
      'SELF',
    );
    sendSuccess(res, 200, 'Documents fetched successfully', result);
  } catch (err) { next(err); }
}

export async function uploadMyDocumentController(req: Request, res: Response, next: NextFunction) {
  try {
    const own = await hrmsAccessService.requireOwnEmployeeProfile(req.auth!);
    const result = await documentManagementService.uploadDocument(
      req.auth!,
      own.id,
      res.locals.validated!.body as never,
      req.file,
      'SELF',
      getMeta(req, res),
    );
    sendSuccess(res, 201, 'Document uploaded successfully', result);
  } catch (err) {
    next(err);
  } finally {
    await cleanupTempFile(req.file);
  }
}

export async function downloadMyDocumentController(req: Request, res: Response, next: NextFunction) {
  try {
    const { documentId } = res.locals.validated!.params as { documentId: string };
    const file = await documentManagementService.downloadDocumentVersion(
      req.auth!,
      documentId,
      undefined,
      'SELF',
      getMeta(req, res),
    );
    streamPrivateFile(res, file);
  } catch (err) { next(err); }
}
