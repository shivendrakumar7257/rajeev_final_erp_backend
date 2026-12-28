import type { Request, Response } from 'express';
import {
  rateLimit,
  type ClientRateLimitInfo,
  type IncrementResponse,
  type Options,
  type Store,
  ipKeyGenerator,
} from 'express-rate-limit';
import { prisma } from '../config/database.js';
import { env } from '../config/env.js';
import { sendError } from '../utils/response.js';

/**
 * PostgreSQL-backed rate limit store for multi-worker PM2 / production deployments
 * without requiring Redis. Uses atomic UPSERT with window reset.
 */
class PostgresRateLimitStore implements Store {
  public localKeys = false;
  private windowMs = 900000;
  private readonly bucketPrefix: string;

  constructor(bucketPrefix: string) {
    this.bucketPrefix = bucketPrefix;
  }

  public init(options: Options): void {
    this.windowMs = options.windowMs;
  }

  public prefixKey(key: string): string {
    return `${this.bucketPrefix}:${key}`;
  }

  public async increment(key: string): Promise<IncrementResponse> {
    const namespacedKey = this.prefixKey(key);
    const now = new Date();
    const nextExpiry = new Date(now.getTime() + this.windowMs);

    const rows = await prisma.$queryRaw<Array<{ points: number; expires_at: Date }>>`
      INSERT INTO "rate_limit_buckets" ("key", "points", "expires_at")
      VALUES (${namespacedKey}, 1, ${nextExpiry}::timestamptz)
      ON CONFLICT ("key") DO UPDATE SET
        "points" = CASE
          WHEN "rate_limit_buckets"."expires_at" <= ${now}::timestamptz THEN 1
          ELSE "rate_limit_buckets"."points" + 1
        END,
        "expires_at" = CASE
          WHEN "rate_limit_buckets"."expires_at" <= ${now}::timestamptz THEN ${nextExpiry}::timestamptz
          ELSE "rate_limit_buckets"."expires_at"
        END
      RETURNING "points", "expires_at"
    `;

    const row = rows[0];
    return {
      totalHits: row?.points ?? 1,
      resetTime: row ? new Date(row.expires_at) : nextExpiry,
    };
  }

  public async decrement(key: string): Promise<void> {
    const namespacedKey = this.prefixKey(key);
    await prisma.$executeRaw`
      UPDATE "rate_limit_buckets"
      SET "points" = GREATEST(0, "points" - 1)
      WHERE "key" = ${namespacedKey}
    `;
  }

  public async resetKey(key: string): Promise<void> {
    const namespacedKey = this.prefixKey(key);
    await prisma.$executeRaw`
      DELETE FROM "rate_limit_buckets" WHERE "key" = ${namespacedKey}
    `;
  }

  public async get(key: string): Promise<ClientRateLimitInfo | undefined> {
    const namespacedKey = this.prefixKey(key);
    const now = new Date();
    const rows = await prisma.$queryRaw<Array<{ points: number; expires_at: Date }>>`
      SELECT "points", "expires_at"
      FROM "rate_limit_buckets"
      WHERE "key" = ${namespacedKey} AND "expires_at" > ${now}::timestamptz
    `;
    const row = rows[0];
    if (!row) return undefined;
    return {
      totalHits: row.points,
      resetTime: new Date(row.expires_at),
    };
  }
}

function resolveStore(prefix: string): Store | undefined {
  if (env.RATE_LIMIT_STORE === 'postgres') {
    return new PostgresRateLimitStore(prefix);
  }
  return undefined;
}

function buildRateLimitHandler(message: string) {
  return (req: Request, res: Response, _next: unknown, options: Options): void => {
    const resetTime = (req as Request & { rateLimit?: { resetTime?: Date } }).rateLimit?.resetTime;
    const retryAfterSeconds = resetTime
      ? Math.max(1, Math.ceil((resetTime.getTime() - Date.now()) / 1000))
      : Math.max(1, Math.ceil(options.windowMs / 1000));

    res.setHeader('Retry-After', String(retryAfterSeconds));
    sendError(res, 429, 'RATE_LIMIT_EXCEEDED', message);
  };
}

function safeIpKey(req: Request): string {
  return ipKeyGenerator(req.ip ?? req.socket.remoteAddress ?? 'unknown');
}

export function createRateLimiters() {
  const globalLimiter = rateLimit({
    windowMs: env.GLOBAL_RATE_LIMIT_WINDOW_MS,
    limit: env.GLOBAL_RATE_LIMIT_MAX,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    store: resolveStore('global'),
    keyGenerator: safeIpKey,
    handler: buildRateLimitHandler('Too many requests. Please try again later.'),
    skip: (req) => req.path === '/health' || req.path === '/health/ready',
  });

  const loginLimiter = rateLimit({
    windowMs: env.LOGIN_RATE_LIMIT_WINDOW_MS,
    limit: env.LOGIN_RATE_LIMIT_MAX,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    store: resolveStore('login'),
    keyGenerator: safeIpKey,
    handler: buildRateLimitHandler('Too many login attempts. Please try again later.'),
  });

  const refreshLimiter = rateLimit({
    windowMs: env.REFRESH_RATE_LIMIT_WINDOW_MS,
    limit: env.REFRESH_RATE_LIMIT_MAX,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    store: resolveStore('refresh'),
    keyGenerator: safeIpKey,
    handler: buildRateLimitHandler('Too many token refresh requests. Please try again later.'),
  });

  const changePasswordLimiter = rateLimit({
    windowMs: env.CHANGE_PASSWORD_RATE_LIMIT_WINDOW_MS,
    limit: env.CHANGE_PASSWORD_RATE_LIMIT_MAX,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    store: resolveStore('change-password'),
    keyGenerator: (req) => (req.auth ? `user:${req.auth.userId}` : safeIpKey(req)),
    handler: buildRateLimitHandler('Too many password change attempts. Please try again later.'),
  });

  return {
    globalLimiter,
    loginLimiter,
    refreshLimiter,
    changePasswordLimiter,
  };
}
