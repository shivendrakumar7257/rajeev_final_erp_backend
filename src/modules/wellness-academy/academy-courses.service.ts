import crypto from 'node:crypto';
import type { CourseAssetKind, CourseLessonContentType, CourseStatus, CourseValidityUnit, Prisma } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { ApiError } from '../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../admins/admin.types.js';
import { auditService } from '../audit/audit.service.js';
import { websiteAccessService } from '../website-hub/website-access.service.js';
import {
  buildPagination,
  formatMoney,
  isPrismaUniqueError,
  money,
  nextCommerceNumber,
  slugify,
  toDecimal,
} from '../website-hub/website-hub.constants.js';
import { websiteMediaService } from '../website-hub/website-media.service.js';

export class AcademyCoursesService {
  // ---------- Categories ----------
  public async createCategory(
    auth: AdminAuthorizationContext,
    websiteId: string,
    input: { name: string; slug?: string; description?: string; thumbnailUrl?: string; displayOrder?: number },
    meta: RequestAuditMeta,
  ) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'ACADEMY_COURSE_MANAGE', 'COURSE_CATEGORY');
    const slug = slugify(input.slug ?? input.name);
    try {
      return await prisma.$transaction(async (tx) => {
        const categoryCode = await nextCommerceNumber(tx, auth.organizationId, websiteId, 'ACAT', 'CCAT');
        const cat = await tx.academyCourseCategory.create({
          data: {
            organizationId: auth.organizationId,
            websiteId,
            categoryCode,
            name: input.name.trim(),
            slug,
            description: input.description ?? null,
            thumbnailUrl: input.thumbnailUrl ?? null,
            displayOrder: input.displayOrder ?? 0,
          },
        });
        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'ACADEMY_CATEGORY_MANAGED',
            entityType: 'AcademyCourseCategory',
            entityId: cat.id,
            requestId: meta.requestId,
            metadata: { action: 'CREATE', slug },
          },
          tx,
        );
        return cat;
      });
    } catch (err) {
      if (isPrismaUniqueError(err)) throw ApiError.conflict('Course category slug already exists', 'CATEGORY_DUPLICATE');
      throw err;
    }
  }

  public async listPublicCategories(websiteId: string) {
    const cats = await prisma.academyCourseCategory.findMany({
      where: { websiteId, status: 'ACTIVE' },
      orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
      include: { _count: { select: { courses: { where: { status: 'PUBLISHED' } } } } },
    });
    return cats.map((c) => ({ ...c, courseCount: c._count.courses }));
  }

  // ---------- Courses ----------
  public async createCourse(
    auth: AdminAuthorizationContext,
    websiteId: string,
    input: {
      title: string;
      slug?: string;
      shortDescription?: string;
      fullDescription?: string;
      categoryId?: string;
      thumbnailUrl?: string;
      bannerUrl?: string;
      instructorName?: string;
      instructorDesignation?: string;
      instructorBiography?: string;
      language?: string;
      originalPrice: string | number;
      sellingPrice: string | number;
      taxRatePercent?: string | number;
      validityUnit?: CourseValidityUnit;
      validityValue?: number;
      durationMinutes?: number;
      learningOutcomes?: string[];
      requirements?: string[];
      overview?: string;
      previewContent?: string;
      isFeatured?: boolean;
      seoTitle?: string;
      metaDescription?: string;
    },
    meta: RequestAuditMeta,
  ) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'ACADEMY_COURSE_MANAGE', 'COURSE');
    const orig = money(input.originalPrice);
    const sell = money(input.sellingPrice);
    if (orig.lt(0) || sell.lt(0) || sell.gt(orig)) {
      throw ApiError.validation([{ field: 'sellingPrice', message: 'Selling price must be >= 0 and <= original price' }]);
    }

    const slug = slugify(input.slug ?? input.title);
    const validityUnit: CourseValidityUnit = input.validityUnit ?? 'DAYS';
    const validityValue = validityUnit === 'LIFETIME' ? 0 : Math.max(1, Math.floor(input.validityValue ?? 365));

    try {
      return await prisma.$transaction(async (tx) => {
        const courseCode = await nextCommerceNumber(tx, auth.organizationId, websiteId, 'COURSE', 'CRS');
        const course = await tx.academyCourse.create({
          data: {
            organizationId: auth.organizationId,
            websiteId,
            courseCode,
            title: input.title.trim(),
            slug,
            shortDescription: input.shortDescription ?? null,
            fullDescription: input.fullDescription ?? null,
            categoryId: input.categoryId ?? null,
            thumbnailUrl: input.thumbnailUrl ?? null,
            bannerUrl: input.bannerUrl ?? null,
            instructorName: input.instructorName ?? null,
            instructorDesignation: input.instructorDesignation ?? null,
            instructorBiography: input.instructorBiography ?? null,
            language: input.language ?? 'en',
            originalPrice: orig,
            sellingPrice: sell,
            taxRatePercent: toDecimal(input.taxRatePercent ?? 0),
            validityUnit,
            validityValue,
            durationMinutes: input.durationMinutes ?? 0,
            learningOutcomes: input.learningOutcomes ?? [],
            requirements: input.requirements ?? [],
            overview: input.overview ?? null,
            previewContent: input.previewContent ?? null,
            isFeatured: input.isFeatured ?? false,
            seoTitle: input.seoTitle ?? input.title.trim(),
            metaDescription: input.metaDescription ?? input.shortDescription ?? null,
            status: 'DRAFT',
            createdBy: auth.userId,
            updatedBy: auth.userId,
          },
        });
        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'ACADEMY_COURSE_CREATED',
            entityType: 'AcademyCourse',
            entityId: course.id,
            requestId: meta.requestId,
            metadata: { websiteId, courseCode, slug },
          },
          tx,
        );
        return course;
      });
    } catch (err) {
      if (isPrismaUniqueError(err)) throw ApiError.conflict('Course slug already exists', 'COURSE_SLUG_DUPLICATE');
      throw err;
    }
  }

  public async updateCourse(
    auth: AdminAuthorizationContext,
    websiteId: string,
    courseId: string,
    input: Record<string, unknown>,
    meta: RequestAuditMeta,
  ) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'ACADEMY_COURSE_MANAGE', 'COURSE');
    const existing = await prisma.academyCourse.findFirst({ where: { id: courseId, websiteId } });
    if (!existing) throw ApiError.notFound('Course not found', 'COURSE_NOT_FOUND');

    const orig = input.originalPrice !== undefined ? money(input.originalPrice as string | number) : existing.originalPrice;
    const sell = input.sellingPrice !== undefined ? money(input.sellingPrice as string | number) : existing.sellingPrice;
    if (orig.lt(0) || sell.lt(0) || sell.gt(orig)) {
      throw ApiError.validation([{ field: 'sellingPrice', message: 'Invalid course pricing' }]);
    }

    const updated = await prisma.academyCourse.update({
      where: { id: courseId },
      data: {
        ...(typeof input.title === 'string' ? { title: input.title.trim() } : {}),
        ...(typeof input.language === 'string' ? { language: input.language } : {}),
        ...(typeof input.shortDescription === 'string' ? { shortDescription: input.shortDescription } : {}),
        ...(typeof input.fullDescription === 'string' ? { fullDescription: input.fullDescription } : {}),
        ...(typeof input.validityUnit === 'string' ? { validityUnit: input.validityUnit as CourseValidityUnit } : {}),
        ...(typeof input.validityValue === 'number' ? { validityValue: Math.max(0, Math.floor(input.validityValue)) } : {}),
        ...(typeof input.isFeatured === 'boolean' ? { isFeatured: input.isFeatured } : {}),
        originalPrice: orig,
        sellingPrice: sell,
        updatedBy: auth.userId,
        version: { increment: 1 },
      },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'ACADEMY_COURSE_UPDATED',
      entityType: 'AcademyCourse',
      entityId: courseId,
      requestId: meta.requestId,
      metadata: { note: 'Existing purchased enrolment snapshots remain unchanged' },
    });
    return updated;
  }

  public async setCourseStatus(
    auth: AdminAuthorizationContext,
    websiteId: string,
    courseId: string,
    status: CourseStatus,
    meta: RequestAuditMeta,
  ) {
    const cap = status === 'PUBLISHED' ? 'ACADEMY_COURSE_PUBLISH' : 'ACADEMY_COURSE_MANAGE';
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, cap, 'COURSE');
    const existing = await prisma.academyCourse.findFirst({ where: { id: courseId, websiteId } });
    if (!existing) throw ApiError.notFound('Course not found', 'COURSE_NOT_FOUND');

    const updated = await prisma.academyCourse.update({
      where: { id: courseId },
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
      action: status === 'PUBLISHED' ? 'ACADEMY_COURSE_PUBLISHED' : 'ACADEMY_COURSE_ARCHIVED',
      entityType: 'AcademyCourse',
      entityId: courseId,
      requestId: meta.requestId,
      metadata: { from: existing.status, to: status },
    });
    return updated;
  }

  // ---------- Modules & Chapters ----------
  public async createModule(
    auth: AdminAuthorizationContext,
    websiteId: string,
    courseId: string,
    input: { title: string; description?: string; displayOrder?: number; status?: CourseStatus },
    meta: RequestAuditMeta,
  ) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'ACADEMY_COURSE_MANAGE', 'COURSE');
    const course = await prisma.academyCourse.findFirst({ where: { id: courseId, websiteId } });
    if (!course) throw ApiError.notFound('Course not found', 'COURSE_NOT_FOUND');

    const mod = await prisma.academyCourseModule.create({
      data: {
        courseId,
        title: input.title.trim(),
        description: input.description ?? null,
        displayOrder: input.displayOrder ?? 0,
        status: input.status ?? 'PUBLISHED',
      },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'ACADEMY_MODULE_MANAGED',
      entityType: 'AcademyCourseModule',
      entityId: mod.id,
      requestId: meta.requestId,
      metadata: { courseId },
    });
    return mod;
  }

  public async createChapter(
    auth: AdminAuthorizationContext,
    websiteId: string,
    moduleId: string,
    input: {
      title: string;
      description?: string;
      textContent?: string;
      contentType?: CourseLessonContentType;
      estimatedDurationMinutes?: number;
      isPreviewEnabled?: boolean;
      displayOrder?: number;
      status?: CourseStatus;
    },
    meta: RequestAuditMeta,
  ) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'ACADEMY_COURSE_MANAGE', 'COURSE');
    const mod = await prisma.academyCourseModule.findFirst({
      where: { id: moduleId, course: { websiteId } },
    });
    if (!mod) throw ApiError.notFound('Course module not found', 'MODULE_NOT_FOUND');

    const ch = await prisma.academyCourseChapter.create({
      data: {
        courseId: mod.courseId,
        moduleId: mod.id,
        title: input.title.trim(),
        description: input.description ?? null,
        textContent: input.textContent ?? null,
        contentType: input.contentType ?? 'MIXED',
        estimatedDurationMinutes: input.estimatedDurationMinutes ?? 0,
        isPreviewEnabled: input.isPreviewEnabled ?? false,
        displayOrder: input.displayOrder ?? 0,
        status: input.status ?? 'PUBLISHED',
      },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'ACADEMY_CHAPTER_MANAGED',
      entityType: 'AcademyCourseChapter',
      entityId: ch.id,
      requestId: meta.requestId,
      metadata: { courseId: mod.courseId, moduleId },
    });
    return ch;
  }

  // ---------- Private Video & PDF Assets ----------
  public async uploadChapterAsset(params: {
    auth: AdminAuthorizationContext;
    websiteId: string;
    chapterId: string;
    kind: CourseAssetKind;
    title: string;
    originalFileName: string;
    buffer: Buffer;
    allowDownload?: boolean;
    durationSeconds?: number;
    meta: RequestAuditMeta;
  }) {
    await websiteAccessService.assertWebsiteCapability(params.auth, params.websiteId, 'ACADEMY_MEDIA_UPLOAD', 'COURSE_MEDIA');
    const chapter = await prisma.academyCourseChapter.findFirst({
      where: { id: params.chapterId, module: { course: { websiteId: params.websiteId } } },
    });
    if (!chapter) throw ApiError.notFound('Chapter not found', 'CHAPTER_NOT_FOUND');

    const storageClass =
      params.kind === 'VIDEO'
        ? 'PRIVATE_COURSE_VIDEO'
        : params.kind === 'PDF'
          ? 'PRIVATE_COURSE_PDF'
          : 'PUBLIC_WEBSITE_MEDIA';

    const media = await websiteMediaService.uploadMedia({
      auth: null, // capability already verified above
      organizationId: params.auth.organizationId,
      websiteId: params.websiteId,
      storageClass,
      originalFileName: params.originalFileName,
      buffer: params.buffer,
      generateThumbnail: params.kind === 'POSTER',
      meta: params.meta,
    });

    const asset = await prisma.academyCourseAsset.create({
      data: {
        websiteId: params.websiteId,
        courseId: chapter.courseId,
        chapterId: chapter.id,
        kind: params.kind,
        title: params.title.trim(),
        storageClass,
        storageProvider: media.storageProvider,
        storageKey: media.storageKey,
        originalFileName: params.originalFileName.slice(0, 200),
        mimeType: media.mimeType,
        fileSize: media.fileSize,
        durationSeconds: params.durationSeconds ?? null,
        allowDownload: params.allowDownload ?? false,
        uploadStatus: 'COMPLETED',
        status: 'ACTIVE',
        uploadedBy: params.auth.userId,
      },
    });

    await auditService.record({
      organizationId: params.auth.organizationId,
      actorId: params.auth.userId,
      action: 'ACADEMY_ASSET_UPLOADED',
      entityType: 'AcademyCourseAsset',
      entityId: asset.id,
      requestId: params.meta.requestId,
      metadata: { courseId: chapter.courseId, chapterId: chapter.id, kind: params.kind, storageClass },
    });

    return asset;
  }

  /**
   * Presigned S3 multipart upload contract endpoint (for large production video files).
   * Registers the asset in UPLOADING state so large videos never pass through Node.js in production.
   */
  public async initMultipartUpload(
    auth: AdminAuthorizationContext,
    websiteId: string,
    chapterId: string,
    input: { title: string; originalFileName: string; mimeType: string; fileSize: number; kind?: CourseAssetKind },
  ) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'ACADEMY_MEDIA_UPLOAD', 'COURSE_MEDIA');
    const chapter = await prisma.academyCourseChapter.findFirst({
      where: { id: chapterId, module: { course: { websiteId } } },
    });
    if (!chapter) throw ApiError.notFound('Chapter not found', 'CHAPTER_NOT_FOUND');

    const assetId = crypto.randomUUID();
    const kind = input.kind ?? 'VIDEO';
    const storageClass = kind === 'PDF' ? 'PRIVATE_COURSE_PDF' : 'PRIVATE_COURSE_VIDEO';
    const storageKey = `${storageClass.toLowerCase()}/${auth.organizationId}/${websiteId}/${assetId}.mp4`;
    const multipartUploadId = `mpu_${crypto.randomBytes(12).toString('hex')}`;

    const asset = await prisma.academyCourseAsset.create({
      data: {
        id: assetId,
        websiteId,
        courseId: chapter.courseId,
        chapterId: chapter.id,
        kind,
        title: input.title.trim(),
        storageClass,
        storageProvider: 's3',
        storageKey,
        originalFileName: input.originalFileName.slice(0, 200),
        mimeType: input.mimeType,
        fileSize: input.fileSize,
        uploadStatus: 'UPLOADING',
        multipartUploadId,
        status: 'UPLOADING',
        uploadedBy: auth.userId,
      },
    });
    return { assetId: asset.id, storageKey, multipartUploadId, status: 'UPLOADING' };
  }

  public async completeMultipartUpload(auth: AdminAuthorizationContext, websiteId: string, assetId: string) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'ACADEMY_MEDIA_UPLOAD', 'COURSE_MEDIA');
    const asset = await prisma.academyCourseAsset.findFirst({ where: { id: assetId, websiteId } });
    if (!asset) throw ApiError.notFound('Asset not found', 'ASSET_NOT_FOUND');
    return prisma.academyCourseAsset.update({
      where: { id: assetId },
      data: { uploadStatus: 'COMPLETED', status: 'ACTIVE' },
    });
  }

  // ---------- Public Course Catalog (NO private asset storageKeys!) ----------
  public async listPublicCourses(
    websiteId: string,
    query: { page?: number; limit?: number; categorySlug?: string; language?: string; search?: string; featured?: boolean },
  ) {
    const pg = buildPagination(query.page, query.limit);
    const where: Prisma.AcademyCourseWhereInput = {
      websiteId,
      status: 'PUBLISHED',
      ...(query.featured ? { isFeatured: true } : {}),
      ...(query.language ? { language: query.language } : {}),
      ...(query.categorySlug ? { category: { slug: query.categorySlug } } : {}),
      ...(query.search ? { title: { contains: query.search, mode: 'insensitive' } } : {}),
    };
    const [total, items] = await Promise.all([
      prisma.academyCourse.count({ where }),
      prisma.academyCourse.findMany({
        where,
        skip: pg.skip,
        take: pg.take,
        orderBy: [{ isFeatured: 'desc' }, { displayOrder: 'asc' }, { publishedAt: 'desc' }],
        select: {
          id: true,
          courseCode: true,
          title: true,
          slug: true,
          shortDescription: true,
          thumbnailUrl: true,
          instructorName: true,
          instructorDesignation: true,
          language: true,
          originalPrice: true,
          sellingPrice: true,
          currency: true,
          validityUnit: true,
          validityValue: true,
          durationMinutes: true,
          isFeatured: true,
          category: { select: { name: true, slug: true } },
        },
      }),
    ]);
    return {
      total,
      page: pg.page,
      limit: pg.limit,
      items: items.map((c) => ({
        ...c,
        originalPrice: formatMoney(c.originalPrice),
        sellingPrice: formatMoney(c.sellingPrice),
      })),
    };
  }

  public async getPublicCourseBySlug(websiteId: string, slug: string) {
    const course = await prisma.academyCourse.findFirst({
      where: { websiteId, slug, status: 'PUBLISHED' },
      include: {
        category: { select: { name: true, slug: true } },
        modules: {
          where: { status: 'PUBLISHED' },
          orderBy: { displayOrder: 'asc' },
          include: {
            chapters: {
              where: { status: 'PUBLISHED' },
              orderBy: { displayOrder: 'asc' },
              select: {
                id: true,
                title: true,
                description: true,
                contentType: true,
                estimatedDurationMinutes: true,
                isPreviewEnabled: true,
                displayOrder: true,
                // NEVER expose private storage keys or paid text content here!
              },
            },
          },
        },
      },
    });
    if (!course) throw ApiError.notFound('Published course not found', 'COURSE_NOT_FOUND');
    return {
      ...course,
      originalPrice: formatMoney(course.originalPrice),
      sellingPrice: formatMoney(course.sellingPrice),
    };
  }
}

export const academyCoursesService = new AcademyCoursesService();
