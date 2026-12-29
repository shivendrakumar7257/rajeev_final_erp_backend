import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  adminAccessParamsSchema,
  adminBranchAccessParamsSchema,
  adminModuleAccessParamsSchema,
  replaceAdminAccessBodySchema,
} from '../../src/modules/admin-access/admin-access.validation.js';
import { authorizationService } from '../../src/modules/access/authorization.service.js';

describe('Phase 5 Permissions Unit Tests', () => {
  const branch1 = crypto.randomUUID();
  const branch2 = crypto.randomUUID();
  const module1 = crypto.randomUUID();
  const module2 = crypto.randomUUID();

  it('accepts valid multi-branch multi-module permission payload', () => {
    const result = replaceAdminAccessBodySchema.safeParse({
      expectedVersion: 1,
      branches: [
        {
          branchId: branch1,
          modules: [
            { moduleId: module1, canRead: true, canWrite: true },
            { moduleId: module2, canRead: true, canWrite: false },
          ],
        },
        {
          branchId: branch2,
          modules: [{ moduleId: module1, canRead: true, canWrite: false }],
        },
      ],
    });
    expect(result.success).toBe(true);
  });

  it('accepts empty branches array to revoke all access', () => {
    const result = replaceAdminAccessBodySchema.safeParse({ branches: [] });
    expect(result.success).toBe(true);
  });

  it('rejects canWrite=true when canRead=false', () => {
    const result = replaceAdminAccessBodySchema.safeParse({
      branches: [
        {
          branchId: branch1,
          modules: [{ moduleId: module1, canRead: false, canWrite: true }],
        },
      ],
    });
    expect(result.success).toBe(false);
  });

  it('rejects duplicate branch entries', () => {
    const result = replaceAdminAccessBodySchema.safeParse({
      branches: [
        { branchId: branch1, modules: [{ moduleId: module1, canRead: true, canWrite: false }] },
        { branchId: branch1, modules: [{ moduleId: module2, canRead: true, canWrite: false }] },
      ],
    });
    expect(result.success).toBe(false);
  });

  it('rejects duplicate module entries within the same branch', () => {
    const result = replaceAdminAccessBodySchema.safeParse({
      branches: [
        {
          branchId: branch1,
          modules: [
            { moduleId: module1, canRead: true, canWrite: true },
            { moduleId: module1, canRead: true, canWrite: false },
          ],
        },
      ],
    });
    expect(result.success).toBe(false);
  });

  it('rejects empty modules array inside a branch entry', () => {
    const result = replaceAdminAccessBodySchema.safeParse({
      branches: [{ branchId: branch1, modules: [] }],
    });
    expect(result.success).toBe(false);
  });

  it('rejects unknown fields strictly', () => {
    const result = replaceAdminAccessBodySchema.safeParse({
      branches: [],
      isSuperAdmin: true,
    });
    expect(result.success).toBe(false);

    const branchUnknown = replaceAdminAccessBodySchema.safeParse({
      branches: [
        {
          branchId: branch1,
          extraField: 'nope',
          modules: [{ moduleId: module1, canRead: true, canWrite: false }],
        },
      ],
    });
    expect(branchUnknown.success).toBe(false);
  });

  it('validates UUID route params', () => {
    expect(adminAccessParamsSchema.safeParse({ id: 'bad-id' }).success).toBe(false);
    expect(
      adminBranchAccessParamsSchema.safeParse({ id: branch1, branchId: 'not-uuid' }).success,
    ).toBe(false);
    expect(
      adminModuleAccessParamsSchema.safeParse({
        id: branch1,
        branchId: branch2,
        moduleId: module1,
      }).success,
    ).toBe(true);
  });

  it('assertOrganizationScope rejects mismatched organizations', () => {
    expect(() => authorizationService.assertOrganizationScope(branch1, branch1)).not.toThrow();
    expect(() => authorizationService.assertOrganizationScope(branch1, branch2)).toThrow();
  });
});
