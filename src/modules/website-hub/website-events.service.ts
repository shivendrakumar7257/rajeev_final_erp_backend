import type { EventMode, EventStatus, Prisma } from '@prisma/client';
import { DateTime } from 'luxon';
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

function classifyEventTime(eventDate: Date, startTime: string, endTime: string | null, timezone: string): 'UPCOMING' | 'ONGOING' | 'PAST' {
  const isoDate = eventDate.toISOString().slice(0, 10);
  const now = DateTime.now().setZone(timezone);
  const [sh, sm] = startTime.split(':').map((n) => Number.parseInt(n, 10) || 0);
  const start = DateTime.fromISO(isoDate, { zone: timezone }).set({ hour: sh, minute: sm, second: 0 });
  const end = endTime
    ? (() => {
        const [eh, em] = endTime.split(':').map((n) => Number.parseInt(n, 10) || 0);
        return DateTime.fromISO(isoDate, { zone: timezone }).set({ hour: eh, minute: em, second: 0 });
      })()
    : start.plus({ hours: 2 });

  if (now < start) return 'UPCOMING';
  if (now >= start && now <= end) return 'ONGOING';
  return 'PAST';
}

export class WebsiteEventsService {
  public async createEvent(
    auth: AdminAuthorizationContext,
    websiteId: string,
    input: {
      title: string;
      slug?: string;
      shortDescription?: string;
      fullDescription: string;
      featuredImageId?: string;
      posterImageId?: string;
      additionalImages?: unknown[];
      eventDate: string;
      startTime: string;
      endTime?: string;
      timezone?: string;
      eventMode?: EventMode;
      venueName?: string;
      address?: string;
      city?: string;
      state?: string;
      googleMapsUrl?: string;
      organizerName?: string;
      contactPerson?: string;
      contactMobile?: string;
      contactEmail?: string;
      externalRegistrationLink?: string;
      seoTitle?: string;
      metaDescription?: string;
      isFeatured?: boolean;
      displayOrder?: number;
    },
    meta: RequestAuditMeta,
  ) {
    // Strictly enforced: Awareness websites CANNOT use EVENT feature!
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'WEBSITE_EVENT_MANAGE', 'EVENT');
    const slug = slugify(input.slug ?? input.title);
    const parsedDate = DateTime.fromISO(input.eventDate, { zone: 'UTC' });
    if (!parsedDate.isValid) {
      throw ApiError.validation([{ field: 'eventDate', message: 'Invalid eventDate (expected YYYY-MM-DD)' }]);
    }

    try {
      return await prisma.$transaction(async (tx) => {
        const eventCode = await nextCommerceNumber(tx, auth.organizationId, websiteId, 'EVENT', 'EVT');
        const evt = await tx.websiteEvent.create({
          data: {
            organizationId: auth.organizationId,
            websiteId,
            eventCode,
            title: input.title.trim(),
            slug,
            shortDescription: input.shortDescription ?? null,
            fullDescription: sanitizeRichTextHtml(input.fullDescription),
            featuredImageId: input.featuredImageId ?? null,
            posterImageId: input.posterImageId ?? null,
            additionalImages: (input.additionalImages ?? []) as Prisma.InputJsonValue,
            eventDate: new Date(`${input.eventDate}T00:00:00.000Z`),
            startTime: input.startTime,
            endTime: input.endTime ?? null,
            timezone: input.timezone ?? 'Asia/Kolkata',
            eventMode: input.eventMode ?? 'OFFLINE',
            venueName: input.venueName ?? null,
            address: input.address ?? null,
            city: input.city ?? null,
            state: input.state ?? null,
            googleMapsUrl: validateSafeExternalUrl(input.googleMapsUrl),
            organizerName: input.organizerName ?? null,
            contactPerson: input.contactPerson ?? null,
            contactMobile: input.contactMobile ?? null,
            contactEmail: input.contactEmail ?? null,
            externalRegistrationLink: validateSafeExternalUrl(input.externalRegistrationLink),
            seoTitle: input.seoTitle ?? input.title.trim(),
            metaDescription: input.metaDescription ?? input.shortDescription ?? null,
            isFeatured: input.isFeatured ?? false,
            displayOrder: input.displayOrder ?? 0,
            status: 'DRAFT',
            createdBy: auth.userId,
            updatedBy: auth.userId,
          },
        });

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'WEBSITE_EVENT_CREATED',
            entityType: 'WebsiteEvent',
            entityId: evt.id,
            requestId: meta.requestId,
            metadata: { websiteId, eventCode, slug },
          },
          tx,
        );
        return { ...evt, phase: classifyEventTime(evt.eventDate, evt.startTime, evt.endTime, evt.timezone) };
      });
    } catch (err) {
      if (isPrismaUniqueError(err)) throw ApiError.conflict('Event slug already exists', 'EVENT_SLUG_DUPLICATE');
      throw err;
    }
  }

  public async setEventStatus(
    auth: AdminAuthorizationContext,
    websiteId: string,
    eventId: string,
    status: EventStatus,
    meta: RequestAuditMeta,
  ) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'WEBSITE_EVENT_MANAGE', 'EVENT');
    const existing = await prisma.websiteEvent.findFirst({ where: { id: eventId, websiteId } });
    if (!existing) throw ApiError.notFound('Event not found', 'EVENT_NOT_FOUND');

    const updated = await prisma.websiteEvent.update({
      where: { id: eventId },
      data: {
        status,
        publishedBy: status === 'PUBLISHED' ? auth.userId : existing.publishedBy,
        publishedAt: status === 'PUBLISHED' ? new Date() : existing.publishedAt,
        updatedBy: auth.userId,
        version: { increment: 1 },
      },
    });
    const action =
      status === 'PUBLISHED'
        ? 'WEBSITE_EVENT_PUBLISHED'
        : status === 'CANCELLED'
          ? 'WEBSITE_EVENT_CANCELLED'
          : status === 'ARCHIVED'
            ? 'WEBSITE_EVENT_ARCHIVED'
            : 'WEBSITE_EVENT_UPDATED';
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action,
      entityType: 'WebsiteEvent',
      entityId: eventId,
      requestId: meta.requestId,
      metadata: { websiteId, from: existing.status, to: status },
    });
    return { ...updated, phase: classifyEventTime(updated.eventDate, updated.startTime, updated.endTime, updated.timezone) };
  }

  public async listAdminEvents(
    auth: AdminAuthorizationContext,
    websiteId: string,
    query: { page?: number; limit?: number; status?: EventStatus; search?: string },
  ) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'WEBSITE_EVENT_MANAGE', 'EVENT');
    const pg = buildPagination(query.page, query.limit);
    const where: Prisma.WebsiteEventWhereInput = {
      organizationId: auth.organizationId,
      websiteId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.search ? { title: { contains: query.search, mode: 'insensitive' } } : {}),
    };
    const [total, items] = await Promise.all([
      prisma.websiteEvent.count({ where }),
      prisma.websiteEvent.findMany({ where, skip: pg.skip, take: pg.take, orderBy: { eventDate: 'desc' } }),
    ]);
    return {
      total,
      page: pg.page,
      limit: pg.limit,
      items: items.map((e) => ({ ...e, phase: classifyEventTime(e.eventDate, e.startTime, e.endTime, e.timezone) })),
    };
  }

  public async listPublicEvents(
    websiteId: string,
    query: { page?: number; limit?: number; phase?: 'UPCOMING' | 'ONGOING' | 'PAST'; featured?: boolean },
  ) {
    const pg = buildPagination(query.page, query.limit);
    const items = await prisma.websiteEvent.findMany({
      where: {
        websiteId,
        status: 'PUBLISHED',
        ...(query.featured ? { isFeatured: true } : {}),
      },
      orderBy: [{ eventDate: 'asc' }, { displayOrder: 'asc' }],
    });
    const enriched = items
      .map((e) => ({
        id: e.id,
        eventCode: e.eventCode,
        title: e.title,
        slug: e.slug,
        shortDescription: e.shortDescription,
        eventDate: e.eventDate,
        startTime: e.startTime,
        endTime: e.endTime,
        timezone: e.timezone,
        eventMode: e.eventMode,
        venueName: e.venueName,
        city: e.city,
        state: e.state,
        googleMapsUrl: e.googleMapsUrl,
        externalRegistrationLink: e.externalRegistrationLink,
        isFeatured: e.isFeatured,
        phase: classifyEventTime(e.eventDate, e.startTime, e.endTime, e.timezone),
      }))
      .filter((e) => (!query.phase ? true : e.phase === query.phase));
    return {
      total: enriched.length,
      page: pg.page,
      limit: pg.limit,
      items: enriched.slice(pg.skip, pg.skip + pg.take),
    };
  }

  public async getPublicEventBySlug(websiteId: string, slug: string) {
    const e = await prisma.websiteEvent.findFirst({ where: { websiteId, slug, status: 'PUBLISHED' } });
    if (!e) throw ApiError.notFound('Published event not found', 'EVENT_NOT_FOUND');
    return { ...e, phase: classifyEventTime(e.eventDate, e.startTime, e.endTime, e.timezone) };
  }
}

export const websiteEventsService = new WebsiteEventsService();
