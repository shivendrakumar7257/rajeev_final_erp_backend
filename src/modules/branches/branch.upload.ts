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
import type { ProcessedBranchImage, ProcessedCertification } from './branch.types.js';

const TEMP_UPLOAD_DIR = path.join(os.tmpdir(), 'rajeev-erp-branch-uploads');
const MAX_IMAGE_WIDTH = 1920;
const MAX_IMAGE_INPUT_PIXELS = 40_000_000; // ~40 MP guard against decompression bombs
const WEBP_QUALITY = 82;

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

const ALLOWED_CERT_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
]);
const ALLOWED_CERT_EXTENSIONS = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.webp']);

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

export function sanitizeOriginalFileName(rawName: string): string {
  const base = path.basename(rawName.replace(/\\/g, '/'));
  // Remove control characters, quotes, and path-unsafe separators
  const cleaned = Array.from(base)
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 32 && code !== 127;
    })
    .join('')
    .replace(/["<>:|?*]/g, '_')
    .trim();

  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return 'document';
  }

  if (cleaned.length <= 255) {
    return cleaned;
  }

  const ext = path.extname(cleaned);
  const stem = cleaned.slice(0, Math.max(1, 255 - ext.length));
  return `${stem}${ext}`;
}

export function formatContentDisposition(filename: string): string {
  const safe = sanitizeOriginalFileName(filename);
  const asciiFallback = safe.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_') || 'document';
  const encoded = encodeURIComponent(safe);
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

export function buildBranchImageKey(branchId: string): string {
  return `branches/${branchId}/images/${crypto.randomUUID()}.webp`;
}

export function buildCertificationKey(
  branchId: string,
  extension: ProcessedCertification['extension'],
): string {
  return `branches/${branchId}/certifications/${crypto.randomUUID()}.${extension}`;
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
  // Mach-O executables (32/64-bit, BE/LE, fat)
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
  const head = buffer.subarray(0, Math.min(256, buffer.length)).toString('utf8').trimStart().toLowerCase();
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

export interface UploadedBranchFiles {
  branchImage?: Express.Multer.File;
  certifications: Express.Multer.File[];
}

export function extractUploadedBranchFiles(req: Request): UploadedBranchFiles {
  const filesMap = req.files as Record<string, Express.Multer.File[]> | undefined;
  return {
    branchImage: filesMap?.branchImage?.[0],
    certifications: filesMap?.certifications ?? [],
  };
}

export async function cleanupTempFiles(files: Express.Multer.File[]): Promise<void> {
  await Promise.all(
    files.map(async (file) => {
      if (!file.path) return;
      await fsp.rm(file.path, { force: true }).catch(() => undefined);
    }),
  );
}

export function createBranchUploadMiddleware() {
  const maxFileSize = Math.max(
    env.BRANCH_IMAGE_MAX_SIZE_BYTES,
    env.BRANCH_CERTIFICATION_MAX_SIZE_BYTES,
  );

  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => {
      try {
        cb(null, ensureTempDir());
      } catch (err) {
        cb(err as Error, TEMP_UPLOAD_DIR);
      }
    },
    filename: (_req, _file, cb) => {
      // Never use client-provided filenames on disk
      cb(null, `upload-${crypto.randomUUID()}`);
    },
  });

  const fileFilter: multer.Options['fileFilter'] = (_req, file, cb) => {
    const mime = normalizeDeclaredMime(file.mimetype);
    const ext = getLowerExtension(file.originalname);

    if (file.fieldname === 'branchImage') {
      if (!ALLOWED_IMAGE_MIMES.has(mime) || !ALLOWED_IMAGE_EXTENSIONS.has(ext)) {
        cb(
          ApiError.validation(
            [
              {
                field: 'branchImage',
                message: 'Branch image must be a JPG, JPEG, PNG, or WEBP file',
              },
            ],
            'Unsupported branch image format',
            'UNSUPPORTED_FILE_FORMAT',
          ),
        );
        return;
      }
      cb(null, true);
      return;
    }

    if (file.fieldname === 'certifications') {
      if (!ALLOWED_CERT_MIMES.has(mime) || !ALLOWED_CERT_EXTENSIONS.has(ext)) {
        cb(
          ApiError.validation(
            [
              {
                field: 'certifications',
                message: 'Certifications must be PDF, JPG, JPEG, PNG, or WEBP files',
              },
            ],
            'Unsupported certification file format',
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
      files: 1 + env.BRANCH_CERTIFICATION_MAX_COUNT,
      fields: 20,
      fieldSize: 10 * 1024,
    },
  }).fields([
    { name: 'branchImage', maxCount: 1 },
    { name: 'certifications', maxCount: env.BRANCH_CERTIFICATION_MAX_COUNT },
  ]);

  return (req: Request, res: Response, next: NextFunction): void => {
    uploader(req, res, (err: unknown) => {
      if (!err) {
        next();
        return;
      }

      // Clean up any temp files already written before Multer aborted
      const partial = extractUploadedBranchFiles(req);
      const partialList = [
        ...(partial.branchImage ? [partial.branchImage] : []),
        ...partial.certifications,
      ];
      void cleanupTempFiles(partialList);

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
              message: `Uploaded file exceeds the maximum allowed size limit`,
            }),
          );
          return;
        }
        if (err.code === 'LIMIT_UNEXPECTED_FILE') {
          const field = err.field ?? 'files';
          const message =
            field === 'certifications'
              ? `Maximum ${env.BRANCH_CERTIFICATION_MAX_COUNT} certifications are allowed per branch`
              : field === 'branchImage'
                ? 'Only one branch image may be uploaded'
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
                  message: `Maximum ${env.BRANCH_CERTIFICATION_MAX_COUNT} certifications and 1 branch image are allowed`,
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

export const branchUploadMiddleware = createBranchUploadMiddleware();

function mapDetectedImageMimeToSharpFormat(
  mime: string,
): 'jpeg' | 'png' | 'webp' | null {
  if (mime === 'image/jpeg') return 'jpeg';
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  return null;
}

function mapDetectedCertMimeToExtension(
  mime: string,
): ProcessedCertification['extension'] | null {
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

export async function processBranchImageFile(
  file: Express.Multer.File,
): Promise<ProcessedBranchImage> {
  if (file.size === 0) {
    throw ApiError.validation([
      { field: 'branchImage', message: 'Branch image file cannot be empty' },
    ]);
  }
  if (file.size > env.BRANCH_IMAGE_MAX_SIZE_BYTES) {
    throw new ApiError({
      statusCode: 413,
      code: 'FILE_TOO_LARGE',
      message: `Branch image exceeds the maximum allowed size of ${env.BRANCH_IMAGE_MAX_SIZE_MB} MB`,
    });
  }

  const buffer = await fsp.readFile(file.path);

  if (isExecutableOrActiveContent(buffer)) {
    throw ApiError.validation(
      [{ field: 'branchImage', message: 'Executable or active content files are not allowed' }],
      'Invalid branch image file',
      'INVALID_FILE_SIGNATURE',
    );
  }

  const detected = await fileTypeFromBuffer(buffer);
  const declaredMime = normalizeDeclaredMime(file.mimetype);

  if (!detected || !ALLOWED_IMAGE_MIMES.has(detected.mime)) {
    throw ApiError.validation(
      [
        {
          field: 'branchImage',
          message: 'Branch image content does not match a supported image format (JPG, PNG, WEBP)',
        },
      ],
      'Invalid branch image file signature',
      'INVALID_FILE_SIGNATURE',
    );
  }

  if (declaredMime !== detected.mime) {
    throw ApiError.validation(
      [
        {
          field: 'branchImage',
          message: 'Declared image MIME type does not match actual file content',
        },
      ],
      'Invalid branch image file signature',
      'INVALID_FILE_SIGNATURE',
    );
  }

  const expectedSharpFormat = mapDetectedImageMimeToSharpFormat(detected.mime);
  if (!expectedSharpFormat) {
    throw ApiError.validation(
      [{ field: 'branchImage', message: 'Unsupported branch image format' }],
      'Unsupported branch image format',
      'UNSUPPORTED_FILE_FORMAT',
    );
  }

  try {
    // Decode with strict pixel limit and error handling to reject corrupt files / image bombs.
    // Metadata is stripped by default (we do not call .withMetadata()).
    const image = sharp(buffer, {
      limitInputPixels: MAX_IMAGE_INPUT_PIXELS,
      failOn: 'error',
    });

    const metadata = await image.metadata();
    if (!metadata.format || metadata.format !== expectedSharpFormat) {
      throw new Error('Image container format mismatch');
    }
    if (!metadata.width || !metadata.height) {
      throw new Error('Image dimensions missing');
    }

    const webpBuffer = await sharp(buffer, {
      limitInputPixels: MAX_IMAGE_INPUT_PIXELS,
      failOn: 'error',
    })
      .rotate()
      .resize({
        width: MAX_IMAGE_WIDTH,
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
          field: 'branchImage',
          message: 'Branch image is corrupted or exceeds safe image decoding limits',
        },
      ],
      'Invalid or corrupted branch image',
      'CORRUPT_IMAGE',
    );
  }
}

export async function processCertificationFile(
  file: Express.Multer.File,
): Promise<ProcessedCertification> {
  if (file.size === 0) {
    throw ApiError.validation([
      { field: 'certifications', message: 'Certification file cannot be empty' },
    ]);
  }
  if (file.size > env.BRANCH_CERTIFICATION_MAX_SIZE_BYTES) {
    throw new ApiError({
      statusCode: 413,
      code: 'FILE_TOO_LARGE',
      message: `Certification file exceeds the maximum allowed size of ${env.BRANCH_CERTIFICATION_MAX_SIZE_MB} MB`,
    });
  }

  const buffer = await fsp.readFile(file.path);

  if (isExecutableOrActiveContent(buffer)) {
    throw ApiError.validation(
      [
        {
          field: 'certifications',
          message: 'Executable or active content files are not allowed',
        },
      ],
      'Invalid certification file',
      'INVALID_FILE_SIGNATURE',
    );
  }

  const declaredMime = normalizeDeclaredMime(file.mimetype);
  const detected = await fileTypeFromBuffer(buffer);
  const detectedMime =
    detected?.mime ?? (hasPdfMagicHeader(buffer) ? 'application/pdf' : undefined);

  if (!detectedMime || !ALLOWED_CERT_MIMES.has(detectedMime)) {
    throw ApiError.validation(
      [
        {
          field: 'certifications',
          message:
            'Certification file content does not match a supported format (PDF, JPG, PNG, WEBP)',
        },
      ],
      'Invalid certification file signature',
      'INVALID_FILE_SIGNATURE',
    );
  }

  if (declaredMime !== detectedMime) {
    throw ApiError.validation(
      [
        {
          field: 'certifications',
          message: 'Declared certification MIME type does not match actual file content',
        },
      ],
      'Invalid certification file signature',
      'INVALID_FILE_SIGNATURE',
    );
  }

  const extension = mapDetectedCertMimeToExtension(detectedMime);
  if (!extension) {
    throw ApiError.validation(
      [{ field: 'certifications', message: 'Unsupported certification file format' }],
      'Unsupported certification file format',
      'UNSUPPORTED_FILE_FORMAT',
    );
  }

  // If certification is an image, verify it decodes cleanly within pixel limits
  // while preserving original document bytes and format.
  if (detectedMime !== 'application/pdf') {
    const expectedFormat = mapDetectedImageMimeToSharpFormat(detectedMime);
    try {
      const metadata = await sharp(buffer, {
        limitInputPixels: MAX_IMAGE_INPUT_PIXELS,
        failOn: 'error',
      }).metadata();
      if (!metadata.format || metadata.format !== expectedFormat || !metadata.width || !metadata.height) {
        throw new Error('Corrupt certification image');
      }
      // Force full decode verification to catch truncated image payloads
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
            field: 'certifications',
            message: 'Certification image is corrupted or exceeds safe image decoding limits',
          },
        ],
        'Invalid or corrupted certification image',
        'CORRUPT_IMAGE',
      );
    }
  } else if (!hasPdfMagicHeader(buffer)) {
    throw ApiError.validation(
      [{ field: 'certifications', message: 'Invalid PDF file signature' }],
      'Invalid certification file signature',
      'INVALID_FILE_SIGNATURE',
    );
  }

  return {
    originalFileName: sanitizeOriginalFileName(file.originalname),
    buffer,
    mimeType: detectedMime as ProcessedCertification['mimeType'],
    extension,
    size: buffer.byteLength,
  };
}
