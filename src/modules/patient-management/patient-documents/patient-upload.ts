import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { env } from '../../../config/env.js';
import { ApiError } from '../../../utils/apiError.js';
import {
  cleanupTempFile,
  createHrmsDocumentUploadMiddleware,
  validateAndProcessHrmsDocument,
  type ProcessedHrmsDocument,
} from '../../hrms/documents/document.upload.js';
import {
  readDecryptedPrivateFile,
  storeEncryptedPrivateFile,
} from '../../doctor-management/doctor-upload.js';

export const patientFileUploadMiddleware = createHrmsDocumentUploadMiddleware('file');

const spreadsheetUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, os.tmpdir()),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      cb(null, `rajeev-p17-import-${crypto.randomUUID()}${ext === '.xlsx' ? '.xlsx' : '.csv'}`);
    },
  }),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const lower = file.originalname.toLowerCase();
    if (lower.endsWith('.csv') || lower.endsWith('.xlsx')) {
      cb(null, true);
      return;
    }
    cb(ApiError.validation([{ field: 'file', message: 'Only .csv and .xlsx files are allowed for patient import' }]));
  },
}).single('file');

export function patientSpreadsheetUploadMiddleware(req: Request, res: Response, next: NextFunction): void {
  spreadsheetUpload(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) {
      next(ApiError.validation([{ field: 'file', message: err.message }]));
      return;
    }
    next(err);
  });
}

export { cleanupTempFile, readDecryptedPrivateFile, storeEncryptedPrivateFile };

export async function validatePatientUploadedFile(
  file: Express.Multer.File | undefined,
  options?: { allowedMimeTypes?: string[]; maxSizeMB?: number },
): Promise<ProcessedHrmsDocument> {
  return validateAndProcessHrmsDocument(file, {
    allowedFileTypes: options?.allowedMimeTypes ?? [
      'application/pdf',
      'image/jpeg',
      'image/png',
      'image/webp',
    ],
    maximumFileSizeMB: options?.maxSizeMB ?? env.PATIENT_DOCUMENT_MAX_SIZE_MB,
  });
}

export function buildPatientDocumentStorageKey(
  organizationId: string,
  patientId: string,
  extension: string,
): string {
  return `organizations/${organizationId}/patients/${patientId}/documents/${crypto.randomUUID()}.${extension}`;
}

export function buildPatientPhotoStorageKey(
  organizationId: string,
  patientId: string,
  extension: string,
): string {
  return `organizations/${organizationId}/patients/${patientId}/photo/${crypto.randomUUID()}.${extension}`;
}

export function buildPatientIdCardStorageKey(
  organizationId: string,
  patientId: string,
): string {
  return `organizations/${organizationId}/patients/${patientId}/id-cards/${crypto.randomUUID()}.pdf`;
}

export function validateWithPatientFileCleanup(
  mw: (req: Request, res: Response, next: NextFunction) => void,
) {
  return (req: Request, res: Response, next: NextFunction) => {
    mw(req, res, (err?: unknown) => {
      if (err) void cleanupTempFile(req.file);
      next(err);
    });
  };
}
