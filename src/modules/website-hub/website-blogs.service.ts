import type { BlogStatus, ContentRecordStatus, Prisma } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { ApiError } from '../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../admins/admin.types.js';
import { auditService } from '../audit/audit.service.js';
import { websiteAccessService } from './website-access.service.js';
import {
  buildPagination,
  isPrismaUniqueError,
  nextCommerceNumber,
  sanitizeRichTextHtml,
  slugify,
  validateSafeExternalUrl,
} from './website-hub.constants.js';

export class WebsiteBlogsService {
  // ---------- Blog Categories ----------
  public async createCategory(
    auth: AdminAuthorizationContext,
    websiteId: string,
    input: { name: string; slug?: string; description?: string; imageAssetId?: string; displayOrder?: number },
    meta: RequestAuditMeta,
  ) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'WEBSITE_BLOG_CREATE', 'BLOG');
    const slug = slugify(input.slug ?? input.name);
    try {
      const cat = await prisma.websiteBlogCategory.create({
        data: {
          organizationId: auth.organizationId,
          websiteId,
          name: input.name.trim(),
          slug,
          description: input.description ?? null,
          imageAssetId: input.imageAssetId ?? null,
          displayOrder: input.displayOrder ?? 0,
          status: 'ACTIVE',
          createdBy: auth.userId,
          updatedBy: auth.userId,
        },
      });
      await auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'WEBSITE_BLOG_CATEGORY_MANAGED',
        entityType: 'WebsiteBlogCategory',
        entityId: cat.id,
        requestId: meta.requestId,
        metadata: { action: 'CREATE', websiteId, slug },
      });
      return cat;
    } catch (err) {
      if (isPrismaUniqueError(err)) throw ApiError.conflict('Blog category slug already exists on this website', 'CATEGORY_DUPLICATE');
      throw err;
    }
  }

  public async listCategories(auth: AdminAuthorizationContext, websiteId: string, status?: ContentRecordStatus) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'WEBSITE_HUB_READ', 'BLOG');
    const categories = await prisma.websiteBlogCategory.findMany({
      where: { organizationId: auth.organizationId, websiteId, ...(status ? { status } : {}) },
      orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
      include: { _count: { select: { blogs: true } } },
    });
    return categories.map((c) => ({ ...c, blogCount: c._count.blogs }));
  }

  public async archiveCategory(
    auth: AdminAuthorizationContext,
    websiteId: string,
    categoryId: string,
    reassignToCategoryId: string | undefined,
    meta: RequestAuditMeta,
  ) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'WEBSITE_BLOG_ARCHIVE', 'BLOG');
    const cat = await prisma.websiteBlogCategory.findFirst({ where: { id: categoryId, websiteId } });
    if (!cat) throw ApiError.notFound('Blog category not found', 'CATEGORY_NOT_FOUND');

    const activeCount = await prisma.websiteBlog.count({
      where: { websiteId, categoryId, status: { not: 'ARCHIVED' } },
    });
    if (activeCount > 0 && !reassignToCategoryId) {
      throw ApiError.conflict(
        `Category has ${activeCount} active blog(s). Provide reassignToCategoryId before archiving.`,
        'CATEGORY_HAS_ACTIVE_BLOGS',
      );
    }

    return prisma.$transaction(async (tx) => {
      if (activeCount > 0 && reassignToCategoryId) {
        const target = await tx.websiteBlogCategory.findFirst({
          where: { id: reassignToCategoryId, websiteId, status: 'ACTIVE' },
        });
        if (!target) throw ApiError.notFound('Reassignment target category not found', 'TARGET_CATEGORY_NOT_FOUND');
        await tx.websiteBlog.updateMany({ where: { websiteId, categoryId }, data: { categoryId: target.id } });
      }
      const updated = await tx.websiteBlogCategory.update({
        where: { id: categoryId },
        data: { status: 'ARCHIVED', updatedBy: auth.userId, version: { increment: 1 } },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'WEBSITE_BLOG_CATEGORY_MANAGED',
          entityType: 'WebsiteBlogCategory',
          entityId: categoryId,
          requestId: meta.requestId,
          metadata: { action: 'ARCHIVE', reassignToCategoryId: reassignToCategoryId ?? null },
        },
        tx,
      );
      return updated;
    });
  }

  // ---------- Blogs ----------
  public async createBlog(
    auth: AdminAuthorizationContext,
    websiteId: string,
    input: {
      title: string;
      slug?: string;
      shortDescription?: string;
      detailedContent: string;
      featuredImageId?: string;
      featuredImageUrl?: string;
      additionalImages?: unknown[];
      categoryId?: string;
      tags?: string[];
      authorName: string;
      authorReference?: string;
      reviewerName?: string;
      reviewerDesignation?: string;
      references?: string;
      contentDisclaimer?: string;
      seoTitle?: string;
      metaDescription?: string;
      metaKeywords?: string[];
      canonicalUrl?: string;
      ogTitle?: string;
      ogDescription?: string;
      ogImage?: string;
      imageAltText?: string;
      isFeatured?: boolean;
      displayOrder?: number;
    },
    meta: RequestAuditMeta,
  ) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'WEBSITE_BLOG_CREATE', 'BLOG');
    const slug = slugify(input.slug ?? input.title);
    const sanitizedContent = sanitizeRichTextHtml(input.detailedContent);

    if (input.categoryId) {
      const cat = await prisma.websiteBlogCategory.findFirst({ where: { id: input.categoryId, websiteId } });
      if (!cat) throw ApiError.notFound('Blog category not found on this website', 'CATEGORY_NOT_FOUND');
    }

    try {
      return await prisma.$transaction(async (tx) => {
        const blogCode = await nextCommerceNumber(tx, auth.organizationId, websiteId, 'BLOG', 'BLG');
        const blog = await tx.websiteBlog.create({
          data: {
            organizationId: auth.organizationId,
            websiteId,
            blogCode,
            title: input.title.trim(),
            slug,
            shortDescription: input.shortDescription ?? null,
            detailedContent: sanitizedContent,
            featuredImageId: input.featuredImageId ?? null,
            featuredImageUrl: validateSafeExternalUrl(input.featuredImageUrl) ?? null,
            additionalImages: (input.additionalImages ?? []) as Prisma.InputJsonValue,
            categoryId: input.categoryId ?? null,
            tags: input.tags ?? [],
            authorName: input.authorName.trim(),
            authorReference: input.authorReference ?? null,
            reviewerName: input.reviewerName ?? null,
            reviewerDesignation: input.reviewerDesignation ?? null,
            references: input.references ?? null,
            contentDisclaimer: input.contentDisclaimer ?? null,
            seoTitle: input.seoTitle ?? input.title.trim(),
            metaDescription: input.metaDescription ?? input.shortDescription ?? null,
            metaKeywords: input.metaKeywords ?? [],
            canonicalUrl: validateSafeExternalUrl(input.canonicalUrl),
            ogTitle: input.ogTitle ?? input.seoTitle ?? input.title.trim(),
            ogDescription: input.ogDescription ?? input.metaDescription ?? null,
            ogImage: validateSafeExternalUrl(input.ogImage),
            imageAltText: input.imageAltText ?? null,
            isFeatured: input.isFeatured ?? false,
            displayOrder: input.displayOrder ?? 0,
            status: 'DRAFT', // Always starts as DRAFT — never auto-publish unreviewed content!
            createdBy: auth.userId,
            updatedBy: auth.userId,
          },
        });

        await tx.websiteBlogRevision.create({
          data: {
            blogId: blog.id,
            version: blog.version,
            action: 'CREATED_DRAFT',
            status: 'DRAFT',
            snapshot: { title: blog.title, slug: blog.slug, authorName: blog.authorName },
            actorId: auth.userId,
          },
        });

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'WEBSITE_BLOG_CREATED',
            entityType: 'WebsiteBlog',
            entityId: blog.id,
            requestId: meta.requestId,
            metadata: { websiteId, blogCode, slug },
          },
          tx,
        );
        return blog;
      });
    } catch (err) {
      if (isPrismaUniqueError(err)) throw ApiError.conflict('Blog slug already exists on this website', 'BLOG_SLUG_DUPLICATE');
      throw err;
    }
  }

  public async updateBlog(
    auth: AdminAuthorizationContext,
    websiteId: string,
    blogId: string,
    input: Record<string, unknown>,
    meta: RequestAuditMeta,
  ) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'WEBSITE_BLOG_UPDATE', 'BLOG');
    const existing = await prisma.websiteBlog.findFirst({ where: { id: blogId, websiteId } });
    if (!existing) throw ApiError.notFound('Blog not found', 'BLOG_NOT_FOUND');

    const data: Prisma.WebsiteBlogUpdateInput = { updatedBy: auth.userId, version: { increment: 1 } };
    if (typeof input.title === 'string') data.title = input.title.trim();
    if (typeof input.slug === 'string') data.slug = slugify(input.slug);
    if (typeof input.shortDescription === 'string') data.shortDescription = input.shortDescription;
    if (typeof input.detailedContent === 'string') data.detailedContent = sanitizeRichTextHtml(input.detailedContent);
    if (typeof input.authorName === 'string') data.authorName = input.authorName.trim();
    if (typeof input.reviewerName === 'string') data.reviewerName = input.reviewerName;
    if (typeof input.reviewerDesignation === 'string') data.reviewerDesignation = input.reviewerDesignation;
    if (typeof input.references === 'string') data.references = input.references;
    if (typeof input.contentDisclaimer === 'string') data.contentDisclaimer = input.contentDisclaimer;
    if (typeof input.seoTitle === 'string') data.seoTitle = input.seoTitle;
    if (typeof input.metaDescription === 'string') data.metaDescription = input.metaDescription;
    if (typeof input.isFeatured === 'boolean') data.isFeatured = input.isFeatured;
    if (typeof input.displayOrder === 'number') data.displayOrder = input.displayOrder;
    if (Array.isArray(input.tags)) data.tags = input.tags.map(String);
    if (typeof input.categoryId === 'string') data.category = { connect: { id: input.categoryId } };
    if (typeof input.featuredImageUrl === 'string') data.featuredImageUrl = validateSafeExternalUrl(input.featuredImageUrl);

    return prisma.$transaction(async (tx) => {
      const updated = await tx.websiteBlog.update({ where: { id: blogId }, data });
      await tx.websiteBlogRevision.create({
        data: {
          blogId,
          version: updated.version,
          action: 'UPDATED',
          status: updated.status,
          snapshot: { title: updated.title, slug: updated.slug },
          actorId: auth.userId,
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'WEBSITE_BLOG_UPDATED',
          entityType: 'WebsiteBlog',
          entityId: blogId,
          requestId: meta.requestId,
          metadata: { websiteId, version: updated.version },
        },
        tx,
      );
      return updated;
    });
  }

  public async duplicateBlog(auth: AdminAuthorizationContext, websiteId: string, blogId: string, meta: RequestAuditMeta) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'WEBSITE_BLOG_CREATE', 'BLOG');
    const src = await prisma.websiteBlog.findFirst({ where: { id: blogId, websiteId } });
    if (!src) throw ApiError.notFound('Blog not found', 'BLOG_NOT_FOUND');
    return this.createBlog(
      auth,
      websiteId,
      {
        title: `${src.title} (Copy)`,
        slug: `${src.slug}-copy-${Date.now().toString(36)}`,
        shortDescription: src.shortDescription ?? undefined,
        detailedContent: src.detailedContent,
        featuredImageId: src.featuredImageId ?? undefined,
        featuredImageUrl: src.featuredImageUrl ?? undefined,
        categoryId: src.categoryId ?? undefined,
        tags: src.tags,
        authorName: src.authorName,
        reviewerName: src.reviewerName ?? undefined,
        reviewerDesignation: src.reviewerDesignation ?? undefined,
        references: src.references ?? undefined,
        contentDisclaimer: src.contentDisclaimer ?? undefined,
      },
      meta,
    );
  }

  public async publishBlog(auth: AdminAuthorizationContext, websiteId: string, blogId: string, meta: RequestAuditMeta) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'WEBSITE_BLOG_PUBLISH', 'BLOG');
    const blog = await prisma.websiteBlog.findFirst({ where: { id: blogId, websiteId } });
    if (!blog) throw ApiError.notFound('Blog not found', 'BLOG_NOT_FOUND');

    return prisma.$transaction(async (tx) => {
      const updated = await tx.websiteBlog.update({
        where: { id: blogId },
        data: {
          status: 'PUBLISHED',
          publicationDate: new Date(),
          scheduledPublishAt: null,
          publishedBy: auth.userId,
          updatedBy: auth.userId,
          version: { increment: 1 },
        },
      });
      await tx.websiteBlogRevision.create({
        data: {
          blogId,
          version: updated.version,
          action: 'PUBLISHED',
          status: 'PUBLISHED',
          snapshot: { title: updated.title, publicationDate: updated.publicationDate },
          actorId: auth.userId,
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'WEBSITE_BLOG_PUBLISHED',
          entityType: 'WebsiteBlog',
          entityId: blogId,
          requestId: meta.requestId,
          metadata: { websiteId, slug: updated.slug },
        },
        tx,
      );
      return updated;
    });
  }

  public async scheduleBlog(
    auth: AdminAuthorizationContext,
    websiteId: string,
    blogId: string,
    scheduledPublishAt: string,
    meta: RequestAuditMeta,
  ) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'WEBSITE_BLOG_PUBLISH', 'BLOG');
    const dt = new Date(scheduledPublishAt);
    if (Number.isNaN(dt.getTime()) || dt.getTime() <= Date.now()) {
      throw ApiError.validation([{ field: 'scheduledPublishAt', message: 'Scheduled time must be in the future' }]);
    }
    const updated = await prisma.websiteBlog.update({
      where: { id: blogId },
      data: { status: 'SCHEDULED', scheduledPublishAt: dt, updatedBy: auth.userId, version: { increment: 1 } },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'WEBSITE_BLOG_SCHEDULED',
      entityType: 'WebsiteBlog',
      entityId: blogId,
      requestId: meta.requestId,
      metadata: { websiteId, scheduledPublishAt: dt.toISOString() },
    });
    return updated;
  }

  public async setBlogStatus(
    auth: AdminAuthorizationContext,
    websiteId: string,
    blogId: string,
    status: 'UNPUBLISHED' | 'ARCHIVED' | 'DRAFT',
    meta: RequestAuditMeta,
  ) {
    const cap = status === 'ARCHIVED' ? 'WEBSITE_BLOG_ARCHIVE' : 'WEBSITE_BLOG_PUBLISH';
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, cap, 'BLOG');
    const existing = await prisma.websiteBlog.findFirst({ where: { id: blogId, websiteId } });
    if (!existing) throw ApiError.notFound('Blog not found', 'BLOG_NOT_FOUND');

    const updated = await prisma.websiteBlog.update({
      where: { id: blogId },
      data: { status, updatedBy: auth.userId, version: { increment: 1 } },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: status === 'ARCHIVED' ? 'WEBSITE_BLOG_ARCHIVED' : 'WEBSITE_BLOG_UNPUBLISHED',
      entityType: 'WebsiteBlog',
      entityId: blogId,
      requestId: meta.requestId,
      metadata: { websiteId, from: existing.status, to: status },
    });
    return updated;
  }

  public async listAdminBlogs(
    auth: AdminAuthorizationContext,
    websiteId: string,
    query: { page?: number; limit?: number; status?: BlogStatus; categoryId?: string; search?: string },
  ) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'WEBSITE_HUB_READ', 'BLOG');
    const pg = buildPagination(query.page, query.limit);
    const where: Prisma.WebsiteBlogWhereInput = {
      organizationId: auth.organizationId,
      websiteId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(query.search
        ? {
            OR: [
              { title: { contains: query.search, mode: 'insensitive' } },
              { shortDescription: { contains: query.search, mode: 'insensitive' } },
              { authorName: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [total, items] = await Promise.all([
      prisma.websiteBlog.count({ where }),
      prisma.websiteBlog.findMany({
        where,
        skip: pg.skip,
        take: pg.take,
        orderBy: [{ displayOrder: 'asc' }, { updatedAt: 'desc' }],
        include: { category: { select: { id: true, name: true, slug: true } } },
      }),
    ]);
    return { total, page: pg.page, limit: pg.limit, items };
  }

  // ---------- Public APIs (strictly PUBLISHED only) ----------
  public async listPublicBlogs(
    websiteId: string,
    query: { page?: number; limit?: number; categorySlug?: string; tag?: string; search?: string; featured?: boolean },
  ) {
    const pg = buildPagination(query.page, query.limit);
    const where: Prisma.WebsiteBlogWhereInput = {
      websiteId,
      status: 'PUBLISHED',
      ...(query.featured ? { isFeatured: true } : {}),
      ...(query.categorySlug ? { category: { slug: query.categorySlug, status: 'ACTIVE' } } : {}),
      ...(query.tag ? { tags: { has: query.tag } } : {}),
      ...(query.search
        ? {
            OR: [
              { title: { contains: query.search, mode: 'insensitive' } },
              { shortDescription: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [total, items] = await Promise.all([
      prisma.websiteBlog.count({ where }),
      prisma.websiteBlog.findMany({
        where,
        skip: pg.skip,
        take: pg.take,
        orderBy: [{ displayOrder: 'asc' }, { publicationDate: 'desc' }],
        select: {
          id: true,
          blogCode: true,
          title: true,
          slug: true,
          shortDescription: true,
          featuredImageUrl: true,
          imageAltText: true,
          authorName: true,
          reviewerName: true,
          reviewerDesignation: true,
          publicationDate: true,
          tags: true,
          isFeatured: true,
          category: { select: { name: true, slug: true } },
        },
      }),
    ]);
    return { total, page: pg.page, limit: pg.limit, items };
  }

  public async getPublicBlogBySlug(websiteId: string, slug: string) {
    const blog = await prisma.websiteBlog.findFirst({
      where: { websiteId, slug, status: 'PUBLISHED' },
      select: {
        id: true,
        blogCode: true,
        title: true,
        slug: true,
        shortDescription: true,
        detailedContent: true,
        featuredImageUrl: true,
        additionalImages: true,
        tags: true,
        authorName: true,
        reviewerName: true,
        reviewerDesignation: true,
        references: true,
        contentDisclaimer: true,
        publicationDate: true,
        seoTitle: true,
        metaDescription: true,
        metaKeywords: true,
        canonicalUrl: true,
        ogTitle: true,
        ogDescription: true,
        ogImage: true,
        imageAltText: true,
        isFeatured: true,
        category: { select: { id: true, name: true, slug: true } },
      },
    });
    if (!blog) throw ApiError.notFound('Published blog not found', 'BLOG_NOT_FOUND');

    const related = await prisma.websiteBlog.findMany({
      where: {
        websiteId,
        status: 'PUBLISHED',
        id: { not: blog.id },
        ...(blog.category?.id ? { categoryId: blog.category.id } : {}),
      },
      take: 4,
      orderBy: { publicationDate: 'desc' },
      select: { id: true, title: true, slug: true, shortDescription: true, featuredImageUrl: true, publicationDate: true },
    });

    return { ...blog, relatedBlogs: related };
  }

  public async listPublicCategories(websiteId: string) {
    return prisma.websiteBlogCategory.findMany({
      where: { websiteId, status: 'ACTIVE' },
      orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
      select: { id: true, name: true, slug: true, description: true, displayOrder: true },
    });
  }

  public async publishDueScheduledBlogs() {
    const now = new Date();
    const due = await prisma.websiteBlog.findMany({
      where: { status: 'SCHEDULED', scheduledPublishAt: { lte: now } },
      take: 50,
    });
    for (const b of due) {
      await prisma.websiteBlog.update({
        where: { id: b.id },
        data: { status: 'PUBLISHED', publicationDate: now, version: { increment: 1 } },
      });
    }
    return { publishedCount: due.length };
  }
}

export const websiteBlogsService = new WebsiteBlogsService();
