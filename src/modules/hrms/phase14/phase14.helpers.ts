import crypto from 'node:crypto';
import type { HrmsCapability, Prisma } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext } from '../../admins/admin.types.js';
import type { PrismaDbClient } from '../../audit/audit.repository.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';

export async function requirePhase14Scope(
  auth: AdminAuthorizationContext,
  capabilities: HrmsCapability[],
  action: 'READ' | 'WRITE',
  branchId?: string,
): Promise<{ isOrgWide: boolean; allowedBranchIds: string[] }> {
  await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);
  if (auth.isSuperAdmin) {
    if (branchId) {
      const br = await prisma.branch.findFirst({
        where: { id: branchId, organizationId: auth.organizationId, deletedAt: null },
        select: { id: true },
      });
      if (!br) throw ApiError.notFound('Branch not found in organization', 'BRANCH_NOT_FOUND');
      return { isOrgWide: false, allowedBranchIds: [branchId] };
    }
    return { isOrgWide: true, allowedBranchIds: [] };
  }

  if (branchId) {
    for (const cap of capabilities) {
      try {
        await hrmsAccessService.assertHrmsBranchScope(auth, cap, action, branchId);
        return { isOrgWide: false, allowedBranchIds: [branchId] };
      } catch {
        // try next
      }
    }
    throw ApiError.forbidden(
      `Missing required ${action} permission for capability: ${capabilities.join(' or ')}`,
      'HRMS_CAPABILITY_DENIED',
    );
  }

  const union = new Set<string>();
  for (const cap of capabilities) {
    const scope = await hrmsAccessService.getAccessibleHrBranches(auth.userId, cap, action);
    for (const b of scope.branchIds) union.add(b);
  }
  if (union.size === 0) {
    throw ApiError.forbidden(
      `Missing required ${action} permission for capability: ${capabilities.join(' or ')}`,
      'HRMS_CAPABILITY_DENIED',
    );
  }
  return { isOrgWide: false, allowedBranchIds: Array.from(union) };
}

export async function generateNextAssetCode(
  organizationId: string,
  tx: PrismaDbClient = prisma,
): Promise<string> {
  const row = await tx.assetCodeCounter.upsert({
    where: { organizationId },
    update: { lastNumber: { increment: 1 } },
    create: { organizationId, lastNumber: 1 },
    select: { lastNumber: true },
  });
  return `AST-${String(row.lastNumber).padStart(6, '0')}`;
}

export async function generateNextGrievanceCode(
  organizationId: string,
  tx: PrismaDbClient = prisma,
): Promise<string> {
  const row = await tx.grievanceCodeCounter.upsert({
    where: { organizationId },
    update: { lastNumber: { increment: 1 } },
    create: { organizationId, lastNumber: 1 },
    select: { lastNumber: true },
  });
  return `GRV-${String(row.lastNumber).padStart(6, '0')}`;
}

export function generatePhase14Code(prefix: string): string {
  const d = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  return `${prefix}-${d}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

/**
 * Strips dangerous HTML tags/attributes from announcement rich text.
 */
export function sanitizeRichText(raw: string): string {
  return raw
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?>[\s\S]*?<\/style>/gi, '')
    .replace(/<iframe[\s\S]*?>[\s\S]*?<\/iframe>/gi, '')
    .replace(/\son\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '')
    .trim();
}

export function toJson(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}
