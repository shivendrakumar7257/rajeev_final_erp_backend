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
import { ApiError } from '../../../utils/apiError.js';
import { encryptIdentityDocument } from '../../../utils/encryption.js';

const TEMP_DIR = path.join(os.tmpdir(), 'rajeev-erp-attendance-selfies');
const MAX_INPUT_PIXELS = 25_000_000; // Restrict pixel bombs
const MAX_SELFIE_DIMENSION = 1280;

const ALLOWED_SELFIE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_SELFIE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

function ensureTempDir(): string {
  fs.mkdirSync(TEMP_DIR, { recursive: true, mode: 0o700 });
  return TEMP_DIR;
}

function normalizeMime(mime: string | undefined): string {
  const lower = (mime ?? '').trim().toLowerCase();
  return lower === 'image/jpg' ? 'image/jpeg' : lower;
}

export function buildAttendanceSelfieStorageKey(
  employeeId: string,
  attendanceId: string,
): string {
  return `attendance/${employeeId}/${attendanceId}/${crypto.randomUUID()}.webp.enc`;
}

export async function cleanupSelfieTempFile(file: Express.Multer.File | undefined): Promise<void> {
  if (!file?.path) return;
  await fsp.rm(file.path, { force: true }).catch(() => undefined);
}

/**
 * Optional multipart middleware: passes through application/json requests untouched,
 * and handles multipart/form-data with optional single `selfie` image field.
 */
export function optionalSelfieUploadMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const contentType = req.header('content-type') ?? '';
  if (!contentType.toLowerCase().startsWith('multipart/form-data')) {
    next();
    return;
  }

  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => {
      try {
        cb(null, ensureTempDir());
      } catch (err) {
        cb(err as Error, TEMP_DIR);
      }
    },
    filename: (_req, _file, cb) => {
      cb(null, `selfie-${crypto.randomUUID()}`);
    },
  });

  const maxBytes = env.ATTENDANCE_SELFIE_MAX_SIZE_BYTES;
  const uploader = multer({
    storage,
    limits: {
      fileSize: maxBytes,
      files: 1,
      fields: 20,
      fieldSize: 16 * 1024,
    },
    fileFilter: (_req, file, cb) => {
      const mime = normalizeMime(file.mimetype);
      const ext = path.extname(file.originalname || '').trim().toLowerCase();
      if (!ALLOWED_SELFIE_MIMES.has(mime) || (ext && !ALLOWED_SELFIE_EXTS.has(ext))) {
        cb(
          ApiError.validation(
            [{ field: 'selfie', message: 'Supported selfie formats are JPG, JPEG, PNG, and WEBP' }],
            'Invalid selfie format',
            'INVALID_SELFIE_MIME',
          ),
        );
        return;
      }
      cb(null, true);
    },
  }).single('selfie');

  uploader(req, res, (err: unknown) => {
    if (!err) {
      next();
      return;
    }
    void cleanupSelfieTempFile(req.file);
    if (err instanceof ApiError) {
      next(err);
      return;
    }
    if (err instanceof MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        next(
          new ApiError({
            statusCode: 413,
            code: 'SELFIE_TOO_LARGE',
            message: `Selfie exceeds maximum allowed size of ${env.ATTENDANCE_SELFIE_MAX_SIZE_MB} MB`,
          }),
        );
        return;
      }
      next(
        ApiError.validation(
          [{ field: err.field ?? 'selfie', message: err.message }],
          'Selfie upload limit exceeded',
          'FILE_LIMIT_EXCEEDED',
        ),
      );
      return;
    }
    next(ApiError.badRequest('Malformed multipart/form-data request', 'INVALID_MULTIPART'));
  });
}

export interface ProcessedEncryptedSelfie {
  encryptedBuffer: Buffer;
  mimeType: 'image/webp';
  sizeBytes: number;
}

/**
 * Validates magic signature, strips EXIF metadata, auto-rotates, resizes safely,
 * converts to WEBP, and encrypts with AES-256-GCM before storage.
 */
export async function validateProcessAndEncryptSelfie(
  file: Express.Multer.File,
): Promise<ProcessedEncryptedSelfie> {
  if (file.size === 0) {
    throw ApiError.validation([{ field: 'selfie', message: 'Selfie image cannot be empty' }]);
  }
  if (file.size > env.ATTENDANCE_SELFIE_MAX_SIZE_BYTES) {
    throw new ApiError({
      statusCode: 413,
      code: 'SELFIE_TOO_LARGE',
      message: `Selfie exceeds maximum allowed size of ${env.ATTENDANCE_SELFIE_MAX_SIZE_MB} MB`,
    });
  }

  const raw = await fsp.readFile(file.path);
  const detected = await fileTypeFromBuffer(raw);
  const declared = normalizeMime(file.mimetype);

  if (!detected || !ALLOWED_SELFIE_MIMES.has(detected.mime) || detected.mime !== declared) {
    throw ApiError.validation(
      [
        {
          field: 'selfie',
          message: 'Selfie file content signature does not match declared image format (JPG, PNG, WEBP)',
        },
      ],
      'Invalid selfie signature',
      'INVALID_SELFIE_MIME',
    );
  }

  let webpBuffer: Buffer;
  try {
    const meta = await sharp(raw, {
      limitInputPixels: MAX_INPUT_PIXELS,
      failOn: 'error',
    }).metadata();
    if (!meta.width || !meta.height) {
      throw new Error('Missing image dimensions');
    }
    // Auto-rotate from EXIF orientation, resize within bounds, strip all EXIF/metadata, encode WEBP
    webpBuffer = await sharp(raw, {
      limitInputPixels: MAX_INPUT_PIXELS,
      failOn: 'error',
    })
      .rotate()
      .resize({
        width: MAX_SELFIE_DIMENSION,
        height: MAX_SELFIE_DIMENSION,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: 82 })
      .toBuffer();
  } catch {
    throw ApiError.validation(
      [{ field: 'selfie', message: 'Corrupted selfie image or image exceeds pixel limits' }],
      'Invalid selfie image',
      'CORRUPT_IMAGE',
    );
  }

  const encryptedBuffer = encryptIdentityDocument(webpBuffer);
  return {
    encryptedBuffer,
    mimeType: 'image/webp',
    sizeBytes: webpBuffer.byteLength,
  };
}
