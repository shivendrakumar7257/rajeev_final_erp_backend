import type { StoreCustomerAuthContext } from '../modules/medicine-store/store-auth.middleware.js';
import type { PortalAuthContext } from '../modules/patient-portal/portal-security/portal-auth.middleware.js';
import type { ResolvedWebsiteContext } from '../modules/website-hub/website-access.service.js';
import type { AcademyStudentAuthContext } from '../modules/wellness-academy/academy-auth.middleware.js';

export interface AuthContext {
  userId: string;
  sessionId: string;
  organizationId: string;
  isSuperAdmin: boolean;
  mustChangePassword: boolean;
  tokenId: string;
}

declare global {
  namespace Express {
    interface Locals {
      requestId: string;
      validated?: {
        body?: unknown;
        params?: unknown;
        query?: unknown;
      };
      website?: ResolvedWebsiteContext;
    }
    interface Request {
      auth?: AuthContext;
      portalAuth?: PortalAuthContext;
      storeAuth?: StoreCustomerAuthContext;
      storeGuestSessionId?: string;
      academyAuth?: AcademyStudentAuthContext;
    }
  }
}

export {};
