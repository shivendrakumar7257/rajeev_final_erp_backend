import multer from 'multer';
import { fileTypeFromBuffer } from 'file-type';
import { ApiError } from '../../../utils/apiError.js';

const ALLOWED_REPORT_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export const labReportUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 20 * 1024 * 1024, // 20 MB hard cap; further gated by org maxReportSizeMb
    files: 1,
  },
});

export async function validateLabReportBuffer(
  buffer: Buffer,
  maxBytes: number,
): Promise<{ mimeType: string; extension: string }> {
  if (!buffer || buffer.length === 0) {
    throw ApiError.badRequest('Uploaded report file is empty', 'EMPTY_FILE');
  }
  if (buffer.length > maxBytes) {
    throw ApiError.badRequest(
      `Report file exceeds maximum allowed size of ${Math.round(maxBytes / (1024 * 1024))} MB`,
      'FILE_TOO_LARGE',
    );
  }

  const detected = await fileTypeFromBuffer(buffer);
  const mimeType = detected?.mime ?? '';
  if (!ALLOWED_REPORT_MIME_TYPES.has(mimeType)) {
    // Allow minimal PDF header fallback for valid PDF buffers
    if (buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
      return { mimeType: 'application/pdf', extension: 'pdf' };
    }
    throw ApiError.badRequest(
      'Unsupported report file type. Allowed formats: PDF, JPEG, PNG, WEBP.',
      'INVALID_FILE_TYPE',
    );
  }

  return { mimeType, extension: detected?.ext ?? 'pdf' };
}
