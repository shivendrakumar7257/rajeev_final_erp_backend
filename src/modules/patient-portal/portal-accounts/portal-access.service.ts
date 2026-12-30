import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { PortalAuthContext } from '../portal-security/portal-auth.middleware.js';

export type PortalScope =
  | 'BOOK_APPOINTMENT'
  | 'VIEW_APPOINTMENT'
  | 'CANCEL_APPOINTMENT'
  | 'VIEW_INVOICE'
  | 'MAKE_PAYMENT'
  | 'VIEW_PRESCRIPTION'
  | 'VIEW_LAB_REPORT'
  | 'VIEW_DOCUMENTS';

export const ALL_PORTAL_SCOPES: readonly PortalScope[] = [
  'BOOK_APPOINTMENT',
  'VIEW_APPOINTMENT',
  'CANCEL_APPOINTMENT',
  'VIEW_INVOICE',
  'MAKE_PAYMENT',
  'VIEW_PRESCRIPTION',
  'VIEW_LAB_REPORT',
  'VIEW_DOCUMENTS',
];

/**
 * Real-time database-authoritative Patient Portal authorization.
 * - NEVER grants access purely because two patients share a phone number.
 * - Enforces link status, validFrom, expiresAt, revocation, AND live PatientRepresentative expiry!
 */
export class PortalAccessService {
  public async assertPatientAccess(
    portalAuth: PortalAuthContext,
    targetPatientId: string,
    requiredScope?: PortalScope,
  ) {
    if (!targetPatientId) {
      throw ApiError.badRequest('No active patient profile selected for this portal account', 'PORTAL_PATIENT_NOT_LINKED');
    }

    const now = new Date();
    const link = await prisma.patientPortalPatientLink.findUnique({
      where: {
        accountId_patientId: {
          accountId: portalAuth.accountId,
          patientId: targetPatientId,
        },
      },
      include: {
        patient: {
          select: {
            id: true,
            organizationId: true,
            uhid: true,
            displayName: true,
            patientStatus: true,
          },
        },
      },
    });

    if (!link || link.organizationId !== portalAuth.organizationId) {
      throw ApiError.forbidden('You are not authorized to access this patient record', 'PORTAL_PATIENT_ACCESS_DENIED');
    }
    if (link.status !== 'VERIFIED' || link.revokedAt !== null) {
      throw ApiError.forbidden('Authorization for this patient record is not active or has been revoked', 'PORTAL_LINK_INACTIVE');
    }
    if (link.validFrom > now || (link.expiresAt && link.expiresAt <= now)) {
      throw ApiError.forbidden('Authorization for this patient record has expired', 'PORTAL_LINK_EXPIRED');
    }

    // Immediate real-time verification of linked Phase 17 PatientRepresentative expiry/revocation
    if (link.representativeGrantId) {
      const rep = await prisma.patientRepresentative.findFirst({
        where: {
          id: link.representativeGrantId,
          organizationId: portalAuth.organizationId,
          patientId: targetPatientId,
        },
      });
      if (!rep || rep.revokedAt !== null || rep.validFrom > now || (rep.validUntil && rep.validUntil <= now)) {
        throw ApiError.forbidden(
          'Guardian / representative authorization has expired or been revoked',
          'PORTAL_GUARDIAN_EXPIRED',
        );
      }
    }

    if (requiredScope && link.linkType !== 'SELF' && !link.scopes.includes(requiredScope)) {
      throw ApiError.forbidden(
        `Missing required authorization scope: ${requiredScope}`,
        'PORTAL_SCOPE_DENIED',
      );
    }

    return link;
  }

  public async resolveTargetPatientId(
    portalAuth: PortalAuthContext,
    requestedPatientId?: string,
    requiredScope?: PortalScope,
  ): Promise<string> {
    const targetId = requestedPatientId ?? portalAuth.activePatientId ?? portalAuth.primaryPatientId;
    if (!targetId) {
      throw ApiError.badRequest(
        'No patient record is linked to this portal account yet. Submit a family/patient link request first.',
        'PORTAL_PATIENT_NOT_LINKED',
      );
    }
    await this.assertPatientAccess(portalAuth, targetId, requiredScope);
    return targetId;
  }

  public async listAuthorizedPatients(portalAuth: PortalAuthContext) {
    const now = new Date();
    const links = await prisma.patientPortalPatientLink.findMany({
      where: {
        organizationId: portalAuth.organizationId,
        accountId: portalAuth.accountId,
        status: 'VERIFIED',
        revokedAt: null,
        validFrom: { lte: now },
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      include: {
        patient: {
          select: {
            id: true,
            uhid: true,
            displayName: true,
            gender: true,
            dateOfBirth: true,
            patientStatus: true,
          },
        },
      },
      orderBy: [{ linkType: 'desc' }, { createdAt: 'asc' }],
    });

    // Double-check live representative grant expiry
    const activeLinks = [];
    for (const l of links) {
      if (l.representativeGrantId) {
        const rep = await prisma.patientRepresentative.findFirst({
          where: { id: l.representativeGrantId, organizationId: portalAuth.organizationId },
          select: { revokedAt: true, validFrom: true, validUntil: true },
        });
        if (!rep || rep.revokedAt !== null || rep.validFrom > now || (rep.validUntil && rep.validUntil <= now)) {
          continue;
        }
      }
      activeLinks.push(l);
    }
    return activeLinks;
  }
}

export const portalAccessService = new PortalAccessService();
