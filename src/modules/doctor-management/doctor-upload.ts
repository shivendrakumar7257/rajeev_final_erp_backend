import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import {
  cleanupTempFile,
  createHrmsDocumentUploadMiddleware,
  validateAndProcessHrmsDocument,
  type ProcessedHrmsDocument,
} from '../hrms/documents/document.upload.js';
import { encryptIdentityDocument, decryptIdentityDocument } from '../../utils/encryption.js';
import { storageService } from '../../services/storage/storage.service.js';
import { env } from '../../config/env.js';

export const doctorFileUploadMiddleware = createHrmsDocumentUploadMiddleware('file');
export { cleanupTempFile };

export async function validateDoctorUploadedFile(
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
    maximumFileSizeMB: options?.maxSizeMB ?? env.HRMS_DOCUMENT_MAX_SIZE_MB,
  });
}

export function buildDoctorDocumentStorageKey(
  organizationId: string,
  doctorId: string,
  category: string,
  extension: string,
): string {
  return `organizations/${organizationId}/doctors/${doctorId}/${category.toLowerCase()}/${crypto.randomUUID()}.${extension}`;
}

export function buildClinicalAttachmentStorageKey(
  organizationId: string,
  patientId: string,
  extension: string,
): string {
  return `organizations/${organizationId}/clinical/${patientId}/${crypto.randomUUID()}.${extension}`;
}

export async function storeEncryptedPrivateFile(
  storageKey: string,
  plaintextBuffer: Buffer,
  _mimeType: string,
): Promise<{ checksumSha256: string; encryptedSize: number }> {
  const checksumSha256 = crypto.createHash('sha256').update(plaintextBuffer).digest('hex');
  const encrypted = encryptIdentityDocument(plaintextBuffer);
  await storageService.putObject({
    key: storageKey,
    body: encrypted,
    contentType: 'application/octet-stream',
  });
  return { checksumSha256, encryptedSize: encrypted.byteLength };
}

export async function readDecryptedPrivateFile(storageKey: string): Promise<Buffer> {
  const result = await storageService.getObjectStream(storageKey);
  const chunks: Buffer[] = [];
  for await (const chunk of result.stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array));
  }
  const encrypted = Buffer.concat(chunks);
  return decryptIdentityDocument(encrypted);
}

export function validateWithDoctorFileCleanup(mw: (req: Request, res: Response, next: NextFunction) => void) {
  return (req: Request, res: Response, next: NextFunction) => {
    mw(req, res, (err?: unknown) => {
      if (err) void cleanupTempFile(req.file);
      next(err);
    });
  };
}
