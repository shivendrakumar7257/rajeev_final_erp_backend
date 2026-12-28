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
import type { ProcessedAadhaarDocument, ProcessedProfilePhoto } from './admin.types.js';

const TEMP_UPLOAD_DIR = path.join(os.tmpdir(), 'rajeev-erp-admin-uploads');
const MAX_PROFILE_PHOTO_WIDTH = 1024;
const MAX_IMAGE_INPUT_PIXELS = 40_000_000;
const WEBP_QUALITY = 82;

const ALLOWED_PHOTO_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_PHOTO_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

const ALLOWED_DOCUMENT_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
]);
const ALLOWED_DOCUMENT_EXTENSIONS = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.webp']);

function ensureTempDir(): string {
  fs.mkdirSync(TEMP_UPLOAD_DIR, { recursive: true, mode: 0o700 });
  return TEMP_UPLOAD_DIR;
}

function normalizeDeclaredMime(mime: string | undefined): string {
  const lower = (mime ?? '').trim().toLowerCase();
  if (lower === 'image/jpg') return 'image/jpeg';
  return lower;
}

function getLowerExtension(originalName: string): string {
  return path.extname(originalName).trim().toLowerCase();
}

export function buildAdminProfilePhotoKey(adminId: string): string {
  return `admins/${adminId}/profile/${crypto.randomUUID()}.webp`;
}

export function buildAdminAadhaarDocumentKey(
  adminId: string,
  extension: ProcessedAadhaarDocument['extension'],
): string {
  // Never include Aadhaar digits or original client filenames in object keys
  return `admins/${adminId}/identity/${crypto.randomUUID()}.${extension}`;
}

function isExecutableOrActiveContent(buffer: Buffer): boolean {
  if (buffer.length === 0) return true;

  // Windows PE / DOS MZ executable
  if (buffer.length >= 2 && buffer[0] === 0x4d && buffer[1] === 0x5a) return true;
  // Linux ELF executable
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x7f &&
    buffer[1] === 0x45 &&
    buffer[2] === 0x4c &&
    buffer[3] === 0x46
  ) {
    return true;
  }
  // Mach-O executables
  if (buffer.length >= 4) {
    const magic = buffer.readUInt32BE(0);
    if (
      magic === 0xfeedface ||
      magic === 0xcefaedfe ||
      magic === 0xfeedfacf ||
      magic === 0xcffaedfe ||
      magic === 0xcafebabe
    ) {
      return true;
    }
  }
  // Shell script shebang (#!)
  if (buffer.length >= 2 && buffer[0] === 0x23 && buffer[1] === 0x21) return true;

  // Reject HTML / SVG / XML / JavaScript payloads disguised as documents or images
  const head = buffer
    .subarray(0, Math.min(256, buffer.length))
    .toString('utf8')
    .trimStart()
    .toLowerCase();
  if (
    head.startsWith('<!doctype html') ||
    head.startsWith('<html') ||
    head.startsWith('<svg') ||
    head.startsWith('<?xml') ||
    head.startsWith('<script')
  ) {
    return true;
  }

  return false;
}

function hasPdfMagicHeader(buffer: Buffer): boolean {
  if (buffer.length < 5) return false;
  return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
}

export interface UploadedAdminFiles {
  profilePhoto?: Express.Multer.File;
  aadhaarDocument?: Express.Multer.File;
}

export function extractUploadedAdminFiles(req: Request): UploadedAdminFiles {
  const filesMap = req.files as Record<string, Express.Multer.File[]> | undefined;
  return {
    profilePhoto: filesMap?.profilePhoto?.[0],
    aadhaarDocument: filesMap?.aadhaarDocument?.[0],
  };
}

export async function cleanupAdminTempFiles(files: Express.Multer.File[]): Promise<void> {
  await Promise.all(
    files.map(async (file) => {
      if (!file.path) return;
      await fsp.rm(file.path, { force: true }).catch(() => undefined);
    }),
  );
}

export function createAdminUploadMiddleware() {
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
      // Never use client-provided filenames or Aadhaar numbers on disk
      cb(null, `admin-upload-${crypto.randomUUID()}`);
    },
  });

  const fileFilter: multer.Options['fileFilter'] = (_req, file, cb) => {
    const mime = normalizeDeclaredMime(file.mimetype);
    const ext = getLowerExtension(file.originalname);

    if (file.fieldname === 'profilePhoto') {
      if (!ALLOWED_PHOTO_MIMES.has(mime) || !ALLOWED_PHOTO_EXTENSIONS.has(ext)) {
        cb(
          ApiError.validation(
            [
              {
                field: 'profilePhoto',
                message: 'Profile photo must be a JPG, JPEG, PNG, or WEBP file',
              },
            ],
            'Unsupported profile photo format',
            'UNSUPPORTED_FILE_FORMAT',
          ),
        );
        return;
      }
      cb(null, true);
      return;
    }

    if (file.fieldname === 'aadhaarDocument') {
      if (!ALLOWED_DOCUMENT_MIMES.has(mime) || !ALLOWED_DOCUMENT_EXTENSIONS.has(ext)) {
        cb(
          ApiError.validation(
            [
              {
                field: 'aadhaarDocument',
                message: 'Aadhaar document must be a PDF, JPG, JPEG, PNG, or WEBP file',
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
        [
          {
            field: file.fieldname,
            message: `Unexpected file field: ${file.fieldname}`,
          },
        ],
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
      files: 2,
      fields: 20,
      fieldSize: 10 * 1024,
    },
  }).fields([
    { name: 'profilePhoto', maxCount: 1 },
    { name: 'aadhaarDocument', maxCount: 1 },
  ]);

  return (req: Request, res: Response, next: NextFunction): void => {
    uploader(req, res, (err: unknown) => {
      if (!err) {
        next();
        return;
      }

      const partial = extractUploadedAdminFiles(req);
      const partialList = [
        ...(partial.profilePhoto ? [partial.profilePhoto] : []),
        ...(partial.aadhaarDocument ? [partial.aadhaarDocument] : []),
      ];
      void cleanupAdminTempFiles(partialList);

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
        if (err.code === 'LIMIT_UNEXPECTED_FILE') {
          const field = err.field ?? 'files';
          const message =
            field === 'profilePhoto'
              ? 'Only one profile photo may be uploaded'
              : field === 'aadhaarDocument'
                ? 'Only one Aadhaar document may be uploaded'
                : `Unexpected file field: ${field}`;
          next(ApiError.validation([{ field, message }], message, 'FILE_LIMIT_EXCEEDED'));
          return;
        }
        if (err.code === 'LIMIT_FILE_COUNT') {
          next(
            ApiError.validation(
              [
                {
                  field: 'files',
                  message: 'Only 1 profile photo and 1 Aadhaar document are allowed',
                },
              ],
              'Too many uploaded files',
              'FILE_LIMIT_EXCEEDED',
            ),
          );
          return;
        }
        next(
          ApiError.validation(
            [{ field: err.field ?? 'multipart', message: err.message }],
            'Invalid multipart upload request',
          ),
        );
        return;
      }

      next(ApiError.badRequest('Malformed multipart/form-data request', 'INVALID_MULTIPART'));
    });
  };
}

export const adminUploadMiddleware = createAdminUploadMiddleware();

function mapDetectedImageMimeToSharpFormat(mime: string): 'jpeg' | 'png' | 'webp' | null {
  if (mime === 'image/jpeg') return 'jpeg';
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  return null;
}

function mapDetectedDocMimeToExtension(
  mime: string,
): ProcessedAadhaarDocument['extension'] | null {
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

export async function processAdminProfilePhoto(
  file: Express.Multer.File,
): Promise<ProcessedProfilePhoto> {
  if (file.size === 0) {
    throw ApiError.validation([
      { field: 'profilePhoto', message: 'Profile photo file cannot be empty' },
    ]);
  }
  if (file.size > env.ADMIN_PHOTO_MAX_SIZE_BYTES) {
    throw new ApiError({
      statusCode: 413,
      code: 'FILE_TOO_LARGE',
      message: `Profile photo exceeds the maximum allowed size of ${env.ADMIN_PHOTO_MAX_SIZE_MB} MB`,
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

  if (!detected || !ALLOWED_PHOTO_MIMES.has(detected.mime)) {
    throw ApiError.validation(
      [
        {
          field: 'profilePhoto',
          message: 'Profile photo content does not match a supported format (JPG, PNG, WEBP)',
        },
      ],
      'Invalid profile photo file signature',
      'INVALID_FILE_SIGNATURE',
    );
  }

  if (declaredMime !== detected.mime) {
    throw ApiError.validation(
      [
        {
          field: 'profilePhoto',
          message: 'Declared profile photo MIME type does not match actual file content',
        },
      ],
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
    const metadata = await sharp(buffer, {
      limitInputPixels: MAX_IMAGE_INPUT_PIXELS,
      failOn: 'error',
    }).metadata();

    if (!metadata.format || metadata.format !== expectedFormat || !metadata.width || !metadata.height) {
      throw new Error('Image container format mismatch');
    }

    // Auto-rotate, resize max width 1024px preserving aspect ratio, convert to WEBP, strip metadata
    const webpBuffer = await sharp(buffer, {
      limitInputPixels: MAX_IMAGE_INPUT_PIXELS,
      failOn: 'error',
    })
      .rotate()
      .resize({
        width: MAX_PROFILE_PHOTO_WIDTH,
        withoutEnlargement: true,
        fit: 'inside',
      })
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
      [
        {
          field: 'profilePhoto',
          message: 'Profile photo is corrupted or exceeds safe image decoding limits',
        },
      ],
      'Invalid or corrupted profile photo',
      'CORRUPT_IMAGE',
    );
  }
}

export async function processAdminAadhaarDocument(
  file: Express.Multer.File,
): Promise<ProcessedAadhaarDocument> {
  if (file.size === 0) {
    throw ApiError.validation([
      { field: 'aadhaarDocument', message: 'Aadhaar document file cannot be empty' },
    ]);
  }
  if (file.size > env.ADMIN_DOCUMENT_MAX_SIZE_BYTES) {
    throw new ApiError({
      statusCode: 413,
      code: 'FILE_TOO_LARGE',
      message: `Aadhaar document exceeds the maximum allowed size of ${env.ADMIN_DOCUMENT_MAX_SIZE_MB} MB`,
    });
  }

  const buffer = await fsp.readFile(file.path);

  if (isExecutableOrActiveContent(buffer)) {
    throw ApiError.validation(
      [
        {
          field: 'aadhaarDocument',
          message: 'Executable or active content files are not allowed',
        },
      ],
      'Invalid Aadhaar document file',
      'INVALID_FILE_SIGNATURE',
    );
  }

  const declaredMime = normalizeDeclaredMime(file.mimetype);
  const detected = await fileTypeFromBuffer(buffer);
  const detectedMime =
    detected?.mime ?? (hasPdfMagicHeader(buffer) ? 'application/pdf' : undefined);

  if (!detectedMime || !ALLOWED_DOCUMENT_MIMES.has(detectedMime)) {
    throw ApiError.validation(
      [
        {
          field: 'aadhaarDocument',
          message:
            'Aadhaar document content does not match a supported format (PDF, JPG, PNG, WEBP)',
        },
      ],
      'Invalid Aadhaar document file signature',
      'INVALID_FILE_SIGNATURE',
    );
  }

  if (declaredMime !== detectedMime) {
    throw ApiError.validation(
      [
        {
          field: 'aadhaarDocument',
          message: 'Declared Aadhaar document MIME type does not match actual file content',
        },
      ],
      'Invalid Aadhaar document file signature',
      'INVALID_FILE_SIGNATURE',
    );
  }

  const extension = mapDetectedDocMimeToExtension(detectedMime);
  if (!extension) {
    throw ApiError.validation(
      [{ field: 'aadhaarDocument', message: 'Unsupported Aadhaar document format' }],
      'Unsupported Aadhaar document format',
      'UNSUPPORTED_FILE_FORMAT',
    );
  }

  // Preserve original document readability; do NOT convert PDFs to images.
  // For image Aadhaar documents, verify complete decode to reject corrupt payloads.
  if (detectedMime !== 'application/pdf') {
    const expectedFormat = mapDetectedImageMimeToSharpFormat(detectedMime);
    try {
      const metadata = await sharp(buffer, {
        limitInputPixels: MAX_IMAGE_INPUT_PIXELS,
        failOn: 'error',
      }).metadata();

      if (!metadata.format || metadata.format !== expectedFormat || !metadata.width || !metadata.height) {
        throw new Error('Corrupt document image');
      }

      await sharp(buffer, {
        limitInputPixels: MAX_IMAGE_INPUT_PIXELS,
        failOn: 'error',
      })
        .resize(1, 1)
        .raw()
        .toBuffer();
    } catch {
      throw ApiError.validation(
        [
          {
            field: 'aadhaarDocument',
            message: 'Aadhaar document image is corrupted or exceeds safe decoding limits',
          },
        ],
        'Invalid or corrupted Aadhaar document',
        'CORRUPT_IMAGE',
      );
    }
  } else if (!hasPdfMagicHeader(buffer)) {
    throw ApiError.validation(
      [{ field: 'aadhaarDocument', message: 'Invalid PDF file signature' }],
      'Invalid Aadhaar document file signature',
      'INVALID_FILE_SIGNATURE',
    );
  }

  return {
    buffer,
    mimeType: detectedMime as ProcessedAadhaarDocument['mimeType'],
    extension,
    size: buffer.byteLength,
  };
}
