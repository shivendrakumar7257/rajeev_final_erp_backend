import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { generateAccessToken, verifyAccessToken } from '../../src/utils/token.js';
import {
  generatePortalAccessToken,
  generatePortalOpaqueRefreshToken,
  hashPortalToken,
  verifyPortalAccessToken,
} from '../../src/modules/patient-portal/portal-security/portal-token.js';
import { ALL_PORTAL_SCOPES } from '../../src/modules/patient-portal/portal-accounts/portal-access.service.js';

describe('Phase 23 — Patient Portal Auth & Token Separation Unit Tests', () => {
  it('issues distinct domain-separated tokens that NEVER cross-verify between Staff and Patient Portal', () => {
    const accountId = crypto.randomUUID();
    const sessionId = crypto.randomUUID();
    const orgId = crypto.randomUUID();

    const portalJwt = generatePortalAccessToken({ accountId, sessionId, organizationId: orgId });
    const staffJwt = generateAccessToken({ userId: accountId, sessionId });

    // Each verifies under its own verifier
    const verifiedPortal = verifyPortalAccessToken(portalJwt.token);
    expect(verifiedPortal.typ).toBe('patient_portal');
    expect(verifiedPortal.sub).toBe(accountId);
    expect(verifiedPortal.org).toBe(orgId);

    const verifiedStaff = verifyAccessToken(staffJwt.token);
    expect(verifiedStaff.sub).toBe(accountId);

    // Cross-verification MUST ALWAYS fail!
    expect(() => verifyAccessToken(portalJwt.token)).toThrow();
    expect(() => verifyPortalAccessToken(staffJwt.token)).toThrow();
  });

  it('generates opaque hashed refresh tokens without storing plaintext', () => {
    const r = generatePortalOpaqueRefreshToken();
    expect(r.rawToken.startsWith('ppl_')).toBe(true);
    expect(r.tokenHash).toBe(hashPortalToken(r.rawToken));
    expect(r.tokenHash).not.toBe(r.rawToken);
    expect(r.tokenHash).toHaveLength(64);
  });

  it('defines explicit fine-grained family authorization scopes', () => {
    expect(ALL_PORTAL_SCOPES).toContain('VIEW_LAB_REPORT');
    expect(ALL_PORTAL_SCOPES).toContain('VIEW_PRESCRIPTION');
    expect(ALL_PORTAL_SCOPES).toContain('BOOK_APPOINTMENT');
    expect(ALL_PORTAL_SCOPES).toContain('MAKE_PAYMENT');
    expect(ALL_PORTAL_SCOPES).toContain('VIEW_INVOICE');
  });
});
