import type { GalleryMediaType, Prisma } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { ApiError } from '../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../admins/admin.types.js';
import { auditService } from '../audit/audit.service.js';
import { websiteAccessService } from './website-access.service.js';
import { buildPagination, isPrismaUniqueError, slugify, validateSafeExternalUrl } from './website-hub.constants.js';

export class WebsiteGalleryService {
  public async createAlbum(
    auth: AdminAuthorizationContext,
    websiteId: string,
    input: {
      name: string;
      slug?: string;
      description?: string;
      coverImageId?: string;
      coverImageUrl?: string;
      category?: string;
      albumDate?: string;
      displayOrder?: number;
    },
    meta: RequestAuditMeta,
  ) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'WEBSITE_GALLERY_MANAGE', 'GALLERY');
    const slug = slugify(input.slug ?? input.name);
    try {
      const album = await prisma.websiteGalleryAlbum.create({
        data: {
          organizationId: auth.organizationId,
          websiteId,
          name: input.name.trim(),
          slug,
          description: input.description ?? null,
          coverImageId: input.coverImageId ?? null,
          coverImageUrl: validateSafeExternalUrl(input.coverImageUrl),
          category: input.category ?? null,
          albumDate: input.albumDate ? new Date(`${input.albumDate}T00:00:00.000Z`) : null,
          displayOrder: input.displayOrder ?? 0,
          status: 'DRAFT',
          createdBy: auth.userId,
          updatedBy: auth.userId,
        },
      });
      await auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'WEBSITE_GALLERY_ALBUM_MANAGED',
        entityType: 'WebsiteGalleryAlbum',
        entityId: album.id,
        requestId: meta.requestId,
        metadata: { action: 'CREATE', websiteId, slug },
      });
      return album;
    } catch (err) {
      if (isPrismaUniqueError(err)) throw ApiError.conflict('Album slug already exists on this website', 'ALBUM_DUPLICATE');
      throw err;
    }
  }

  public async setAlbumStatus(
    auth: AdminAuthorizationContext,
    websiteId: string,
    albumId: string,
    status: 'DRAFT' | 'PUBLISHED' | 'UNPUBLISHED' | 'ARCHIVED',
    meta: RequestAuditMeta,
  ) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'WEBSITE_GALLERY_MANAGE', 'GALLERY');
    const existing = await prisma.websiteGalleryAlbum.findFirst({ where: { id: albumId, websiteId } });
    if (!existing) throw ApiError.notFound('Gallery album not found', 'ALBUM_NOT_FOUND');
    const updated = await prisma.websiteGalleryAlbum.update({
      where: { id: albumId },
      data: {
        status,
        publishedAt: status === 'PUBLISHED' ? new Date() : existing.publishedAt,
        updatedBy: auth.userId,
        version: { increment: 1 },
      },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'WEBSITE_GALLERY_ALBUM_MANAGED',
      entityType: 'WebsiteGalleryAlbum',
      entityId: albumId,
      requestId: meta.requestId,
      metadata: { action: `STATUS_${status}`, websiteId },
    });
    return updated;
  }

  public async addItems(
    auth: AdminAuthorizationContext,
    websiteId: string,
    albumId: string,
    items: Array<{
      mediaType?: GalleryMediaType;
      mediaAssetId?: string;
      mediaUrl?: string;
      thumbnailUrl?: string;
      title?: string;
      caption?: string;
      altText?: string;
      displayOrder?: number;
    }>,
    meta: RequestAuditMeta,
  ) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'WEBSITE_GALLERY_MANAGE', 'GALLERY');
    const album = await prisma.websiteGalleryAlbum.findFirst({ where: { id: albumId, websiteId } });
    if (!album) throw ApiError.notFound('Gallery album not found', 'ALBUM_NOT_FOUND');

    const created = await prisma.$transaction(async (tx) => {
      const out = [];
      for (let i = 0; i < items.length; i++) {
        const it = items[i]!;
        // Strictly block referencing non-public/clinical media assets in public galleries
        if (it.mediaAssetId) {
          const asset = await tx.websiteMediaAsset.findFirst({
            where: { id: it.mediaAssetId, organizationId: auth.organizationId, isPublic: true, storageClass: 'PUBLIC_WEBSITE_MEDIA' },
          });
          if (!asset) {
            throw ApiError.forbidden(
              'Only public website media assets may be attached to public gallery albums',
              'PRIVATE_MEDIA_FORBIDDEN_IN_GALLERY',
            );
          }
          await tx.websiteMediaAsset.update({
            where: { id: asset.id },
            data: { referenceCount: { increment: 1 } },
          });
        }
        out.push(
          await tx.websiteGalleryItem.create({
            data: {
              organizationId: auth.organizationId,
              websiteId,
              albumId,
              mediaType: it.mediaType ?? 'IMAGE',
              mediaAssetId: it.mediaAssetId ?? null,
              mediaUrl: validateSafeExternalUrl(it.mediaUrl),
              thumbnailUrl: validateSafeExternalUrl(it.thumbnailUrl),
              title: it.title ?? null,
              caption: it.caption ?? null,
              altText: it.altText ?? null,
              displayOrder: it.displayOrder ?? i,
              status: 'ACTIVE',
              uploadedBy: auth.userId,
            },
          }),
        );
      }
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'WEBSITE_GALLERY_MEDIA_MANAGED',
          entityType: 'WebsiteGalleryAlbum',
          entityId: albumId,
          requestId: meta.requestId,
          metadata: { action: 'ADD_ITEMS', count: out.length },
        },
        tx,
      );
      return out;
    });
    return { added: created.length, items: created };
  }

  public async reorderItems(
    auth: AdminAuthorizationContext,
    websiteId: string,
    albumId: string,
    orderedIds: string[],
  ) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'WEBSITE_GALLERY_MANAGE', 'GALLERY');
    await prisma.$transaction(
      orderedIds.map((id, idx) =>
        prisma.websiteGalleryItem.updateMany({
          where: { id, albumId, websiteId },
          data: { displayOrder: idx },
        }),
      ),
    );
    return { reordered: orderedIds.length };
  }

  public async listAdminAlbums(auth: AdminAuthorizationContext, websiteId: string) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'WEBSITE_HUB_READ', 'GALLERY');
    return prisma.websiteGalleryAlbum.findMany({
      where: { organizationId: auth.organizationId, websiteId },
      orderBy: [{ displayOrder: 'asc' }, { createdAt: 'desc' }],
      include: { _count: { select: { items: true } } },
    });
  }

  public async listPublicGallery(websiteId: string, query: { page?: number; limit?: number; category?: string }) {
    const pg = buildPagination(query.page, query.limit);
    const where: Prisma.WebsiteGalleryAlbumWhereInput = {
      websiteId,
      status: 'PUBLISHED',
      ...(query.category ? { category: query.category } : {}),
    };
    const [total, items] = await Promise.all([
      prisma.websiteGalleryAlbum.count({ where }),
      prisma.websiteGalleryAlbum.findMany({
        where,
        skip: pg.skip,
        take: pg.take,
        orderBy: [{ displayOrder: 'asc' }, { publishedAt: 'desc' }],
        select: {
          id: true,
          name: true,
          slug: true,
          description: true,
          coverImageUrl: true,
          category: true,
          albumDate: true,
          _count: { select: { items: { where: { status: 'ACTIVE' } } } },
        },
      }),
    ]);
    return { total, page: pg.page, limit: pg.limit, items };
  }

  public async getPublicAlbumBySlug(websiteId: string, slug: string) {
    const album = await prisma.websiteGalleryAlbum.findFirst({
      where: { websiteId, slug, status: 'PUBLISHED' },
      include: {
        items: {
          where: { status: 'ACTIVE' },
          orderBy: { displayOrder: 'asc' },
          select: { id: true, mediaType: true, mediaUrl: true, thumbnailUrl: true, title: true, caption: true, altText: true, displayOrder: true },
        },
      },
    });
    if (!album) throw ApiError.notFound('Published gallery album not found', 'ALBUM_NOT_FOUND');
    return album;
  }
}

export const websiteGalleryService = new WebsiteGalleryService();
