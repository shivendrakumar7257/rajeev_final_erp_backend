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
    }
    interface Request {
      auth?: AuthContext;
    }
  }
}

export {};
