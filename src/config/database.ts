import fs from 'node:fs';
import pg from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { env } from './env.js';
import { logger } from './logger.js';

const { Pool } = pg;

function buildPoolConfig(): pg.PoolConfig {
  const url = new URL(env.DATABASE_URL);
  const sslMode = url.searchParams.get('sslmode')?.toLowerCase();

  const shouldUseSsl =
    env.IS_PRODUCTION ||
    sslMode === 'require' ||
    sslMode === 'verify-ca' ||
    sslMode === 'verify-full';

  const config: pg.PoolConfig = {
    connectionString: env.DATABASE_URL,
    max: env.DATABASE_POOL_MAX,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
    // Keep PostgreSQL sessions strictly in UTC
    options: '-c timezone=UTC',
  };

  if (shouldUseSsl) {
    const sslConfig: { rejectUnauthorized: boolean; ca?: string } = {
      rejectUnauthorized: env.IS_PRODUCTION ? true : env.DATABASE_SSL_REJECT_UNAUTHORIZED,
    };

    const caPath = env.DATABASE_SSL_CA_PATH || url.searchParams.get('sslrootcert') || undefined;
    if (caPath) {
      sslConfig.ca = fs.readFileSync(caPath, 'utf8');
    }

    config.ssl = sslConfig;
  }

  return config;
}

const globalForPrisma = globalThis as unknown as {
  pgPool?: pg.Pool;
  prisma?: PrismaClient;
};

export const pgPool: pg.Pool =
  globalForPrisma.pgPool ??
  (() => {
    const pool = new Pool(buildPoolConfig());
    pool.on('error', (err) => {
      logger.error({ err: { name: err.name, message: err.message } }, 'Unexpected PostgreSQL pool error');
    });
    return pool;
  })();

export const prisma: PrismaClient =
  globalForPrisma.prisma ??
  new PrismaClient({
    adapter: new PrismaPg(pgPool),
    log: env.IS_DEVELOPMENT ? ['warn', 'error'] : ['error'],
  });

if (!env.IS_PRODUCTION) {
  globalForPrisma.pgPool = pgPool;
  globalForPrisma.prisma = prisma;
}

export async function connectDatabase(): Promise<void> {
  await prisma.$connect();
  await prisma.$queryRaw`SELECT 1`;
  logger.info('PostgreSQL connection established');
}

export async function checkDatabaseReadiness(): Promise<boolean> {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return true;
  } catch (err) {
    logger.error(
      { err: err instanceof Error ? { name: err.name, message: err.message } : undefined },
      'Database readiness check failed',
    );
    return false;
  }
}

export async function disconnectDatabase(): Promise<void> {
  await prisma.$disconnect();
  await pgPool.end();
  logger.info('PostgreSQL connection closed');
}
