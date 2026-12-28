import type { HelmetOptions } from 'helmet';
import { env } from './env.js';

export const REQUEST_BODY_LIMIT = '100kb';

export const helmetOptions: HelmetOptions = {
  contentSecurityPolicy: env.SWAGGER_ENABLED
    ? {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'unsafe-inline'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          frameAncestors: ["'none'"],
        },
      }
    : {
        directives: {
          defaultSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
  crossOriginEmbedderPolicy: false,
  crossOriginOpenerPolicy: { policy: 'same-origin' },
  crossOriginResourcePolicy: { policy: 'same-origin' },
  hsts: env.IS_PRODUCTION
    ? {
        maxAge: 31536000,
        includeSubDomains: true,
        preload: true,
      }
    : false,
  referrerPolicy: { policy: 'no-referrer' },
  noSniff: true,
  frameguard: { action: 'deny' },
};

export const PASSWORD_POLICY = {
  MIN_LENGTH: 15,
  MAX_LENGTH: 128,
} as const;

export const ARGON2_OPTIONS = {
  type: 2 as const, // argon2id
  memoryCost: 65536, // 64 MiB (OWASP recommended baseline)
  timeCost: 3,
  parallelism: 1,
} as const;

export const PAGINATION_DEFAULTS = {
  DEFAULT_PAGE: 1,
  DEFAULT_LIMIT: 20,
  MAX_LIMIT: 100,
} as const;
