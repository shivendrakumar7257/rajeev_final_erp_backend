import crypto from 'node:crypto';
import jwt, { type JwtPayload, type SignOptions } from 'jsonwebtoken';
import { env, parseDurationToMs } from '../../../config/env.js';
import { ApiError } from '../../../utils/apiError.js';

const ALLOWED_JWT_ALGORITHM = 'HS256' as const;

/**
 * Strictly domain-separated signing key for Patient Portal JWTs.
 * Uses PORTAL_JWT_ACCESS_SECRET when set (recommended in production);
 * otherwise derives a distinct HMAC key from JWT_ACCESS_SECRET so a staff token
 * signature can NEVER validate as a patient portal token (and vice versa).
 */
function getPortalSigningSecret(): string {
  if (env.PORTAL_JWT_ACCESS_SECRET && env.PORTAL_JWT_ACCESS_SECRET.length >= 32) {
    return env.PORTAL_JWT_ACCESS_SECRET;
  }
  return crypto
    .createHmac('sha256', env.JWT_ACCESS_SECRET)
    .update('rajeev-erp-patient-portal-jwt-v1', 'utf8')
    .digest('hex');
}

export interface PortalAccessTokenPayload {
  sub: string; // PatientPortalAccount.id
  sid: string; // PatientPortalSession.id
  org: string; // Organization.id
  typ: 'patient_portal';
  jti: string;
  iss: string;
  aud: string;
  iat: number;
  exp: number;
}

export function generatePortalAccessToken(input: {
  accountId: string;
  sessionId: string;
  organizationId: string;
}): { token: string; expiresInSeconds: number; jti: string } {
  const jti = crypto.randomUUID();
  const expiresInSeconds = Math.floor(parseDurationToMs(env.PORTAL_JWT_ACCESS_EXPIRES_IN) / 1000);
  const options: SignOptions = {
    algorithm: ALLOWED_JWT_ALGORITHM,
    issuer: env.JWT_ISSUER,
    audience: env.PORTAL_JWT_AUDIENCE,
    subject: input.accountId,
    jwtid: jti,
    expiresIn: expiresInSeconds,
  };

  const token = jwt.sign(
    { sid: input.sessionId, org: input.organizationId, typ: 'patient_portal' },
    getPortalSigningSecret(),
    options,
  );

  return { token, expiresInSeconds, jti };
}

export function verifyPortalAccessToken(token: string): PortalAccessTokenPayload {
  try {
    const decoded = jwt.verify(token, getPortalSigningSecret(), {
      algorithms: [ALLOWED_JWT_ALGORITHM],
      issuer: env.JWT_ISSUER,
      audience: env.PORTAL_JWT_AUDIENCE,
      complete: false,
    });
    if (typeof decoded === 'string') {
      throw ApiError.unauthorized('Invalid patient portal token', 'PORTAL_INVALID_TOKEN');
    }
    const p = decoded as JwtPayload & { sid?: unknown; org?: unknown; typ?: unknown };
    if (
      p.typ !== 'patient_portal' ||
      typeof p.sub !== 'string' ||
      typeof p.sid !== 'string' ||
      typeof p.org !== 'string' ||
      typeof p.jti !== 'string' ||
      typeof p.iss !== 'string' ||
      typeof p.aud !== 'string' ||
      typeof p.iat !== 'number' ||
      typeof p.exp !== 'number'
    ) {
      throw ApiError.unauthorized('Malformed patient portal token', 'PORTAL_INVALID_TOKEN');
    }
    return {
      sub: p.sub,
      sid: p.sid,
      org: p.org,
      typ: 'patient_portal',
      jti: p.jti,
      iss: p.iss,
      aud: p.aud,
      iat: p.iat,
      exp: p.exp,
    };
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err instanceof jwt.TokenExpiredError) {
      throw ApiError.unauthorized('Patient portal session expired', 'PORTAL_TOKEN_EXPIRED');
    }
    throw ApiError.unauthorized('Invalid patient portal token', 'PORTAL_INVALID_TOKEN');
  }
}

export function generatePortalOpaqueRefreshToken(): { rawToken: string; tokenHash: string } {
  const rawToken = `ppl_${crypto.randomBytes(48).toString('base64url')}`;
  const tokenHash = crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
  return { rawToken, tokenHash };
}

export function hashPortalToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
}
