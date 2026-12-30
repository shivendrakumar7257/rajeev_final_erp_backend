import type { CommunicationChannel } from '@prisma/client';
import type { Request, Router } from 'express';
import { Router as ExpressRouter } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/database.js';
import { authenticate } from '../../middlewares/authenticate.js';
import { validate } from '../../middlewares/validate.js';
import { ApiError } from '../../utils/apiError.js';
import { sendSuccess } from '../../utils/response.js';
import { requireOnboardedUser } from '../access/authorization.service.js';
import { getAuditMeta, getAuth, getParam, getValidatedBody, getValidatedQuery } from '../doctor-management/doctor.helpers.js';
import { communicationOutboxService } from './communication-outbox.service.js';
import { communicationProviders } from './communication.providers.js';
import {
  DEFAULT_APPOINTMENT_CONFIRMATION_EN,
  DEFAULT_APPOINTMENT_CONFIRMATION_HI,
  renderTemplateString,
} from './communication-templates.service.js';

export function mountCommunicationRoutes(apiRouter: Router): void {
  const commRouter = ExpressRouter();

  // Public Meta WhatsApp Cloud webhook verification & callbacks (signature-verified!)
  commRouter.get('/webhooks/whatsapp', (req, res) => {
    const mode = typeof req.query['hub.mode'] === 'string' ? req.query['hub.mode'] : undefined;
    const token = typeof req.query['hub.verify_token'] === 'string' ? req.query['hub.verify_token'] : undefined;
    const challenge = typeof req.query['hub.challenge'] === 'string' ? req.query['hub.challenge'] : undefined;
    const verified = communicationProviders.whatsapp.verifyWebhookChallenge(mode, token, challenge);
    if (!verified) {
      res.status(403).send('Forbidden');
      return;
    }
    res.status(200).send(verified);
  });

  commRouter.post('/webhooks/whatsapp', async (req, res, next) => {
    try {
      const rawBuf = (req as Request & { rawBody?: Buffer }).rawBody;
      const rawBody = rawBuf ? rawBuf.toString('utf8') : JSON.stringify(req.body ?? {});
      const sig = req.header('x-hub-signature-256');
      if (!communicationProviders.whatsapp.verifyWebhookSignature(rawBody, sig)) {
        throw ApiError.badRequest('Invalid WhatsApp webhook signature', 'INVALID_WEBHOOK_SIGNATURE');
      }

      const body = req.body as {
        entry?: Array<{
          changes?: Array<{
            value?: {
              statuses?: Array<{ id?: string; status?: string; timestamp?: string; errors?: Array<{ title?: string }> }>;
            };
          }>;
        }>;
      };

      let updated = 0;
      for (const entry of body.entry ?? []) {
        for (const change of entry.changes ?? []) {
          for (const st of change.value?.statuses ?? []) {
            if (!st.id || !st.status) continue;
            const mapped = st.status.toUpperCase();
            if (!['SENT', 'DELIVERED', 'READ', 'FAILED'].includes(mapped)) continue;
            const r = await communicationOutboxService.applyDeliveryCallback({
              provider: communicationProviders.whatsapp.providerName,
              providerMessageId: st.id,
              status: mapped as 'SENT' | 'DELIVERED' | 'READ' | 'FAILED',
              timestamp: st.timestamp ? new Date(Number(st.timestamp) * 1000) : new Date(),
              sanitizedReason: st.errors?.[0]?.title,
            });
            if (r.matched) updated++;
          }
        }
      }
      sendSuccess(res, 200, 'WhatsApp webhook processed', { updated });
    } catch (err) {
      next(err);
    }
  });

  commRouter.use(authenticate, requireOnboardedUser);

  // Configuration
  commRouter.get('/configuration', async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const cfg = await prisma.communicationConfiguration.findUnique({
        where: { organizationId: auth.organizationId },
        include: { erpModule: { select: { id: true, moduleName: true } } },
      });
      sendSuccess(res, 200, 'Communication configuration fetched', {
        configured: Boolean(cfg),
        configuration: cfg,
        providers: communicationProviders.getStatus(),
        defaultTemplates: [DEFAULT_APPOINTMENT_CONFIRMATION_EN, DEFAULT_APPOINTMENT_CONFIRMATION_HI],
      });
    } catch (err) {
      next(err);
    }
  });

  commRouter.put(
    '/configuration',
    validate({
      body: z.object({
        erpModuleId: z.string().uuid(),
        emailEnabled: z.boolean().optional(),
        whatsappEnabled: z.boolean().optional(),
        smsEnabled: z.boolean().optional(),
        realtimeEnabled: z.boolean().optional(),
        defaultLanguage: z.enum(['en', 'hi']).optional(),
        maxRetries: z.number().int().min(1).max(15).optional(),
        reminderOffsetsMinutes: z.array(z.number().int().min(5).max(10080)).optional(),
        supportNumber: z.string().max(30).optional(),
        arrivalInstructions: z.string().max(500).optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const auth = getAuth(req);
        if (!auth.isSuperAdmin) throw ApiError.forbidden('Super Admin required', 'FORBIDDEN');
        const b = getValidatedBody<Record<string, unknown> & { erpModuleId: string }>(req, res);
        const cfg = await prisma.communicationConfiguration.upsert({
          where: { organizationId: auth.organizationId },
          create: {
            organizationId: auth.organizationId,
            erpModuleId: b.erpModuleId,
            emailEnabled: Boolean(b.emailEnabled),
            whatsappEnabled: Boolean(b.whatsappEnabled),
            smsEnabled: Boolean(b.smsEnabled),
            realtimeEnabled: b.realtimeEnabled !== false,
            defaultLanguage: (b.defaultLanguage as string) ?? 'en',
            maxRetries: (b.maxRetries as number) ?? 5,
            supportNumber: (b.supportNumber as string) ?? null,
            arrivalInstructions: (b.arrivalInstructions as string) ?? null,
            configuredBy: auth.userId,
          },
          update: {
            erpModuleId: b.erpModuleId,
            ...(b.emailEnabled !== undefined ? { emailEnabled: Boolean(b.emailEnabled) } : {}),
            ...(b.whatsappEnabled !== undefined ? { whatsappEnabled: Boolean(b.whatsappEnabled) } : {}),
            ...(b.smsEnabled !== undefined ? { smsEnabled: Boolean(b.smsEnabled) } : {}),
            ...(b.realtimeEnabled !== undefined ? { realtimeEnabled: Boolean(b.realtimeEnabled) } : {}),
            ...(b.defaultLanguage !== undefined ? { defaultLanguage: b.defaultLanguage as string } : {}),
            ...(b.maxRetries !== undefined ? { maxRetries: b.maxRetries as number } : {}),
            ...(b.supportNumber !== undefined ? { supportNumber: b.supportNumber as string } : {}),
            ...(b.arrivalInstructions !== undefined ? { arrivalInstructions: b.arrivalInstructions as string } : {}),
            updatedBy: auth.userId,
          },
        });
        sendSuccess(res, 200, 'Communication configuration updated', cfg);
      } catch (err) {
        next(err);
      }
    },
  );

  // Templates
  commRouter.post(
    '/templates',
    validate({
      body: z.object({
        branchId: z.string().uuid().optional(),
        templateCode: z.string().min(2).max(80),
        templateName: z.string().min(2).max(160),
        eventType: z.string().min(2).max(80),
        channel: z.enum(['EMAIL', 'WHATSAPP', 'SMS', 'IN_APP', 'REALTIME']),
        language: z.string().min(2).max(10).default('en'),
        subject: z.string().max(240).optional(),
        htmlContent: z.string().max(20000).optional(),
        plainTextContent: z.string().min(2).max(10000),
        providerTemplateRef: z.string().max(120).optional(),
        allowedVariables: z.array(z.string()).default([]),
      }),
    }),
    async (req, res, next) => {
      try {
        const auth = getAuth(req);
        if (!auth.isSuperAdmin) throw ApiError.forbidden('Super Admin required', 'FORBIDDEN');
        const b = getValidatedBody<{
          branchId?: string;
          templateCode: string;
          templateName: string;
          eventType: string;
          channel: CommunicationChannel;
          language: string;
          subject?: string;
          htmlContent?: string;
          plainTextContent: string;
          providerTemplateRef?: string;
          allowedVariables: string[];
        }>(req, res);

        const tpl = await prisma.$transaction(async (tx) => {
          const created = await tx.communicationTemplate.create({
            data: {
              organizationId: auth.organizationId,
              branchId: b.branchId ?? null,
              templateCode: b.templateCode.trim().toUpperCase(),
              templateName: b.templateName.trim(),
              eventType: b.eventType.trim().toUpperCase(),
              channel: b.channel,
              language: b.language,
              status: 'DRAFT',
              createdBy: auth.userId,
            },
          });
          const ver = await tx.communicationTemplateVersion.create({
            data: {
              templateId: created.id,
              versionNumber: 1,
              subject: b.subject ?? null,
              htmlContent: b.htmlContent ?? null,
              plainTextContent: b.plainTextContent,
              providerTemplateRef: b.providerTemplateRef ?? null,
              allowedVariables: b.allowedVariables,
              createdBy: auth.userId,
            },
          });
          return tx.communicationTemplate.update({
            where: { id: created.id },
            data: { currentVersionId: ver.id },
            include: { versions: true },
          });
        });
        sendSuccess(res, 201, 'Communication template created', tpl);
      } catch (err) {
        next(err);
      }
    },
  );

  commRouter.get('/templates', async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const templates = await prisma.communicationTemplate.findMany({
        where: { organizationId: auth.organizationId },
        include: { versions: { orderBy: { versionNumber: 'desc' }, take: 3 } },
        orderBy: { createdAt: 'desc' },
      });
      sendSuccess(res, 200, 'Communication templates fetched', { templates });
    } catch (err) {
      next(err);
    }
  });

  commRouter.patch(
    '/templates/:id',
    validate({
      params: z.object({ id: z.string().uuid() }),
      body: z.object({
        templateName: z.string().min(2).max(160).optional(),
        subject: z.string().max(240).optional(),
        htmlContent: z.string().max(20000).optional(),
        plainTextContent: z.string().min(2).max(10000).optional(),
        allowedVariables: z.array(z.string()).optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const auth = getAuth(req);
        if (!auth.isSuperAdmin) throw ApiError.forbidden('Super Admin required', 'FORBIDDEN');
        const id = getParam(req, 'id');
        const b = getValidatedBody<{
          templateName?: string;
          subject?: string;
          htmlContent?: string;
          plainTextContent?: string;
          allowedVariables?: string[];
        }>(req, res);
        const existing = await prisma.communicationTemplate.findFirst({
          where: { id, organizationId: auth.organizationId },
          include: { versions: { orderBy: { versionNumber: 'desc' }, take: 1 } },
        });
        if (!existing) throw ApiError.notFound('Template not found', 'TEMPLATE_NOT_FOUND');
        const latestVer = existing.versions[0];
        const nextVerNum = (latestVer?.versionNumber ?? 0) + 1;
        const ver = await prisma.communicationTemplateVersion.create({
          data: {
            templateId: id,
            versionNumber: nextVerNum,
            subject: b.subject ?? latestVer?.subject ?? null,
            htmlContent: b.htmlContent ?? latestVer?.htmlContent ?? null,
            plainTextContent: b.plainTextContent ?? latestVer?.plainTextContent ?? '',
            allowedVariables: b.allowedVariables ?? latestVer?.allowedVariables ?? [],
            createdBy: auth.userId,
          },
        });
        const updated = await prisma.communicationTemplate.update({
          where: { id },
          data: {
            ...(b.templateName ? { templateName: b.templateName.trim() } : {}),
            currentVersionId: ver.id,
            version: { increment: 1 },
          },
          include: { versions: { orderBy: { versionNumber: 'desc' }, take: 3 } },
        });
        sendSuccess(res, 200, 'Template updated with new version', updated);
      } catch (err) {
        next(err);
      }
    },
  );

  commRouter.post(
    '/templates/:id/publish',
    validate({ params: z.object({ id: z.string().uuid() }) }),
    async (req, res, next) => {
      try {
        const auth = getAuth(req);
        if (!auth.isSuperAdmin) throw ApiError.forbidden('Super Admin required', 'FORBIDDEN');
        const updated = await prisma.communicationTemplate.update({
          where: { id: getParam(req, 'id') },
          data: { status: 'PUBLISHED', approvedBy: auth.userId, publishedAt: new Date() },
        });
        sendSuccess(res, 200, 'Template published', updated);
      } catch (err) {
        next(err);
      }
    },
  );

  commRouter.post(
    '/templates/:id/preview',
    validate({
      params: z.object({ id: z.string().uuid() }),
      body: z.object({ variables: z.record(z.string(), z.union([z.string(), z.number()])).default({}) }),
    }),
    async (req, res, next) => {
      try {
        const auth = getAuth(req);
        const tpl = await prisma.communicationTemplate.findFirst({
          where: { id: getParam(req, 'id'), organizationId: auth.organizationId },
          include: { versions: { orderBy: { versionNumber: 'desc' }, take: 1 } },
        });
        if (!tpl || !tpl.versions[0]) throw ApiError.notFound('Template not found', 'TEMPLATE_NOT_FOUND');
        const b = getValidatedBody<{ variables: Record<string, string | number> }>(req, res);
        const v = tpl.versions[0];
        sendSuccess(res, 200, 'Template preview rendered', {
          subject: v.subject ? renderTemplateString(v.subject, b.variables) : null,
          plainText: renderTemplateString(v.plainTextContent, b.variables),
          html: v.htmlContent ? renderTemplateString(v.htmlContent, b.variables, { htmlEscape: true }) : null,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // Messages outbox & retry
  commRouter.get(
    '/messages',
    validate({
      query: z.object({
        channel: z.enum(['EMAIL', 'WHATSAPP', 'SMS', 'IN_APP', 'REALTIME']).optional(),
        status: z.string().max(40).optional(),
        limit: z.coerce.number().int().min(1).max(200).default(50),
      }),
    }),
    async (req, res, next) => {
      try {
        const auth = getAuth(req);
        const q = getValidatedQuery<{ channel?: CommunicationChannel; status?: string; limit: number }>(res);
        const items = await prisma.communicationMessage.findMany({
          where: {
            organizationId: auth.organizationId,
            ...(q.channel ? { channel: q.channel } : {}),
            ...(q.status ? { status: q.status as never } : {}),
          },
          select: {
            id: true,
            channel: true,
            eventType: true,
            entityType: true,
            entityId: true,
            recipientMasked: true,
            templateCode: true,
            language: true,
            status: true,
            attempts: true,
            maxAttempts: true,
            providerName: true,
            lastError: true,
            sentAt: true,
            deliveredAt: true,
            readAt: true,
            createdAt: true,
          },
          orderBy: { createdAt: 'desc' },
          take: q.limit,
        });
        sendSuccess(res, 200, 'Communication messages fetched', { items });
      } catch (err) {
        next(err);
      }
    },
  );

  commRouter.get(
    '/messages/:id',
    validate({ params: z.object({ id: z.string().uuid() }) }),
    async (req, res, next) => {
      try {
        const auth = getAuth(req);
        const msg = await prisma.communicationMessage.findFirst({
          where: { id: getParam(req, 'id'), organizationId: auth.organizationId },
          include: { attemptLogs: true, deliveryEvents: true },
        });
        if (!msg) throw ApiError.notFound('Message not found', 'MESSAGE_NOT_FOUND');
        sendSuccess(res, 200, 'Communication message fetched', { ...msg, recipientValue: msg.recipientMasked });
      } catch (err) {
        next(err);
      }
    },
  );

  commRouter.post(
    '/messages/:id/retry',
    validate({ params: z.object({ id: z.string().uuid() }) }),
    async (req, res, next) => {
      try {
        const auth = getAuth(req);
        const existing = await prisma.communicationMessage.findFirst({
          where: { id: getParam(req, 'id'), organizationId: auth.organizationId },
        });
        if (!existing) throw ApiError.notFound('Message not found', 'MESSAGE_NOT_FOUND');
        await prisma.communicationMessage.update({
          where: { id: existing.id },
          data: { status: 'QUEUED', nextRetryAt: new Date(), maxAttempts: Math.max(existing.maxAttempts, existing.attempts + 1) },
        });
        const dispatch = await communicationOutboxService.processDueMessages(auth.organizationId, 10);
        sendSuccess(res, 200, 'Message retry triggered', { messageId: existing.id, dispatch, meta: getAuditMeta(req, res).requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  commRouter.get('/reports', async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const [byChannel, byStatus, remindersByStatus, total] = await Promise.all([
        prisma.communicationMessage.groupBy({ by: ['channel'], where: { organizationId: auth.organizationId }, _count: { _all: true } }),
        prisma.communicationMessage.groupBy({ by: ['status'], where: { organizationId: auth.organizationId }, _count: { _all: true } }),
        prisma.communicationReminder.groupBy({ by: ['status'], where: { organizationId: auth.organizationId }, _count: { _all: true } }),
        prisma.communicationMessage.count({ where: { organizationId: auth.organizationId } }),
      ]);
      sendSuccess(res, 200, 'Communication report generated', {
        totalMessages: total,
        byChannel: Object.fromEntries(byChannel.map((c) => [c.channel, c._count._all])),
        byStatus: Object.fromEntries(byStatus.map((s) => [s.status, s._count._all])),
        remindersByStatus: Object.fromEntries(remindersByStatus.map((r) => [r.status, r._count._all])),
        providers: communicationProviders.getStatus(),
      });
    } catch (err) {
      next(err);
    }
  });

  apiRouter.use('/communications', commRouter);

  // In-App Notification Center (REUSES existing InAppNotification table!)
  const notifRouter = ExpressRouter();
  notifRouter.use(authenticate, requireOnboardedUser);

  notifRouter.get('/', async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const items = await prisma.inAppNotification.findMany({
        where: { organizationId: auth.organizationId, recipientUserId: auth.userId },
        orderBy: { createdAt: 'desc' },
        take: 100,
      });
      sendSuccess(res, 200, 'Notifications fetched', { items });
    } catch (err) {
      next(err);
    }
  });

  notifRouter.get('/unread-count', async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const unreadCount = await prisma.inAppNotification.count({
        where: { organizationId: auth.organizationId, recipientUserId: auth.userId, isRead: false },
      });
      sendSuccess(res, 200, 'Unread notification count fetched', { unreadCount });
    } catch (err) {
      next(err);
    }
  });

  notifRouter.post(
    '/:id/read',
    validate({ params: z.object({ id: z.string().uuid() }) }),
    async (req, res, next) => {
      try {
        const auth = getAuth(req);
        const updated = await prisma.inAppNotification.updateMany({
          where: { id: getParam(req, 'id'), organizationId: auth.organizationId, recipientUserId: auth.userId },
          data: { isRead: true, readAt: new Date() },
        });
        if (updated.count === 0) throw ApiError.notFound('Notification not found', 'NOTIFICATION_NOT_FOUND');
        sendSuccess(res, 200, 'Notification marked as read', { read: true });
      } catch (err) {
        next(err);
      }
    },
  );

  notifRouter.post('/read-all', async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const resCount = await prisma.inAppNotification.updateMany({
        where: { organizationId: auth.organizationId, recipientUserId: auth.userId, isRead: false },
        data: { isRead: true, readAt: new Date() },
      });
      sendSuccess(res, 200, 'All notifications marked as read', { updatedCount: resCount.count });
    } catch (err) {
      next(err);
    }
  });

  apiRouter.use('/notifications', notifRouter);
}
