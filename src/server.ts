import type { Server } from 'node:http';
import { createApp } from './app.js';
import { connectDatabase, disconnectDatabase } from './config/database.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { realtimeService } from './modules/communication-management/realtime.service.js';

let server: Server | null = null;
let isShuttingDown = false;

async function shutdown(signal: string, exitCode = 0): Promise<void> {
  if (isShuttingDown) return;
  isShuttingDown = true;

  logger.info({ signal }, 'Graceful shutdown initiated');

  const forceExitTimer = setTimeout(() => {
    logger.error('Forced shutdown timeout reached; exiting immediately');
    process.exit(1);
  }, 15000);
  forceExitTimer.unref();

  try {
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server?.close((err) => {
          if (err) reject(err);
          else resolve();
        });
      });
      logger.info('HTTP server closed');
    }

    await realtimeService.close();
    await disconnectDatabase();
    clearTimeout(forceExitTimer);
    logger.info('Shutdown complete');
    process.exit(exitCode);
  } catch (err) {
    logger.error(
      { err: err instanceof Error ? { name: err.name, message: err.message } : undefined },
      'Error during graceful shutdown',
    );
    clearTimeout(forceExitTimer);
    process.exit(1);
  }
}

async function bootstrap(): Promise<void> {
  await connectDatabase();

  const app = createApp();
  server = app.listen(env.PORT, () => {
    logger.info(
      {
        port: env.PORT,
        env: env.NODE_ENV,
        apiPrefix: env.API_PREFIX,
        swaggerEnabled: env.SWAGGER_ENABLED,
        rateLimitStore: env.RATE_LIMIT_STORE,
      },
      `${env.APP_NAME} server started`,
    );
  });
  realtimeService.attach(server);

  server.on('error', (err) => {
    logger.fatal({ err: { name: err.name, message: err.message } }, 'HTTP server failed to start');
    void shutdown('SERVER_ERROR', 1);
  });
}

process.on('SIGINT', () => {
  void shutdown('SIGINT', 0);
});

process.on('SIGTERM', () => {
  void shutdown('SIGTERM', 0);
});

process.on('unhandledRejection', (reason) => {
  logger.fatal(
    { reason: reason instanceof Error ? { name: reason.name, message: reason.message } : String(reason) },
    'Unhandled promise rejection',
  );
  void shutdown('UNHANDLED_REJECTION', 1);
});

process.on('uncaughtException', (err) => {
  logger.fatal(
    { err: { name: err.name, message: err.message, stack: env.IS_PRODUCTION ? undefined : err.stack } },
    'Uncaught exception',
  );
  void shutdown('UNCAUGHT_EXCEPTION', 1);
});

void bootstrap().catch((err) => {
  logger.fatal(
    { err: err instanceof Error ? { name: err.name, message: err.message } : String(err) },
    'Application startup failed',
  );
  process.exit(1);
});
