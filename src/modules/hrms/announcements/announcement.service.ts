import {
  type AnnouncementAudienceType,
  type AnnouncementPriority,
  type AnnouncementStatus,
  type Prisma,
} from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { storageService } from '../../../services/storage/storage.service.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { getTodayIsoDateUtc } from '../hrms.constants.js';
import { requireAuthenticatedEmployee } from '../phase10/phase10.helpers.js';
import { generateBrandedLetterPdf } from '../phase13/phase13-pdf.service.js';
import {
  generatePhase14Code,
  requirePhase14Scope,
  sanitizeRichText,
} from '../phase14/phase14.helpers.js';

export class AnnouncementService {
  private async assertAudiencePermissions(
    auth: AdminAuthorizationContext,
    audiences: Array<{ audienceType: AnnouncementAudienceType; targetId?: string }>,
  ) {
    if (auth.isSuperAdmin) return;
    const scope = await requirePhase14Scope(auth, ['HR_ANNOUNCEMENTS'], 'WRITE');
    for (const aud of audiences) {
      if (aud.audienceType === 'ORGANIZATION') {
        throw ApiError.forbidden(
          'Only Super Admin can publish organization-wide announcements',
          'ORG_WIDE_ANNOUNCEMENT_FORBIDDEN',
        );
      }
      if (aud.audienceType === 'BRANCH' && aud.targetId && !scope.allowedBranchIds.includes(aud.targetId)) {
        throw ApiError.forbidden(
          'Cannot target unauthorized branch in announcement audience',
          'BRANCH_ACCESS_DENIED',
        );
      }
    }
  }

  public async createAnnouncement(
    auth: AdminAuthorizationContext,
    input: {
      title: string;
      description: string;
      announcementType?: string;
      priority?: AnnouncementPriority;
      isPinned?: boolean;
      requiresAcknowledgment?: boolean;
      notifyEmail?: boolean;
      notifyInApp?: boolean;
      publishAt?: string;
      expiresAt?: string;
      audiences: Array<{ audienceType: AnnouncementAudienceType; targetId?: string }>;
    },
    meta: RequestAuditMeta,
  ) {
    await requirePhase14Scope(auth, ['HR_ANNOUNCEMENTS'], 'WRITE');
    await this.assertAudiencePermissions(auth, input.audiences);

    const safeDesc = sanitizeRichText(input.description);
    const refNum = generatePhase14Code('ANN');

    const ann = await prisma.$transaction(async (tx) => {
      const created = await tx.announcement.create({
        data: {
          organizationId: auth.organizationId,
          referenceNumber: refNum,
          title: input.title,
          description: safeDesc,
          announcementType: input.announcementType ?? 'ANNOUNCEMENT',
          priority: input.priority ?? 'NORMAL',
          isPinned: Boolean(input.isPinned),
          requiresAcknowledgment: Boolean(input.requiresAcknowledgment),
          notifyEmail: Boolean(input.notifyEmail),
          notifyInApp: input.notifyInApp ?? true,
          publishAt: input.publishAt ? new Date(input.publishAt) : null,
          expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
          status: 'DRAFT',
          currentVersion: 1,
          createdBy: auth.userId,
          versions: {
            create: {
              versionNumber: 1,
              title: input.title,
              description: safeDesc,
              editedBy: auth.userId,
            },
          },
          audiences: {
            create: input.audiences.map((a) => ({
              audienceType: a.audienceType,
              targetId: a.targetId ?? null,
            })),
          },
        },
        include: { audiences: true, versions: true },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'ANNOUNCEMENT_CREATED',
          entityType: 'Announcement',
          entityId: created.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { referenceNumber: refNum },
        },
        tx,
      );
      return created;
    });
    return ann;
  }

  public async listAnnouncements(auth: AdminAuthorizationContext, status?: AnnouncementStatus) {
    await requirePhase14Scope(auth, ['HR_ANNOUNCEMENTS', 'HR_CIRCULAR_APPROVAL'], 'READ');
    return prisma.announcement.findMany({
      where: { organizationId: auth.organizationId, ...(status ? { status } : {}) },
      include: { audiences: true, _count: { select: { acknowledgments: true } } },
      orderBy: [{ isPinned: 'desc' }, { createdAt: 'desc' }],
    });
  }

  public async getAnnouncementById(auth: AdminAuthorizationContext, id: string) {
    await requirePhase14Scope(auth, ['HR_ANNOUNCEMENTS', 'HR_CIRCULAR_APPROVAL'], 'READ');
    const ann = await prisma.announcement.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: { audiences: true, versions: { orderBy: { versionNumber: 'desc' } }, attachments: true },
    });
    if (!ann) throw ApiError.notFound('Announcement not found', 'ANNOUNCEMENT_NOT_FOUND');
    return ann;
  }

  public async updateAnnouncement(
    auth: AdminAuthorizationContext,
    id: string,
    input: Partial<{
      title: string;
      description: string;
      priority: AnnouncementPriority;
      isPinned: boolean;
      expiresAt: string;
    }>,
    meta: RequestAuditMeta,
  ) {
    await requirePhase14Scope(auth, ['HR_ANNOUNCEMENTS'], 'WRITE');
    const existing = await prisma.announcement.findFirst({
      where: { id, organizationId: auth.organizationId },
    });
    if (!existing) throw ApiError.notFound('Announcement not found', 'ANNOUNCEMENT_NOT_FOUND');

    const nextVer = existing.currentVersion + 1;
    const safeDesc = input.description !== undefined ? sanitizeRichText(input.description) : existing.description;
    const nextTitle = input.title ?? existing.title;

    const updated = await prisma.$transaction(async (tx) => {
      await tx.announcementVersion.create({
        data: {
          announcementId: id,
          versionNumber: nextVer,
          title: nextTitle,
          description: safeDesc,
          editedBy: auth.userId,
        },
      });
      return tx.announcement.update({
        where: { id },
        data: {
          title: nextTitle,
          description: safeDesc,
          ...(input.priority !== undefined ? { priority: input.priority } : {}),
          ...(input.isPinned !== undefined ? { isPinned: input.isPinned } : {}),
          ...(input.expiresAt !== undefined ? { expiresAt: new Date(input.expiresAt) } : {}),
          currentVersion: nextVer,
        },
        include: { versions: true },
      });
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'ANNOUNCEMENT_UPDATED',
      entityType: 'Announcement',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { version: nextVer },
    });
    return updated;
  }

  public async transitionAnnouncement(
    auth: AdminAuthorizationContext,
    id: string,
    action: 'submit' | 'approve' | 'publish' | 'archive',
    meta: RequestAuditMeta,
  ) {
    const ann = await prisma.announcement.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: { organization: { select: { name: true } }, audiences: true },
    });
    if (!ann) throw ApiError.notFound('Announcement not found', 'ANNOUNCEMENT_NOT_FOUND');

    if (action === 'approve') {
      await requirePhase14Scope(auth, ['HR_CIRCULAR_APPROVAL'], 'WRITE');
      if (!auth.isSuperAdmin && ann.createdBy === auth.userId) {
        throw ApiError.forbidden('Maker-checker violation: cannot self-approve announcement', 'SELF_APPROVAL_DENIED');
      }
      if (ann.status !== 'PENDING_APPROVAL') {
        throw ApiError.conflict('Only PENDING_APPROVAL announcements can be approved', 'INVALID_STATUS');
      }
    } else {
      await requirePhase14Scope(auth, ['HR_ANNOUNCEMENTS'], 'WRITE');
    }

    let nextStatus: AnnouncementStatus;
    let circularKey: string | null = ann.circularStorageKey;
    const extra: Prisma.AnnouncementUpdateInput = {};

    if (action === 'submit') {
      if (ann.status !== 'DRAFT') throw ApiError.conflict('Only DRAFT can be submitted', 'INVALID_STATUS');
      nextStatus = 'PENDING_APPROVAL';
    } else if (action === 'approve') {
      nextStatus = 'APPROVED';
      extra.approvedBy = auth.userId;
      extra.approvedAt = new Date();
    } else if (action === 'publish') {
      if (ann.status !== 'APPROVED' && ann.status !== 'SCHEDULED') {
        throw ApiError.conflict('Announcement must be APPROVED before publishing', 'INVALID_STATUS');
      }
      const isFuture = ann.publishAt && ann.publishAt.getTime() > Date.now();
      nextStatus = isFuture ? 'SCHEDULED' : 'PUBLISHED';
      extra.publishedBy = auth.userId;
      extra.publishedAt = isFuture ? null : new Date();
      // Generate branded circular PDF
      const pdf = await generateBrandedLetterPdf({
        organizationName: ann.organization.name,
        documentTitle: ann.announcementType.replace('_', ' '),
        referenceNumber: ann.referenceNumber,
        issueDate: getTodayIsoDateUtc(),
        recipientName: 'All Concerned Staff Members',
        paragraphs: [ann.title, ann.description],
      });
      circularKey = `hrms/announcements/${auth.organizationId}/${ann.referenceNumber}.pdf`;
      await storageService.putObject({ key: circularKey, body: pdf, contentType: 'application/pdf' });
    } else {
      nextStatus = 'ARCHIVED';
      extra.archivedAt = new Date();
    }

    const updated = await prisma.announcement.update({
      where: { id },
      data: { status: nextStatus, circularStorageKey: circularKey, ...extra },
    });

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action:
        action === 'submit'
          ? 'ANNOUNCEMENT_SUBMITTED'
          : action === 'approve'
            ? 'ANNOUNCEMENT_APPROVED'
            : action === 'publish'
              ? 'ANNOUNCEMENT_PUBLISHED'
              : 'ANNOUNCEMENT_ARCHIVED',
      entityType: 'Announcement',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { to: nextStatus },
    });
    return updated;
  }

  public async getReadStatus(auth: AdminAuthorizationContext, id: string) {
    await requirePhase14Scope(auth, ['HR_ANNOUNCEMENTS', 'HR_CIRCULAR_APPROVAL'], 'READ');
    const acks = await prisma.announcementAcknowledgment.findMany({ where: { announcementId: id } });
    return {
      totalInteractions: acks.length,
      readCount: acks.filter((a) => a.readAt !== null).length,
      acknowledgedCount: acks.filter((a) => a.acknowledgedAt !== null).length,
      entries: acks,
    };
  }

  public async getHistory(auth: AdminAuthorizationContext, id: string) {
    await requirePhase14Scope(auth, ['HR_ANNOUNCEMENTS', 'HR_CIRCULAR_APPROVAL'], 'READ');
    return prisma.announcementVersion.findMany({
      where: { announcementId: id },
      orderBy: { versionNumber: 'asc' },
    });
  }

  // Self-service matching employee's actual audience eligibility
  private async getVisibleAnnouncementsForEmployee(organizationId: string, employeeProfileId: string) {
    const assignments = await prisma.employeeDepartmentAssignment.findMany({
      where: { organizationId, employeeProfileId, effectiveTo: null },
      select: { branchId: true, departmentId: true, designationId: true },
    });
    const branchIds = assignments.map((a) => a.branchId);
    const deptIds = assignments.map((a) => a.departmentId);
    const desigIds = assignments.map((a) => a.designationId);

    const now = new Date();
    return prisma.announcement.findMany({
      where: {
        organizationId,
        status: 'PUBLISHED',
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        audiences: {
          some: {
            OR: [
              { audienceType: 'ORGANIZATION' },
              { audienceType: 'EMPLOYEE', targetId: employeeProfileId },
              ...(branchIds.length > 0 ? [{ audienceType: 'BRANCH' as const, targetId: { in: branchIds } }] : []),
              ...(deptIds.length > 0 ? [{ audienceType: 'DEPARTMENT' as const, targetId: { in: deptIds } }] : []),
              ...(desigIds.length > 0 ? [{ audienceType: 'DESIGNATION' as const, targetId: { in: desigIds } }] : []),
            ],
          },
        },
      },
      include: {
        acknowledgments: { where: { employeeProfileId } },
      },
      orderBy: [{ isPinned: 'desc' }, { publishedAt: 'desc' }],
    });
  }

  public async getMyAnnouncements(auth: AdminAuthorizationContext) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    return this.getVisibleAnnouncementsForEmployee(auth.organizationId, emp.id);
  }

  public async getMyUnreadCount(auth: AdminAuthorizationContext) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const list = await this.getVisibleAnnouncementsForEmployee(auth.organizationId, emp.id);
    const unread = list.filter((a) => !a.acknowledgments[0]?.readAt).length;
    return { unreadCount: unread, totalVisible: list.length };
  }

  public async markRead(auth: AdminAuthorizationContext, id: string, meta: RequestAuditMeta) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const visible = await this.getVisibleAnnouncementsForEmployee(auth.organizationId, emp.id);
    if (!visible.some((a) => a.id === id)) {
      throw ApiError.notFound('Announcement not found or not accessible', 'ANNOUNCEMENT_NOT_FOUND');
    }
    const ack = await prisma.announcementAcknowledgment.upsert({
      where: { announcementId_employeeProfileId: { announcementId: id, employeeProfileId: emp.id } },
      update: { readAt: new Date() },
      create: { announcementId: id, employeeProfileId: emp.id, readAt: new Date() },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'ANNOUNCEMENT_READ',
      entityType: 'Announcement',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {},
    });
    return ack;
  }

  public async acknowledge(auth: AdminAuthorizationContext, id: string, meta: RequestAuditMeta) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const visible = await this.getVisibleAnnouncementsForEmployee(auth.organizationId, emp.id);
    if (!visible.some((a) => a.id === id)) {
      throw ApiError.notFound('Announcement not found or not accessible', 'ANNOUNCEMENT_NOT_FOUND');
    }
    const now = new Date();
    const ack = await prisma.announcementAcknowledgment.upsert({
      where: { announcementId_employeeProfileId: { announcementId: id, employeeProfileId: emp.id } },
      update: { readAt: now, acknowledgedAt: now },
      create: { announcementId: id, employeeProfileId: emp.id, readAt: now, acknowledgedAt: now },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'ANNOUNCEMENT_ACKNOWLEDGED',
      entityType: 'Announcement',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {},
    });
    return ack;
  }
}

export const announcementService = new AnnouncementService();
