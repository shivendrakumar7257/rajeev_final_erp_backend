import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import { fileTypeFromBuffer } from 'file-type';
import multer, { MulterError } from 'multer';
import sharp from 'sharp';
import { env } from '../../../config/env.js';
import { malwareScannerService } from '../../../services/security/malware-scanner.service.js';
import { ApiError } from '../../../utils/apiError.js';

const TEMP_DIR = path.join(os.tmpdir(), 'rajeev-erp-hrms-doc-uploads');
const MAX_IMAGE_INPUT_PIXELS = 40_000_000;

export const SYSTEM_ALLOWED_DOCUMENT_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const SYSTEM_ALLOWED_EXTENSIONS = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.webp']);

function ensureTempDir(): string {
  fs.mkdirSync(TEMP_DIR, { recursive: true, mode: 0o700 });
  return TEMP_DIR;
}

function normalizeDeclaredMime(mime: string | undefined): string {
  const lower = (mime ?? '').trim().toLowerCase();
  return lower === 'image/jpg' ? 'image/jpeg' : lower;
}

function isActiveOrExecutableContent(buffer: Buffer): boolean {
  if (buffer.length === 0) return true;
  // PE/MZ, ELF, shebang
  if (buffer.length >= 2 && buffer[0] === 0x4d && buffer[1] === 0x5a) return true;
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x7f &&
    buffer[1] === 0x45 &&
    buffer[2] === 0x4c &&
    buffer[3] === 0x46
  ) {
    return true;
  }
  if (buffer.length >= 2 && buffer[0] === 0x23 && buffer[1] === 0x21) return true;

  const head = buffer
    .subarray(0, Math.min(256, buffer.length))
    .toString('utf8')
    .trimStart()
    .toLowerCase();
  return (
    head.startsWith('<!doctype html') ||
    head.startsWith('<html') ||
    head.startsWith('<svg') ||
    head.startsWith('<?xml') ||
    head.startsWith('<script')
  );
}

function hasPdfMagicHeader(buffer: Buffer): boolean {
  return buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-';
}

function mapMimeToExt(mime: string): string {
  switch (mime) {
    case 'application/pdf':
      return 'pdf';
    case 'image/jpeg':
      return 'jpg';
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    default:
      return 'bin';
  }
}

export function buildEmployeeDocumentStorageKey(
  employeeId: string,
  documentId: string,
  extension: string,
): string {
  return `employees/${employeeId}/documents/${documentId}/${crypto.randomUUID()}.${extension}`;
}

export async function cleanupTempFile(file: Express.Multer.File | undefined): Promise<void> {
  if (!file?.path) return;
  await fsp.rm(file.path, { force: true }).catch(() => undefined);
}

export function createHrmsDocumentUploadMiddleware(fieldName = 'file') {
  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => {
      try {
        cb(null, ensureTempDir());
      } catch (err) {
        cb(err as Error, TEMP_DIR);
      }
    },
    filename: (_req, _file, cb) => {
      cb(null, `hrms-doc-${crypto.randomUUID()}`);
    },
  });

  const uploader = multer({
    storage,
    limits: {
      fileSize: env.HRMS_DOCUMENT_MAX_SIZE_BYTES,
      files: 1,
      fields: 20,
      fieldSize: 32 * 1024,
    },
    fileFilter: (_req, file, cb) => {
      const mime = normalizeDeclaredMime(file.mimetype);
      const ext = path.extname(file.originalname).trim().toLowerCase();
      if (!SYSTEM_ALLOWED_DOCUMENT_MIMES.has(mime) || !SYSTEM_ALLOWED_EXTENSIONS.has(ext)) {
        cb(
          ApiError.validation(
            [
              {
                field: file.fieldname,
                message: 'Supported formats are PDF, JPG, JPEG, PNG, and WEBP only',
              },
            ],
            'Unsupported document format',
            'UNSUPPORTED_FILE_FORMAT',
          ),
        );
        return;
      }
      cb(null, true);
    },
  }).single(fieldName);

  return (req: Request, res: Response, next: NextFunction): void => {
    uploader(req, res, (err: unknown) => {
      if (!err) {
        next();
        return;
      }
      void cleanupTempFile(req.file);
      if (err instanceof ApiError) {
        next(err);
        return;
      }
      if (err instanceof MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          next(
            new ApiError({
              statusCode: 413,
              code: 'FILE_TOO_LARGE',
              message: `File exceeds maximum allowed size of ${env.HRMS_DOCUMENT_MAX_SIZE_MB} MB`,
            }),
          );
          return;
        }
        next(
          ApiError.validation(
            [{ field: err.field ?? 'file', message: err.message }],
            'File upload limit exceeded',
            'FILE_LIMIT_EXCEEDED',
          ),
        );
        return;
      }
      next(ApiError.badRequest('Malformed multipart/form-data request', 'INVALID_MULTIPART'));
    });
  };
}

export const hrmsDocumentUploadMiddleware = createHrmsDocumentUploadMiddleware('file');

export interface ProcessedHrmsDocument {
  buffer: Buffer;
  mimeType: string;
  extension: string;
  size: number;
  originalFileName: string;
}

export async function validateAndProcessHrmsDocument(
  file: Express.Multer.File | undefined,
  constraints: {
    allowedFileTypes: string[];
    maximumFileSizeMB: number;
  },
): Promise<ProcessedHrmsDocument> {
  if (!file) {
    throw ApiError.validation([{ field: 'file', message: 'Document file is required' }]);
  }

  const effectiveMaxBytes = Math.min(
    env.HRMS_DOCUMENT_MAX_SIZE_BYTES,
    constraints.maximumFileSizeMB * 1024 * 1024,
  );
  if (file.size === 0) {
    throw ApiError.validation([{ field: 'file', message: 'Document file cannot be empty' }]);
  }
  if (file.size > effectiveMaxBytes) {
    throw new ApiError({
      statusCode: 413,
      code: 'FILE_TOO_LARGE',
      message: `Document exceeds maximum allowed size of ${Math.min(env.HRMS_DOCUMENT_MAX_SIZE_MB, constraints.maximumFileSizeMB)} MB`,
    });
  }

  const buffer = await fsp.readFile(file.path);
  if (isActiveOrExecutableContent(buffer)) {
    throw ApiError.validation(
      [{ field: 'file', message: 'Executable, HTML, SVG, or XML files are forbidden' }],
      'Invalid document file content',
      'INVALID_FILE_SIGNATURE',
    );
  }

  const declaredMime = normalizeDeclaredMime(file.mimetype);
  const detected = await fileTypeFromBuffer(buffer);
  const detectedMime = detected?.mime ?? (hasPdfMagicHeader(buffer) ? 'application/pdf' : undefined);

  if (
    !detectedMime ||
    !SYSTEM_ALLOWED_DOCUMENT_MIMES.has(detectedMime) ||
    declaredMime !== detectedMime
  ) {
    throw ApiError.validation(
      [
        {
          field: 'file',
          message: 'File content signature does not match declared supported format (PDF, JPG, PNG, WEBP)',
        },
      ],
      'Invalid file signature',
      'INVALID_FILE_SIGNATURE',
    );
  }

  // Category may only narrow, never broaden, system-wide allowed types
  const normalizedCategoryTypes = new Set(constraints.allowedFileTypes.map(normalizeDeclaredMime));
  if (normalizedCategoryTypes.size > 0 && !normalizedCategoryTypes.has(detectedMime)) {
    throw ApiError.validation(
      [
        {
          field: 'file',
          message: `File type ${detectedMime} is not allowed for this document category`,
        },
      ],
      'Unsupported file type for category',
      'CATEGORY_FILE_TYPE_NOT_ALLOWED',
    );
  }

  if (detectedMime === 'application/pdf') {
    if (!hasPdfMagicHeader(buffer)) {
      throw ApiError.validation(
        [{ field: 'file', message: 'Corrupted or invalid PDF header' }],
        'Invalid PDF file',
        'INVALID_FILE_SIGNATURE',
      );
    }
    const textPreview = buffer.toString('latin1');
    if (!textPreview.includes('%%EOF') && !textPreview.includes('/Type')) {
      throw ApiError.validation(
        [{ field: 'file', message: 'PDF file appears corrupted or incomplete' }],
        'Corrupted PDF file',
        'CORRUPT_DOCUMENT',
      );
    }
  } else {
    const expectedFormat =
      detectedMime === 'image/jpeg' ? 'jpeg' : detectedMime === 'image/png' ? 'png' : 'webp';
    try {
      const meta = await sharp(buffer, {
        limitInputPixels: MAX_IMAGE_INPUT_PIXELS,
        failOn: 'error',
      }).metadata();
      if (!meta.format || meta.format !== expectedFormat || !meta.width || !meta.height) {
        throw new Error('Image format mismatch');
      }
      await sharp(buffer, { limitInputPixels: MAX_IMAGE_INPUT_PIXELS, failOn: 'error' })
        .resize(1, 1)
        .raw()
        .toBuffer();
    } catch {
      throw ApiError.validation(
        [{ field: 'file', message: 'Image file is corrupted or exceeds safe pixel limits' }],
        'Corrupted document image',
        'CORRUPT_IMAGE',
      );
    }
  }

  // Malware scanner integration boundary
  const scan = await malwareScannerService.scanBuffer(buffer, {
    mimeType: detectedMime,
    size: buffer.byteLength,
  });
  if (scan.status === 'INFECTED') {
    throw ApiError.validation(
      [{ field: 'file', message: 'Uploaded file failed security malware scan' }],
      'File rejected by security scan',
      'MALWARE_DETECTED',
    );
  }

  return {
    buffer,
    mimeType: detectedMime,
    extension: mapMimeToExt(detectedMime),
    size: buffer.byteLength,
    originalFileName: path.basename(file.originalname || `document.${mapMimeToExt(detectedMime)}`),
  };
}
