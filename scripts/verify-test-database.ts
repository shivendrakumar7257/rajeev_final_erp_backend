import dotenv from 'dotenv';
import pg from 'pg';
import { assertTestDatabaseUrl } from '../tests/helpers/test-db-guard.js';

dotenv.config({ quiet: true });

async function main(): Promise<void> {
  const devUrl = process.env.DATABASE_URL;
  const testUrl = process.env.TEST_DATABASE_URL;

  const testId = assertTestDatabaseUrl(testUrl, devUrl);

  const client = new pg.Client({
    connectionString: testUrl,
    options: '-c default_transaction_read_only=on -c timezone=UTC',
  });

  try {
    await client.connect();
    const res = await client.query<{
      db: string;
      usr: string;
      port: number;
      is_superuser: boolean;
    }>(
      `SELECT current_database() AS db,
              current_user AS usr,
              inet_server_port() AS port,
              (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS is_superuser`,
    );
    const info = res.rows[0];
    if (!info || info.db !== testId.database) {
      throw new Error(
        `DATABASE_SAFETY_ABORT: Connected DB "${info?.db ?? 'unknown'}" does not match expected "${testId.database}".`,
      );
    }

    const migRes = await client
      .query<{ cnt: number }>(
        'SELECT count(*)::int AS cnt FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL',
      )
      .catch(() => ({ rows: [{ cnt: 0 }] }));

    const result = {
      status: 'VERIFIED_ISOLATED_TEST_DB',
      host: testId.host,
      port: info.port || Number(testId.port),
      database: info.db,
      user: info.usr,
      isSuperuser: info.is_superuser,
      appliedMigrations: migRes.rows[0]?.cnt ?? 0,
      roleWarning: info.is_superuser
        ? 'NOTE: Test role is a PostgreSQL superuser; for strict least-privilege isolation, create a dedicated non-superuser role with access only to the test DB.'
        : null,
    };

    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } finally {
    await client.end().catch(() => {});
  }
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(`${message}\n`);
  process.exit(1);
});
