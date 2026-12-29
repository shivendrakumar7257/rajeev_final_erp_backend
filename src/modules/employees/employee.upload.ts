import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import { fileTypeFromBuffer } from 'file-type';
import multer, { MulterError } from 'multer';
import sharp from 'sharp';
import { env } from '../../config/env.js';
import { ApiError } from '../../utils/apiError.js';
import type { ProcessedEmployeeDocument, ProcessedEmployeePhoto } from './employee.types.js';

const TEMP_UPLOAD_DIR = path.join(os.tmpdir(), 'rajeev-erp-employee-uploads');
const MAX_PROFILE_PHOTO_WIDTH = 1024;
const MAX_IMAGE_INPUT_PIXELS = 40_000_000;
const WEBP_QUALITY = 82;

const ALLOWED_PHOTO_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_PHOTO_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const ALLOWED_DOCUMENT_MIMES = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_DOCUMENT_EXTENSIONS = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.webp']);

function ensureTempDir(): string {
  fs.mkdirSync(TEMP_UPLOAD_DIR, { recursive: true, mode: 0o700 });
  return TEMP_UPLOAD_DIR;
}

function normalizeDeclaredMime(mime: string | undefined): string {
  const lower = (mime ?? '').trim().toLowerCase();
  return lower === 'image/jpg' ? 'image/jpeg' : lower;
}

function getLowerExtension(originalName: string): string {
  return path.extname(originalName).trim().toLowerCase();
}

export function buildEmployeeProfilePhotoKey(employeeId: string): string {
  return `employees/${employeeId}/profile/${crypto.randomUUID()}.webp`;
}

export function buildEmployeeIdentityDocumentKey(
  employeeId: string,
  extension: ProcessedEmployeeDocument['extension'],
): string {
  return `employees/${employeeId}/identity/${crypto.randomUUID()}.${extension}`;
}

function isExecutableOrActiveContent(buffer: Buffer): boolean {
  if (buffer.length === 0) return true;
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

export interface UploadedEmployeeFiles {
  profilePhoto?: Express.Multer.File;
  aadhaarDocuments: Express.Multer.File[];
}

export function extractUploadedEmployeeFiles(req: Request): UploadedEmployeeFiles {
  const filesMap = req.files as Record<string, Express.Multer.File[]> | undefined;
  return {
    profilePhoto: filesMap?.profilePhoto?.[0],
    aadhaarDocuments: filesMap?.aadhaarDocuments ?? [],
  };
}

export async function cleanupEmployeeTempFiles(files: Express.Multer.File[]): Promise<void> {
  await Promise.all(
    files.map(async (file) => {
      if (!file.path) return;
      await fsp.rm(file.path, { force: true }).catch(() => undefined);
    }),
  );
}

export function createEmployeeUploadMiddleware() {
  const maxFileSize = Math.max(env.ADMIN_PHOTO_MAX_SIZE_BYTES, env.ADMIN_DOCUMENT_MAX_SIZE_BYTES);

  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => {
      try {
        cb(null, ensureTempDir());
      } catch (err) {
        cb(err as Error, TEMP_UPLOAD_DIR);
      }
    },
    filename: (_req, _file, cb) => {
      cb(null, `employee-upload-${crypto.randomUUID()}`);
    },
  });

  const fileFilter: multer.Options['fileFilter'] = (_req, file, cb) => {
    const mime = normalizeDeclaredMime(file.mimetype);
    const ext = getLowerExtension(file.originalname);

    if (file.fieldname === 'profilePhoto') {
      if (!ALLOWED_PHOTO_MIMES.has(mime) || !ALLOWED_PHOTO_EXTENSIONS.has(ext)) {
        cb(
          ApiError.validation(
            [{ field: 'profilePhoto', message: 'Profile photo must be JPG, JPEG, PNG, or WEBP' }],
            'Unsupported profile photo format',
            'UNSUPPORTED_FILE_FORMAT',
          ),
        );
        return;
      }
      cb(null, true);
      return;
    }

    if (file.fieldname === 'aadhaarDocuments') {
      if (!ALLOWED_DOCUMENT_MIMES.has(mime) || !ALLOWED_DOCUMENT_EXTENSIONS.has(ext)) {
        cb(
          ApiError.validation(
            [
              {
                field: 'aadhaarDocuments',
                message: 'Aadhaar documents must be PDF, JPG, JPEG, PNG, or WEBP',
              },
            ],
            'Unsupported Aadhaar document format',
            'UNSUPPORTED_FILE_FORMAT',
          ),
        );
        return;
      }
      cb(null, true);
      return;
    }

    cb(
      ApiError.validation(
        [{ field: file.fieldname, message: `Unexpected file field: ${file.fieldname}` }],
        'Unexpected file upload field',
        'UNEXPECTED_FILE_FIELD',
      ),
    );
  };

  const uploader = multer({
    storage,
    fileFilter,
    limits: {
      fileSize: maxFileSize,
      files: 3, // 1 profilePhoto + max 2 aadhaarDocuments
      fields: 30,
      fieldSize: 64 * 1024, // Allows rich assignments JSON payload
    },
  }).fields([
    { name: 'profilePhoto', maxCount: 1 },
    { name: 'aadhaarDocuments', maxCount: 2 },
  ]);

  return (req: Request, res: Response, next: NextFunction): void => {
    uploader(req, res, (err: unknown) => {
      if (!err) {
        next();
        return;
      }

      const partial = extractUploadedEmployeeFiles(req);
      void cleanupEmployeeTempFiles([
        ...(partial.profilePhoto ? [partial.profilePhoto] : []),
        ...partial.aadhaarDocuments,
      ]);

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
              message: 'Uploaded file exceeds the maximum allowed size limit',
            }),
          );
          return;
        }
        next(
          ApiError.validation(
            [{ field: err.field ?? 'files', message: err.message }],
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

export const employeeUploadMiddleware = createEmployeeUploadMiddleware();

function mapDetectedImageMimeToSharpFormat(mime: string): 'jpeg' | 'png' | 'webp' | null {
  if (mime === 'image/jpeg') return 'jpeg';
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  return null;
}

function mapDetectedDocMimeToExtension(mime: string): ProcessedEmployeeDocument['extension'] | null {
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
      return null;
  }
}

export async function processEmployeeProfilePhoto(
  file: Express.Multer.File,
): Promise<ProcessedEmployeePhoto> {
  if (file.size === 0) {
    throw ApiError.validation([{ field: 'profilePhoto', message: 'Profile photo cannot be empty' }]);
  }
  if (file.size > env.ADMIN_PHOTO_MAX_SIZE_BYTES) {
    throw new ApiError({
      statusCode: 413,
      code: 'FILE_TOO_LARGE',
      message: `Profile photo exceeds maximum allowed size of ${env.ADMIN_PHOTO_MAX_SIZE_MB} MB`,
    });
  }

  const buffer = await fsp.readFile(file.path);
  if (isExecutableOrActiveContent(buffer)) {
    throw ApiError.validation(
      [{ field: 'profilePhoto', message: 'Executable or active content files are not allowed' }],
      'Invalid profile photo file',
      'INVALID_FILE_SIGNATURE',
    );
  }

  const detected = await fileTypeFromBuffer(buffer);
  const declaredMime = normalizeDeclaredMime(file.mimetype);
  if (!detected || !ALLOWED_PHOTO_MIMES.has(detected.mime) || declaredMime !== detected.mime) {
    throw ApiError.validation(
      [{ field: 'profilePhoto', message: 'Profile photo content does not match a supported image format' }],
      'Invalid profile photo file signature',
      'INVALID_FILE_SIGNATURE',
    );
  }

  const expectedFormat = mapDetectedImageMimeToSharpFormat(detected.mime);
  if (!expectedFormat) {
    throw ApiError.validation(
      [{ field: 'profilePhoto', message: 'Unsupported profile photo format' }],
      'Unsupported profile photo format',
      'UNSUPPORTED_FILE_FORMAT',
    );
  }

  try {
    const metadata = await sharp(buffer, { limitInputPixels: MAX_IMAGE_INPUT_PIXELS, failOn: 'error' }).metadata();
    if (!metadata.format || metadata.format !== expectedFormat || !metadata.width || !metadata.height) {
      throw new Error('Format mismatch');
    }

    const webpBuffer = await sharp(buffer, { limitInputPixels: MAX_IMAGE_INPUT_PIXELS, failOn: 'error' })
      .rotate()
      .resize({ width: MAX_PROFILE_PHOTO_WIDTH, withoutEnlargement: true, fit: 'inside' })
      .webp({ quality: WEBP_QUALITY })
      .toBuffer();

    return {
      buffer: webpBuffer,
      mimeType: 'image/webp',
      extension: 'webp',
      size: webpBuffer.byteLength,
    };
  } catch {
    throw ApiError.validation(
      [{ field: 'profilePhoto', message: 'Profile photo is corrupted or exceeds safe limits' }],
      'Invalid or corrupted profile photo',
      'CORRUPT_IMAGE',
    );
  }
}

export async function processEmployeeAadhaarDocuments(
  files: Express.Multer.File[],
): Promise<ProcessedEmployeeDocument[]> {
  if (files.length < 1 || files.length > 2) {
    throw ApiError.validation(
      [{ field: 'aadhaarDocuments', message: 'Upload 1 PDF or 1-2 front/back image files' }],
      'Invalid Aadhaar document count',
    );
  }

  const processed: ProcessedEmployeeDocument[] = [];
  for (const file of files) {
    if (file.size === 0) {
      throw ApiError.validation([
        { field: 'aadhaarDocuments', message: 'Aadhaar document file cannot be empty' },
      ]);
    }
    if (file.size > env.ADMIN_DOCUMENT_MAX_SIZE_BYTES) {
      throw new ApiError({
        statusCode: 413,
        code: 'FILE_TOO_LARGE',
        message: `Aadhaar document exceeds maximum allowed size of ${env.ADMIN_DOCUMENT_MAX_SIZE_MB} MB`,
      });
    }

    const buffer = await fsp.readFile(file.path);
    if (isExecutableOrActiveContent(buffer)) {
      throw ApiError.validation(
        [{ field: 'aadhaarDocuments', message: 'Executable or active content files are not allowed' }],
        'Invalid Aadhaar document file',
        'INVALID_FILE_SIGNATURE',
      );
    }

    const declaredMime = normalizeDeclaredMime(file.mimetype);
    const detected = await fileTypeFromBuffer(buffer);
    const detectedMime = detected?.mime ?? (hasPdfMagicHeader(buffer) ? 'application/pdf' : undefined);

    if (!detectedMime || !ALLOWED_DOCUMENT_MIMES.has(detectedMime) || declaredMime !== detectedMime) {
      throw ApiError.validation(
        [
          {
            field: 'aadhaarDocuments',
            message: 'Aadhaar document content does not match declared supported format (PDF, JPG, PNG, WEBP)',
          },
        ],
        'Invalid Aadhaar document file signature',
        'INVALID_FILE_SIGNATURE',
      );
    }

    const extension = mapDetectedDocMimeToExtension(detectedMime);
    if (!extension) {
      throw ApiError.validation(
        [{ field: 'aadhaarDocuments', message: 'Unsupported Aadhaar document format' }],
        'Unsupported Aadhaar document format',
        'UNSUPPORTED_FILE_FORMAT',
      );
    }

    if (detectedMime !== 'application/pdf') {
      const expectedFormat = mapDetectedImageMimeToSharpFormat(detectedMime);
      try {
        const meta = await sharp(buffer, { limitInputPixels: MAX_IMAGE_INPUT_PIXELS, failOn: 'error' }).metadata();
        if (!meta.format || meta.format !== expectedFormat || !meta.width || !meta.height) {
          throw new Error('Corrupt document image');
        }
        await sharp(buffer, { limitInputPixels: MAX_IMAGE_INPUT_PIXELS, failOn: 'error' })
          .resize(1, 1)
          .raw()
          .toBuffer();
      } catch {
        throw ApiError.validation(
          [{ field: 'aadhaarDocuments', message: 'Aadhaar document image is corrupted or exceeds safe limits' }],
          'Invalid or corrupted Aadhaar document',
          'CORRUPT_IMAGE',
        );
      }
    } else if (!hasPdfMagicHeader(buffer)) {
      throw ApiError.validation(
        [{ field: 'aadhaarDocuments', message: 'Invalid PDF file signature' }],
        'Invalid Aadhaar document file signature',
        'INVALID_FILE_SIGNATURE',
      );
    }

    processed.push({
      buffer,
      mimeType: detectedMime as ProcessedEmployeeDocument['mimeType'],
      extension,
      size: buffer.byteLength,
    });
  }

  // Enforce rule: either 1 PDF OR 1-2 images (never 2 PDFs or mixed PDF+image)
  const pdfCount = processed.filter((p) => p.mimeType === 'application/pdf').length;
  if (pdfCount > 0 && processed.length > 1) {
    throw ApiError.validation(
      [
        {
          field: 'aadhaarDocuments',
          message: 'Upload either a single PDF file or up to two front/back image files',
        },
      ],
      'Invalid Aadhaar document combination',
    );
  }

  return processed;
}
