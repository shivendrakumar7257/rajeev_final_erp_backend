/**
 * Fail-closed Test Database Safety Guard.
 *
 * IMPORTANT: This module must NEVER import anything from `src/` (especially not
 * `src/config/database.ts` or `src/config/env.ts`) so that it can safely execute
 * BEFORE any Prisma client or environment singleton is initialized.
 */

export const FORBIDDEN_DB_NAMES = new Set<string>([
  'rajeev_final_erp_backend',
  'rajiv_erp_medical_erp',
  'mediatronics_crm',
  'postgres',
  'template0',
  'template1',
]);

export interface SafeDbIdentity {
  host: string;
  port: string;
  database: string;
  user: string;
}

export function parseSafeDbIdentity(rawUrl: string): SafeDbIdentity {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('DATABASE_SAFETY_ABORT: Invalid PostgreSQL connection URL format.');
  }

  if (parsed.protocol !== 'postgresql:' && parsed.protocol !== 'postgres:') {
    throw new Error(
      `DATABASE_SAFETY_ABORT: Unsupported protocol "${parsed.protocol}". Expected postgresql:// or postgres://.`,
    );
  }

  const database = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  if (!database) {
    throw new Error('DATABASE_SAFETY_ABORT: Connection URL is missing a database name.');
  }

  return {
    host: parsed.hostname.toLowerCase(),
    port: parsed.port || '5432',
    database,
    user: decodeURIComponent(parsed.username),
  };
}

export function assertTestDatabaseUrl(
  testUrl: string | undefined,
  devUrl?: string,
): SafeDbIdentity {
  if (!testUrl || testUrl.trim().length === 0) {
    throw new Error(
      'DATABASE_SAFETY_ABORT: TEST_DATABASE_URL is required and must never fall back to DATABASE_URL.',
    );
  }

  const testId = parseSafeDbIdentity(testUrl);
  const lowerDb = testId.database.toLowerCase();

  if (FORBIDDEN_DB_NAMES.has(lowerDb)) {
    throw new Error(
      `DATABASE_SAFETY_ABORT: Refusing to run tests against forbidden database "${testId.database}".`,
    );
  }

  if (!/(^|_)test($|_)/i.test(lowerDb)) {
    throw new Error(
      `DATABASE_SAFETY_ABORT: Test database name "${testId.database}" must clearly contain a "test" segment (e.g. *_test).`,
    );
  }

  if (testId.host.includes('rds.amazonaws.com') || /\bprod(uction)?\b/i.test(lowerDb)) {
    throw new Error(
      `DATABASE_SAFETY_ABORT: Refusing to run tests against a production-like host or database ("${testId.host}/${testId.database}").`,
    );
  }

  if (devUrl && devUrl.trim().length > 0) {
    try {
      const devId = parseSafeDbIdentity(devUrl);
      if (
        devId.host === testId.host &&
        devId.port === testId.port &&
        devId.database.toLowerCase() === lowerDb
      ) {
        throw new Error(
          `DATABASE_SAFETY_ABORT: TEST_DATABASE_URL points to the same database as DATABASE_URL ("${testId.database}").`,
        );
      }
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('DATABASE_SAFETY_ABORT:')) {
        throw err;
      }
    }
  }

  return testId;
}

export interface QueryRawCapable {
  $queryRawUnsafe: <T = unknown>(query: string) => Promise<T>;
}

/**
 * Runtime verification against the LIVE database connection immediately before
 * any destructive cleanup (deleteMany / truncate). Fails closed on mismatch.
 */
export async function assertConnectedToTestDatabase(
  client: QueryRawCapable,
  expectedDbName?: string,
): Promise<{ database: string; user: string }> {
  const rows = await client.$queryRawUnsafe<Array<{ db: string; usr: string }>>(
    'SELECT current_database() AS db, current_user AS usr',
  );
  const row = rows[0];
  if (!row || !row.db) {
    throw new Error('DATABASE_SAFETY_ABORT: Unable to verify current_database() at runtime.');
  }

  const lowerDb = row.db.toLowerCase();
  if (FORBIDDEN_DB_NAMES.has(lowerDb) || !/(^|_)test($|_)/i.test(lowerDb)) {
    throw new Error(
      `DATABASE_SAFETY_ABORT: Active connection is "${row.db}", NOT an authorized test database! Refusing destructive operation.`,
    );
  }

  if (expectedDbName && row.db !== expectedDbName) {
    throw new Error(
      `DATABASE_SAFETY_ABORT: Active database "${row.db}" does not match expected test database "${expectedDbName}".`,
    );
  }

  return { database: row.db, user: row.usr };
}
