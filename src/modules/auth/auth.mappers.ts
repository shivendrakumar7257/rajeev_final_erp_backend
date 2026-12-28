import type { Organization, User } from '@prisma/client';
import type { SafeOrganization, SafeUser } from './auth.types.js';

export const SAFE_USER_SELECT = {
  id: true,
  organizationId: true,
  fullName: true,
  email: true,
  mobile: true,
  isSuperAdmin: true,
  isActive: true,
  mustChangePassword: true,
  lastLoginAt: true,
  passwordChangedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

export const SAFE_ORGANIZATION_SELECT = {
  id: true,
  name: true,
  legalName: true,
  email: true,
  phone: true,
  address: true,
  city: true,
  state: true,
  country: true,
  postalCode: true,
  gstNumber: true,
  timezone: true,
  createdAt: true,
  updatedAt: true,
} as const;

export function toSafeUser(user: Pick<User, keyof SafeUser>): SafeUser {
  return {
    id: user.id,
    organizationId: user.organizationId,
    fullName: user.fullName,
    email: user.email,
    mobile: user.mobile,
    isSuperAdmin: user.isSuperAdmin,
    isActive: user.isActive,
    mustChangePassword: user.mustChangePassword,
    lastLoginAt: user.lastLoginAt,
    passwordChangedAt: user.passwordChangedAt,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

export function toSafeOrganization(org: Pick<Organization, keyof SafeOrganization>): SafeOrganization {
  return {
    id: org.id,
    name: org.name,
    legalName: org.legalName,
    email: org.email,
    phone: org.phone,
    address: org.address,
    city: org.city,
    state: org.state,
    country: org.country,
    postalCode: org.postalCode,
    gstNumber: org.gstNumber,
    timezone: org.timezone,
    createdAt: org.createdAt,
    updatedAt: org.updatedAt,
  };
}
