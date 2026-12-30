import crypto from 'node:crypto';
import path from 'node:path';
import type { MediaStorageClass } from '@prisma/client';
import { fileTypeFromBuffer } from 'file-type';
import sharp from 'sharp';
import { prisma } from '../../config/database.js';
import { env } from '../../config/env.js';
import { storageService } from '../../services/storage/storage.service.js';
import { ApiError } from '../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../admins/admin.types.js';
import { auditService } from '../audit/audit.service.js';
import { websiteAccessService } from './website-access.service.js';

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_DOC_MIMES = new Set(['application/pdf']);
const ALLOWED_VIDEO_MIMES = new Set(['video/mp4', 'video/webm', 'video/quicktime']);

const BLOCKED_EXTENSIONS = new Set([
  '.exe', '.sh', '.bat', '.cmd', '.ps1', '.php', '.js', '.mjs', '.cjs', '.ts', '.jsp', '.py', '.rb', '.dll', '.so', '.html', '.svg',
]);

function normalizeFileName(raw: string): string {
  const base = path.basename(raw).toLowerCase();
  return base.replace(/[^a-z0-9._-]/g, '-').replace(/-+/g, '-').slice(0, 120) || 'file';
}

export class WebsiteMediaService {
  public async uploadMedia(params: {
    auth: AdminAuthorizationContext | null;
    organizationId: string;
    websiteId?: string | null;
    storageClass: MediaStorageClass;
    originalFileName: string;
    buffer: Buffer;
    declaredMimeType?: string;
    altText?: string;
    generateThumbnail?: boolean;
    meta: RequestAuditMeta;
  }) {
    if (params.auth && params.websiteId) {
      await websiteAccessService.assertWebsiteCapability(params.auth, params.websiteId, 'WEBSITE_MEDIA_MANAGE');
    }

    const ext = path.extname(params.originalFileName).toLowerCase();
    if (BLOCKED_EXTENSIONS.has(ext)) {
      throw ApiError.validation([{ field: 'file', message: `Executable or unsafe file type "${ext}" is blocked` }]);
    }

    // Size limits by storage class
    const maxBytes =
      params.storageClass === 'PRIVATE_COURSE_VIDEO'
        ? env.COURSE_VIDEO_MAX_SIZE_MB * 1024 * 1024
        : params.storageClass === 'PRIVATE_COURSE_PDF'
          ? env.COURSE_PDF_MAX_SIZE_MB * 1024 * 1024
          : env.WEBSITE_MEDIA_MAX_SIZE_MB * 1024 * 1024;

    if (params.buffer.byteLength === 0 || params.buffer.byteLength > maxBytes) {
      throw ApiError.validation([
        { field: 'file', message: `File size must be between 1 byte and ${Math.round(maxBytes / (1024 * 1024))} MB` },
      ]);
    }

    // Actual magic-byte signature validation
    const detected = await fileTypeFromBuffer(params.buffer);
    const actualMime = detected?.mime ?? '';
    if (!actualMime) {
      throw ApiError.validation([{ field: 'file', message: 'Unable to verify file signature; upload rejected' }]);
    }

    if (params.storageClass === 'PRIVATE_COURSE_VIDEO') {
      if (!ALLOWED_VIDEO_MIMES.has(actualMime)) {
        throw ApiError.validation([{ field: 'file', message: `Unsupported video signature: ${actualMime}` }]);
      }
    } else if (params.storageClass === 'PRIVATE_COURSE_PDF') {
      if (!ALLOWED_DOC_MIMES.has(actualMime)) {
        throw ApiError.validation([{ field: 'file', message: 'Course PDF must have a valid PDF signature' }]);
      }
    } else if (params.storageClass === 'PUBLIC_WEBSITE_MEDIA') {
      if (!ALLOWED_IMAGE_MIMES.has(actualMime)) {
        throw ApiError.validation([{ field: 'file', message: `Public website media must be JPEG, PNG, or WebP (got ${actualMime})` }]);
      }
    } else {
      if (!ALLOWED_IMAGE_MIMES.has(actualMime) && !ALLOWED_DOC_MIMES.has(actualMime)) {
        throw ApiError.validation([{ field: 'file', message: `Unsupported document signature: ${actualMime}` }]);
      }
    }

    const isPublic = params.storageClass === 'PUBLIC_WEBSITE_MEDIA';
    const checksum = crypto.createHash('sha256').update(params.buffer).digest('hex');
    const normalizedName = normalizeFileName(params.originalFileName);
    const assetId = crypto.randomUUID();

    let finalBuffer = params.buffer;
    let finalMime = actualMime;
    let width: number | null = null;
    let height: number | null = null;
    let thumbnailKey: string | null = null;

    const folder = `${params.storageClass.toLowerCase()}/${params.organizationId}/${params.websiteId ?? 'global'}`;
    let fileExt = detected?.ext ?? 'bin';

    // Image optimization + WebP conversion + thumbnail generation
    if (ALLOWED_IMAGE_MIMES.has(actualMime)) {
      const processed = await sharp(params.buffer)
        .rotate()
        .resize({ width: 1920, height: 1920, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 84 })
        .toBuffer({ resolveWithObject: true });

      finalBuffer = processed.data;
      finalMime = 'image/webp';
      width = processed.info.width;
      height = processed.info.height;
      fileExt = 'webp';

      if (params.generateThumbnail !== false) {
        const thumb = await sharp(params.buffer)
          .rotate()
          .resize({ width: 480, height: 480, fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 78 })
          .toBuffer();
        thumbnailKey = `${folder}/${assetId}-thumb.webp`;
        await storageService.putObject({
          key: thumbnailKey,
          body: thumb,
          contentType: 'image/webp',
          cacheControl: isPublic ? 'public, max-age=31536000, immutable' : 'private, no-store',
        });
      }
    }

    const storageKey = `${folder}/${assetId}.${fileExt}`;
    await storageService.putObject({
      key: storageKey,
      body: finalBuffer,
      contentType: finalMime,
      cacheControl: isPublic ? 'public, max-age=31536000, immutable' : 'private, no-store',
    });

    const asset = await prisma.websiteMediaAsset.create({
      data: {
        id: assetId,
        organizationId: params.organizationId,
        websiteId: params.websiteId ?? null,
        storageClass: params.storageClass,
        storageProvider: storageService.getProviderType(),
        storageKey,
        thumbnailKey,
        originalFileName: params.originalFileName.slice(0, 200),
        normalizedName,
        mimeType: finalMime,
        fileSize: finalBuffer.byteLength,
        checksumSha256: checksum,
        width,
        height,
        altText: params.altText ?? null,
        isPublic,
        status: 'ACTIVE',
        uploadedBy: params.auth?.userId ?? null,
      },
    });

    if (params.auth) {
      await auditService.record({
        organizationId: params.organizationId,
        actorId: params.auth.userId,
        action: 'WEBSITE_MEDIA_UPLOADED',
        entityType: 'WebsiteMediaAsset',
        entityId: asset.id,
        requestId: params.meta.requestId,
        metadata: { storageClass: asset.storageClass, mimeType: asset.mimeType, fileSize: asset.fileSize, isPublic },
      });
    }

    return {
      ...asset,
      publicUrl: isPublic ? this.buildPublicUrl(asset.id, asset.storageKey) : null,
      thumbnailUrl: isPublic && asset.thumbnailKey ? this.buildPublicUrl(asset.id, asset.thumbnailKey, true) : null,
    };
  }

  public buildPublicUrl(assetId: string, storageKey: string, isThumb = false): string {
    if (env.CLOUDFRONT_PUBLIC_MEDIA_DOMAIN) {
      const domain = env.CLOUDFRONT_PUBLIC_MEDIA_DOMAIN.replace(/\/+$/, '');
      return `${domain}/${storageKey}`;
    }
    return `${env.API_PREFIX}/public/media/${assetId}${isThumb ? '?variant=thumb' : ''}`;
  }

  public async streamPublicMedia(assetId: string, variant?: string) {
    const asset = await prisma.websiteMediaAsset.findUnique({ where: { id: assetId } });
    // STRICT SECURITY: NEVER serve non-public assets through public media endpoint!
    if (!asset || asset.status !== 'ACTIVE' || !asset.isPublic || asset.storageClass !== 'PUBLIC_WEBSITE_MEDIA') {
      throw ApiError.notFound('Public media asset not found', 'PUBLIC_MEDIA_NOT_FOUND');
    }
    const key = variant === 'thumb' && asset.thumbnailKey ? asset.thumbnailKey : asset.storageKey;
    const obj = await storageService.getObjectStream(key);
    return {
      stream: obj.stream,
      mimeType: obj.contentType ?? asset.mimeType,
      contentLength: obj.contentLength ?? asset.fileSize,
    };
  }

  public async deleteMedia(auth: AdminAuthorizationContext, assetId: string, meta: RequestAuditMeta) {
    const asset = await prisma.websiteMediaAsset.findFirst({
      where: { id: assetId, organizationId: auth.organizationId },
    });
    if (!asset) throw ApiError.notFound('Media asset not found', 'MEDIA_NOT_FOUND');
    if (asset.websiteId) {
      await websiteAccessService.assertWebsiteCapability(auth, asset.websiteId, 'WEBSITE_MEDIA_MANAGE');
    } else if (!auth.isSuperAdmin) {
      throw ApiError.forbidden('Only Super Admin can delete organization-global media', 'FORBIDDEN');
    }
    if (asset.referenceCount > 0) {
      throw ApiError.conflict(
        `Media asset is currently referenced by ${asset.referenceCount} record(s) and cannot be deleted`,
        'MEDIA_IN_USE',
      );
    }

    await prisma.websiteMediaAsset.update({
      where: { id: asset.id },
      data: { status: 'DELETED', version: { increment: 1 } },
    });

    await storageService.deleteManyBestEffort(
      [asset.storageKey, ...(asset.thumbnailKey ? [asset.thumbnailKey] : [])],
      'website-media-delete',
    );

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'WEBSITE_MEDIA_DELETED',
      entityType: 'WebsiteMediaAsset',
      entityId: asset.id,
      requestId: meta.requestId,
      metadata: { storageClass: asset.storageClass },
    });

    return { deleted: true, id: asset.id };
  }

  public async cleanupAbandonedUploads(organizationId: string, maxAgeHours = 24) {
    const cutoff = new Date(Date.now() - maxAgeHours * 3600_000);
    const abandoned = await prisma.websiteMediaAsset.findMany({
      where: {
        organizationId,
        status: 'UPLOADING',
        createdAt: { lt: cutoff },
      },
      take: 100,
    });
    for (const a of abandoned) {
      await storageService.deleteManyBestEffort([a.storageKey, ...(a.thumbnailKey ? [a.thumbnailKey] : [])], 'abandoned-upload');
      await prisma.websiteMediaAsset.update({
        where: { id: a.id },
        data: { status: 'DELETED' },
      });
    }
    return { cleaned: abandoned.length };
  }

  public async listMedia(
    auth: AdminAuthorizationContext,
    query: { websiteId?: string; storageClass?: MediaStorageClass; limit?: number },
  ) {
    if (query.websiteId) {
      await websiteAccessService.assertWebsiteCapability(auth, query.websiteId, 'WEBSITE_HUB_READ');
    }
    const allowedIds = await websiteAccessService.resolveAccessibleWebsiteIds(auth);
    const assets = await prisma.websiteMediaAsset.findMany({
      where: {
        organizationId: auth.organizationId,
        status: 'ACTIVE',
        ...(query.websiteId
          ? { websiteId: query.websiteId }
          : allowedIds !== null
            ? { websiteId: { in: allowedIds } }
            : {}),
        ...(query.storageClass ? { storageClass: query.storageClass } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: Math.min(100, query.limit ?? 50),
    });
    return assets.map((a) => ({
      ...a,
      publicUrl: a.isPublic ? this.buildPublicUrl(a.id, a.storageKey) : null,
      thumbnailUrl: a.isPublic && a.thumbnailKey ? this.buildPublicUrl(a.id, a.thumbnailKey, true) : null,
    }));
  }
}

export const websiteMediaService = new WebsiteMediaService();
