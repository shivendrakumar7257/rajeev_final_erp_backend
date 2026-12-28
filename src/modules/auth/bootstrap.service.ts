import type { PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '../../config/database.js';
import { hashPassword } from '../../utils/password.js';
import { auditService } from '../audit/audit.service.js';
import {
  organizationBootstrapSchema,
  superAdminBootstrapSchema,
  type OrganizationBootstrapInput,
  type SuperAdminBootstrapInput,
} from './bootstrap.validation.js';

export const BOOTSTRAP_MARKER_ID = 'INITIAL_BOOTSTRAP';
// Constant 64-bit advisory lock key strictly dedicated to Super Admin bootstrap serialization.
const BOOTSTRAP_ADVISORY_LOCK_KEY = 927461538291n;

export class BootstrapAlreadyCompletedError extends Error {
  constructor(message = 'Super Admin bootstrap has already been completed. Registration is disabled.') {
    super(message);
    this.name = 'BootstrapAlreadyCompletedError';
  }
}

export interface BootstrapInput {
  superAdmin: SuperAdminBootstrapInput;
  organization: OrganizationBootstrapInput;
}

export interface BootstrapResult {
  organizationId: string;
  superAdminUserId: string;
  completedAt: Date;
}

export interface BootstrapOptions {
  prismaClient?: PrismaClient;
  /** Optional hook strictly for testing rollback behavior inside the transaction. */
  beforeCommitHook?: () => Promise<void> | void;
}

/**
 * Atomically initializes the primary Organization and the single Super Admin account.
 *
 * Concurrency & idempotency guarantees:
 * 1. Acquires a PostgreSQL transaction-scoped advisory lock (`pg_advisory_xact_lock`).
 * 2. Checks the persistent `system_bootstrap` singleton marker AND any existing `is_super_admin = true` row.
 * 3. Creates Organization, Super Admin User, SystemBootstrap marker, and AuditLog in ONE transaction.
 * 4. Enforced at the database layer by:
 *    - Partial unique index on `users(is_super_admin) WHERE is_super_admin = true`
 *    - CHECK constraint on `system_bootstrap(id = 'INITIAL_BOOTSTRAP')`
 *    - Unique constraint on `system_bootstrap(id)`
 * 5. Any failure rolls back the entire transaction cleanly, allowing safe retry.
 */
export async function executeSuperAdminBootstrap(
  rawInput: {
    superAdmin: Record<string, unknown>;
    organization: Record<string, unknown>;
  },
  options: BootstrapOptions = {},
): Promise<BootstrapResult> {
  const superAdmin = superAdminBootstrapSchema.parse(rawInput.superAdmin);
  const organization = organizationBootstrapSchema.parse(rawInput.organization);
  const db = options.prismaClient ?? defaultPrisma;

  const passwordHash = await hashPassword(superAdmin.password);
  const now = new Date();

  try {
    return await db.$transaction(
      async (tx) => {
        // Serialize concurrent bootstrap invocations across processes/connections
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${BOOTSTRAP_ADVISORY_LOCK_KEY})`;

        const [existingMarker, existingSuperAdmin] = await Promise.all([
          tx.systemBootstrap.findUnique({ where: { id: BOOTSTRAP_MARKER_ID } }),
          tx.user.findFirst({ where: { isSuperAdmin: true }, select: { id: true } }),
        ]);

        if (existingMarker || existingSuperAdmin) {
          throw new BootstrapAlreadyCompletedError();
        }

        const createdOrg = await tx.organization.create({
          data: {
            name: organization.name,
            legalName: organization.legalName,
            email: organization.email,
            phone: organization.phone,
            address: organization.address,
            city: organization.city,
            state: organization.state,
            country: organization.country,
            postalCode: organization.postalCode,
            gstNumber: organization.gstNumber,
            timezone: organization.timezone,
          },
          select: { id: true },
        });

        const createdUser = await tx.user.create({
          data: {
            organizationId: createdOrg.id,
            fullName: superAdmin.fullName,
            email: superAdmin.email,
            mobile: superAdmin.mobile,
            passwordHash,
            isSuperAdmin: true,
            isActive: true,
            mustChangePassword: false,
            passwordChangedAt: now,
          },
          select: { id: true },
        });

        const marker = await tx.systemBootstrap.create({
          data: {
            id: BOOTSTRAP_MARKER_ID,
            organizationId: createdOrg.id,
            superAdminUserId: createdUser.id,
            completedAt: now,
          },
          select: { completedAt: true },
        });

        await auditService.record(
          {
            organizationId: createdOrg.id,
            actorId: createdUser.id,
            action: 'SUPER_ADMIN_CREATED',
            entityType: 'User',
            entityId: createdUser.id,
            metadata: {
              source: 'cli_bootstrap',
              organizationInitialized: true,
            },
          },
          tx,
        );

        if (options.beforeCommitHook) {
          await options.beforeCommitHook();
        }

        return {
          organizationId: createdOrg.id,
          superAdminUserId: createdUser.id,
          completedAt: marker.completedAt,
        };
      },
      {
        maxWait: 10000,
        timeout: 20000,
      },
    );
  } catch (err) {
    if (err instanceof BootstrapAlreadyCompletedError) {
      throw err;
    }
    if (
      typeof err === 'object' &&
      err !== null &&
      'code' in err &&
      (err as { code?: string }).code === 'P2002'
    ) {
      throw new BootstrapAlreadyCompletedError(
        'Super Admin or Organization bootstrap conflict detected. Registration may already be completed or the email/mobile already exists.',
      );
    }
    throw err;
  }
}

export async function isBootstrapCompleted(db: PrismaClient = defaultPrisma): Promise<boolean> {
  const [marker, superAdmin] = await Promise.all([
    db.systemBootstrap.findUnique({ where: { id: BOOTSTRAP_MARKER_ID }, select: { id: true } }),
    db.user.findFirst({ where: { isSuperAdmin: true }, select: { id: true } }),
  ]);
  return Boolean(marker || superAdmin);
}
