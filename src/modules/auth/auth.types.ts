export interface SafeOrganization {
  id: string;
  name: string;
  legalName: string | null;
  email: string;
  phone: string;
  address: string;
  city: string;
  state: string;
  country: string;
  postalCode: string;
  gstNumber: string | null;
  timezone: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface SafeUser {
  id: string;
  organizationId: string;
  fullName: string;
  email: string;
  mobile: string | null;
  isSuperAdmin: boolean;
  isActive: boolean;
  mustChangePassword: boolean;
  lastLoginAt: Date | null;
  passwordChangedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface AuthSessionSummary {
  id: string;
  deviceName: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
  lastUsedAt: Date;
  expiresAt: Date;
  isCurrent: boolean;
}

export interface LoginResponseData {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  sessionId: string;
  user: SafeUser;
  organization: SafeOrganization;
}

export interface FirstLoginPasswordChangeRequiredData {
  mustChangePassword: true;
  nextAction: 'CHANGE_PASSWORD';
  passwordChangeToken: string;
  expiresIn: number;
}

export interface FirstLoginPasswordChangedData {
  mustChangePassword: false;
  nextAction: 'LOGIN';
}

export interface RefreshResponseData {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  sessionId: string;
}

export interface MeResponseData {
  user: SafeUser;
  organization: SafeOrganization;
  isSuperAdmin: boolean;
  sessionId: string;
}

export interface RequestMeta {
  ipAddress: string | null;
  userAgent: string | null;
  requestId: string;
}

export interface PaginatedResult<T> {
  items: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNext: boolean;
    hasPrev: boolean;
  };
}
