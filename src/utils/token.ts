import crypto from 'node:crypto';
import jwt, { type JwtPayload, type SignOptions } from 'jsonwebtoken';
import { env } from '../config/env.js';
import { ApiError } from './apiError.js';

const ALLOWED_JWT_ALGORITHM = 'HS256' as const;

export interface AccessTokenPayload {
  sub: string;
  sid: string;
  jti: string;
  iss: string;
  aud: string;
  iat: number;
  exp: number;
}

export interface GenerateAccessTokenInput {
  userId: string;
  sessionId: string;
}

export function generateAccessToken(input: GenerateAccessTokenInput): {
  token: string;
  expiresInSeconds: number;
  jti: string;
} {
  const jti = crypto.randomUUID();
  const options: SignOptions = {
    algorithm: ALLOWED_JWT_ALGORITHM,
    issuer: env.JWT_ISSUER,
    audience: env.JWT_AUDIENCE,
    subject: input.userId,
    jwtid: jti,
    expiresIn: Math.floor(env.JWT_ACCESS_EXPIRES_MS / 1000),
  };

  // Deliberately exclude email, mobile, names, and privilege claims from JWT.
  // Super Admin privileges are always resolved fresh from PostgreSQL.
  const token = jwt.sign({ sid: input.sessionId }, env.JWT_ACCESS_SECRET, options);

  return {
    token,
    expiresInSeconds: Math.floor(env.JWT_ACCESS_EXPIRES_MS / 1000),
    jti,
  };
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  try {
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET, {
      algorithms: [ALLOWED_JWT_ALGORITHM],
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
      complete: false,
    });

    if (typeof decoded === 'string') {
      throw ApiError.unauthorized('Invalid access token', 'INVALID_ACCESS_TOKEN');
    }

    const payload = decoded as JwtPayload & { sid?: unknown };
    if (
      typeof payload.sub !== 'string' ||
      typeof payload.sid !== 'string' ||
      typeof payload.jti !== 'string' ||
      typeof payload.iss !== 'string' ||
      typeof payload.aud !== 'string' ||
      typeof payload.iat !== 'number' ||
      typeof payload.exp !== 'number'
    ) {
      throw ApiError.unauthorized('Malformed access token claims', 'INVALID_ACCESS_TOKEN');
    }

    return {
      sub: payload.sub,
      sid: payload.sid,
      jti: payload.jti,
      iss: payload.iss,
      aud: payload.aud,
      iat: payload.iat,
      exp: payload.exp,
    };
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err instanceof jwt.TokenExpiredError) {
      throw ApiError.unauthorized('Access token has expired', 'ACCESS_TOKEN_EXPIRED');
    }
    throw ApiError.unauthorized('Invalid access token', 'INVALID_ACCESS_TOKEN');
  }
}

/**
 * Generate a cryptographically random opaque refresh token (>= 32 bytes).
 * Only the SHA-256 hex digest is stored in the database.
 */
export function generateOpaqueRefreshToken(): {
  rawToken: string;
  tokenHash: string;
} {
  const rawToken = crypto.randomBytes(48).toString('base64url');
  const tokenHash = hashToken(rawToken);
  return { rawToken, tokenHash };
}

/**
 * Generate a short-lived single-use opaque token for restricted first-login password change.
 * Intentionally NOT a JWT so it can never be accepted by normal access-token middleware.
 * Only the SHA-256 digest is stored in PostgreSQL.
 */
export function generatePasswordChangeChallengeToken(): {
  rawToken: string;
  tokenDigest: string;
} {
  const rawToken = `flc_${crypto.randomBytes(48).toString('base64url')}`;
  const tokenDigest = hashToken(rawToken);
  return { rawToken, tokenDigest };
}

export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

export function generateCsrfToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function timingSafeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}
