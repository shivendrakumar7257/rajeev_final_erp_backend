import type { Server as HttpServer } from 'node:http';
import { Server as SocketIOServer, type DefaultEventsMap } from 'socket.io';
import { prisma } from '../../config/database.js';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { verifyAccessToken } from '../../utils/token.js';

interface RealtimeSocketData {
  userId: string;
  organizationId: string;
  sessionId: string;
  isSuperAdmin: boolean;
}

type TypedRealtimeServer = SocketIOServer<
  DefaultEventsMap,
  DefaultEventsMap,
  DefaultEventsMap,
  RealtimeSocketData
>;

export type RealtimeEventName =
  | 'appointment.created'
  | 'appointment.confirmed'
  | 'appointment.rescheduled'
  | 'appointment.cancelled'
  | 'appointment.checked_in'
  | 'queue.updated'
  | 'token.generated'
  | 'patient.called'
  | 'consultation.started'
  | 'consultation.completed'
  | 'payment.verified'
  | 'payment.failed'
  | 'refund.updated'
  | 'doctor.unavailable'
  | 'notification.created';

/**
 * Authenticated Socket.IO real-time notification service.
 * - Verifies JWT + active user + active non-revoked session on handshake.
 * - Assigns sockets ONLY to server-authorized rooms (clients cannot join arbitrary rooms!).
 * - Emits minimal non-PHI payloads (API refresh fetches authorized details).
 */
export class RealtimeNotificationService {
  private io: TypedRealtimeServer | null = null;

  public attach(httpServer: HttpServer): TypedRealtimeServer | null {
    if (!env.REALTIME_ENABLED) {
      logger.info('Socket.IO real-time notifications disabled via REALTIME_ENABLED=false');
      return null;
    }

    this.io = new SocketIOServer<
      DefaultEventsMap,
      DefaultEventsMap,
      DefaultEventsMap,
      RealtimeSocketData
    >(httpServer, {
      cors: { origin: env.CORS_ORIGINS, credentials: true },
      path: '/socket.io',
    });

    this.io.use(async (socket, next) => {
      try {
        const authToken =
          (socket.handshake.auth as { token?: string } | undefined)?.token ??
          socket.handshake.headers.authorization?.replace(/^Bearer\s+/i, '');
        if (!authToken) return next(new Error('UNAUTHORIZED'));

        const payload = verifyAccessToken(authToken);
        const session = await prisma.authSession.findFirst({
          where: {
            id: payload.sid,
            userId: payload.sub,
            revokedAt: null,
            expiresAt: { gt: new Date() },
            user: { isActive: true },
          },
          select: { id: true, userId: true, user: { select: { organizationId: true, isSuperAdmin: true } } },
        });
        if (!session) return next(new Error('SESSION_REVOKED'));

        socket.data.userId = session.userId;
        socket.data.organizationId = session.user.organizationId;
        socket.data.sessionId = session.id;
        socket.data.isSuperAdmin = session.user.isSuperAdmin;
        return next();
      } catch {
        return next(new Error('UNAUTHORIZED'));
      }
    });

    this.io.on('connection', (socket) => {
      const { userId, organizationId: orgId } = socket.data;
      void socket.join(`user:${userId}`);
      void socket.join(`org:${orgId}`);
      // Clients are NOT permitted to invoke arbitrary `joinRoom` events.
    });

    return this.io;
  }

  public emitToOrganization(organizationId: string, event: RealtimeEventName, payload: Record<string, unknown>): void {
    if (!this.io) return;
    this.io.to(`org:${organizationId}`).emit(event, { ...payload, emittedAt: new Date().toISOString() });
  }

  public emitToUser(userId: string, event: RealtimeEventName, payload: Record<string, unknown>): void {
    if (!this.io) return;
    this.io.to(`user:${userId}`).emit(event, { ...payload, emittedAt: new Date().toISOString() });
  }

  public async close(): Promise<void> {
    if (!this.io) return;
    await new Promise<void>((resolve) => this.io!.close(() => resolve()));
    this.io = null;
  }
}

export const realtimeService = new RealtimeNotificationService();
