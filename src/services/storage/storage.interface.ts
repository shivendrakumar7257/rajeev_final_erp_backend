import type { Readable } from 'node:stream';

export type StorageProviderType = 'local' | 's3';

export interface PutObjectInput {
  key: string;
  body: Buffer;
  contentType: string;
  contentDisposition?: string;
  cacheControl?: string;
}

export interface StoredObject {
  key: string;
  size: number;
  contentType: string;
}

export interface GetObjectStreamResult {
  stream: Readable;
  contentType?: string;
  contentLength?: number;
}

export interface SignedUrlOptions {
  expiresInSeconds?: number;
  responseContentDisposition?: string;
  responseContentType?: string;
}

export interface StorageProvider {
  readonly type: StorageProviderType;
  putObject(input: PutObjectInput): Promise<StoredObject>;
  deleteObject(key: string): Promise<void>;
  getObjectStream(key: string): Promise<GetObjectStreamResult>;
  exists(key: string): Promise<boolean>;
  getSignedDownloadUrl(key: string, options?: SignedUrlOptions): Promise<string | null>;
}

const SAFE_KEY_SEGMENT_REGEX = /^[a-zA-Z0-9._-]+$/;

/**
 * Validates and normalizes an object storage key to prevent path traversal,
 * null-byte injection, and absolute path escapes across both local and S3 providers.
 */
export function assertSafeStorageKey(rawKey: string): string {
  if (!rawKey || typeof rawKey !== 'string') {
    throw new Error('Storage key must be a non-empty string');
  }
  if (rawKey.includes('\0') || rawKey.includes('\\')) {
    throw new Error('Storage key contains forbidden characters');
  }
  if (rawKey.startsWith('/') || rawKey.endsWith('/')) {
    throw new Error('Storage key must not start or end with "/"');
  }

  const segments = rawKey.split('/');
  if (segments.length === 0) {
    throw new Error('Storage key is invalid');
  }

  for (const segment of segments) {
    if (!segment || segment === '.' || segment === '..') {
      throw new Error('Storage key contains unsafe path traversal segment');
    }
    if (!SAFE_KEY_SEGMENT_REGEX.test(segment)) {
      throw new Error(`Storage key contains disallowed segment characters: "${segment}"`);
    }
  }

  return segments.join('/');
}
