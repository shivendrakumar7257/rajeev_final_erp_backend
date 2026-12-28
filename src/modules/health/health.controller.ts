import type { Request, Response } from 'express';
import { checkDatabaseReadiness } from '../../config/database.js';
import { sendError, sendSuccess } from '../../utils/response.js';

export function livenessHandler(_req: Request, res: Response): void {
  sendSuccess(res, 200, 'Service is alive', {
    status: 'ok',
    uptimeSeconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  });
}

export async function readinessHandler(_req: Request, res: Response): Promise<void> {
  const isReady = await checkDatabaseReadiness();
  if (!isReady) {
    sendError(res, 503, 'SERVICE_UNAVAILABLE', 'Database connectivity check failed');
    return;
  }

  sendSuccess(res, 200, 'Service is ready', {
    status: 'ready',
    database: 'connected',
    timestamp: new Date().toISOString(),
  });
}
