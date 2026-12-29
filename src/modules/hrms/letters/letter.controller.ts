import type { NextFunction, Request, Response } from 'express';
import { extractClientIp, extractUserAgent } from '../../../utils/device.js';
import { sendSuccess } from '../../../utils/response.js';
import type { RequestAuditMeta } from '../../admins/admin.types.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import { letterService } from './letter.service.js';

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

export async function createLetterTemplateController(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await letterService.createTemplate(req.auth!, res.locals.validated!.body as never, getMeta(req, res));
    sendSuccess(res, 201, 'Letter template created successfully', result);
  } catch (err) { next(err); }
}

export async function listLetterTemplatesController(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await letterService.listTemplates(req.auth!);
    sendSuccess(res, 200, 'Letter templates fetched successfully', result);
  } catch (err) { next(err); }
}

export async function getLetterTemplateController(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = res.locals.validated!.params as { id: string };
    const result = await letterService.getTemplateById(req.auth!, id);
    sendSuccess(res, 200, 'Letter template fetched successfully', result);
  } catch (err) { next(err); }
}

export async function updateLetterTemplateController(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = res.locals.validated!.params as { id: string };
    const result = await letterService.updateTemplate(req.auth!, id, res.locals.validated!.body as never, getMeta(req, res));
    sendSuccess(res, 200, 'Letter template updated successfully', result);
  } catch (err) { next(err); }
}

export async function previewLetterController(req: Request, res: Response, next: NextFunction) {
  try {
    const { employeeId } = res.locals.validated!.params as { employeeId: string };
    const result = await letterService.previewLetter(req.auth!, employeeId, res.locals.validated!.body as never);
    sendSuccess(res, 200, 'Letter preview generated', result);
  } catch (err) { next(err); }
}

export async function issueLetterController(req: Request, res: Response, next: NextFunction) {
  try {
    const { employeeId } = res.locals.validated!.params as { employeeId: string };
    const result = await letterService.issueLetter(req.auth!, employeeId, res.locals.validated!.body as never, getMeta(req, res));
    sendSuccess(res, 201, 'Letter issued successfully', result);
  } catch (err) { next(err); }
}

export async function listEmployeeLettersController(req: Request, res: Response, next: NextFunction) {
  try {
    const { employeeId } = res.locals.validated!.params as { employeeId: string };
    const result = await letterService.listEmployeeLetters(req.auth!, employeeId, 'HR');
    sendSuccess(res, 200, 'Employee letters fetched successfully', result);
  } catch (err) { next(err); }
}

export async function downloadLetterController(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = res.locals.validated!.params as { id: string };
    const pdf = await letterService.downloadLetter(req.auth!, id, 'HR', getMeta(req, res));
    sendPdf(res, pdf);
  } catch (err) { next(err); }
}

export async function revokeLetterController(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = res.locals.validated!.params as { id: string };
    const { reason } = res.locals.validated!.body as { reason: string };
    const result = await letterService.revokeLetter(req.auth!, id, reason, getMeta(req, res));
    sendSuccess(res, 200, 'Letter revoked successfully', result);
  } catch (err) { next(err); }
}

export async function listMyLettersController(req: Request, res: Response, next: NextFunction) {
  try {
    const own = await hrmsAccessService.requireOwnEmployeeProfile(req.auth!);
    const result = await letterService.listEmployeeLetters(req.auth!, own.id, 'SELF');
    sendSuccess(res, 200, 'Letters fetched successfully', result);
  } catch (err) { next(err); }
}

export async function downloadMyLetterController(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = res.locals.validated!.params as { id: string };
    const pdf = await letterService.downloadLetter(req.auth!, id, 'SELF', getMeta(req, res));
    sendPdf(res, pdf);
  } catch (err) { next(err); }
}
