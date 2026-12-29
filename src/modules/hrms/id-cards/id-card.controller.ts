import type { NextFunction, Request, Response } from 'express';
import { extractClientIp, extractUserAgent } from '../../../utils/device.js';
import { sendSuccess } from '../../../utils/response.js';
import type { RequestAuditMeta } from '../../admins/admin.types.js';
import { cleanupTempFile } from '../documents/document.upload.js';
import { idCardService } from './id-card.service.js';

function getMeta(req: Request, res: Response): RequestAuditMeta {
  return {
    requestId: res.locals.requestId ?? null,
    ipAddress: extractClientIp(req.ip),
    userAgent: extractUserAgent(req.header('user-agent')),
  };
}

function sendPdf(res: Response, pdf: { buffer: Buffer; fileName: string }) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Length', String(pdf.buffer.byteLength));
  res.setHeader('Content-Disposition', `attachment; filename="${pdf.fileName}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.status(200).send(pdf.buffer);
}

export async function getIdCardSettingsController(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await idCardService.getSettings(req.auth!);
    sendSuccess(res, 200, 'ID card settings fetched successfully', result);
  } catch (err) { next(err); }
}

export async function upsertIdCardSettingsController(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await idCardService.upsertSettings(req.auth!, res.locals.validated!.body as never, getMeta(req, res));
    sendSuccess(res, 200, 'ID card settings saved successfully', result);
  } catch (err) { next(err); }
}

export async function uploadIdCardLogoController(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await idCardService.uploadBrandingAsset(req.auth!, 'logo', req.file, getMeta(req, res));
    sendSuccess(res, 200, 'Organization logo uploaded successfully', result);
  } catch (err) { next(err); } finally { await cleanupTempFile(req.file); }
}

export async function uploadIdCardSignatureController(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await idCardService.uploadBrandingAsset(req.auth!, 'signature', req.file, getMeta(req, res));
    sendSuccess(res, 200, 'Authorized signature uploaded successfully', result);
  } catch (err) { next(err); } finally { await cleanupTempFile(req.file); }
}

export async function generateIdCardController(req: Request, res: Response, next: NextFunction) {
  try {
    const { employeeId } = res.locals.validated!.params as { employeeId: string };
    const result = await idCardService.generateCard(req.auth!, employeeId, getMeta(req, res));
    sendSuccess(res, 201, 'Employee ID card generated successfully', result);
  } catch (err) { next(err); }
}

export async function listEmployeeIdCardsController(req: Request, res: Response, next: NextFunction) {
  try {
    const { employeeId } = res.locals.validated!.params as { employeeId: string };
    const result = await idCardService.listEmployeeCards(req.auth!, employeeId);
    sendSuccess(res, 200, 'Employee ID cards fetched successfully', result);
  } catch (err) { next(err); }
}

export async function getIdCardController(req: Request, res: Response, next: NextFunction) {
  try {
    const { cardId } = res.locals.validated!.params as { cardId: string };
    const result = await idCardService.getCardById(req.auth!, cardId);
    sendSuccess(res, 200, 'Employee ID card fetched successfully', result);
  } catch (err) { next(err); }
}

export async function downloadIdCardController(req: Request, res: Response, next: NextFunction) {
  try {
    const { cardId } = res.locals.validated!.params as { cardId: string };
    const pdf = await idCardService.downloadCard(req.auth!, cardId, 'HR', getMeta(req, res));
    sendPdf(res, pdf);
  } catch (err) { next(err); }
}

export async function regenerateIdCardController(req: Request, res: Response, next: NextFunction) {
  try {
    const { cardId } = res.locals.validated!.params as { cardId: string };
    const result = await idCardService.regenerateCard(req.auth!, cardId, getMeta(req, res));
    sendSuccess(res, 200, 'Employee ID card regenerated successfully', result);
  } catch (err) { next(err); }
}

export async function revokeIdCardController(req: Request, res: Response, next: NextFunction) {
  try {
    const { cardId } = res.locals.validated!.params as { cardId: string };
    const { reason } = res.locals.validated!.body as { reason: string };
    const result = await idCardService.transitionCardStatus(req.auth!, cardId, 'REVOKED', reason, getMeta(req, res));
    sendSuccess(res, 200, 'Employee ID card revoked successfully', result);
  } catch (err) { next(err); }
}

export async function markLostIdCardController(req: Request, res: Response, next: NextFunction) {
  try {
    const { cardId } = res.locals.validated!.params as { cardId: string };
    const { reason } = res.locals.validated!.body as { reason: string };
    const result = await idCardService.transitionCardStatus(req.auth!, cardId, 'LOST', reason, getMeta(req, res));
    sendSuccess(res, 200, 'Employee ID card marked as lost', result);
  } catch (err) { next(err); }
}

export async function replaceIdCardController(req: Request, res: Response, next: NextFunction) {
  try {
    const { cardId } = res.locals.validated!.params as { cardId: string };
    const { reason } = res.locals.validated!.body as { reason: string };
    const result = await idCardService.replaceCard(req.auth!, cardId, reason, getMeta(req, res));
    sendSuccess(res, 201, 'Employee ID card replaced successfully', result);
  } catch (err) { next(err); }
}

export async function bulkGenerateIdCardsController(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await idCardService.createBulkGenerationJob(req.auth!, res.locals.validated!.body as never, getMeta(req, res));
    sendSuccess(res, 201, 'Bulk ID card generation job completed', result);
  } catch (err) { next(err); }
}

export async function getBulkJobController(req: Request, res: Response, next: NextFunction) {
  try {
    const { jobId } = res.locals.validated!.params as { jobId: string };
    const result = await idCardService.getBulkJob(req.auth!, jobId);
    sendSuccess(res, 200, 'Bulk ID card job fetched successfully', result);
  } catch (err) { next(err); }
}

export async function downloadBulkJobController(req: Request, res: Response, next: NextFunction) {
  try {
    const { jobId } = res.locals.validated!.params as { jobId: string };
    const pdf = await idCardService.downloadBulkJobPdf(req.auth!, jobId);
    sendPdf(res, pdf);
  } catch (err) { next(err); }
}

export async function getMyIdCardController(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await idCardService.getMyActiveCard(req.auth!);
    sendSuccess(res, 200, 'Employee ID card fetched successfully', result);
  } catch (err) { next(err); }
}

export async function downloadMyIdCardController(req: Request, res: Response, next: NextFunction) {
  try {
    const pdf = await idCardService.downloadCard(req.auth!, null, 'SELF', getMeta(req, res));
    sendPdf(res, pdf);
  } catch (err) { next(err); }
}

export async function publicVerifyIdCardController(req: Request, res: Response, next: NextFunction) {
  try {
    const { token } = res.locals.validated!.params as { token: string };
    const result = await idCardService.verifyPublicCardToken(token);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (!result.valid) {
      res.status(404).json({
        success: false,
        message: 'ID card verification failed',
        code: result.reason,
        data: result,
        requestId: res.locals.requestId ?? 'unknown',
      });
      return;
    }
    sendSuccess(res, 200, 'ID card verified', result);
  } catch (err) { next(err); }
}
