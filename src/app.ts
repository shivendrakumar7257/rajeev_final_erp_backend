import express, { type Express } from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import { corsOptions } from './config/cors.js';
import { env } from './config/env.js';
import { logger, redactVerificationUrl } from './config/logger.js';
import { helmetOptions, REQUEST_BODY_LIMIT } from './config/security.js';
import { buildOpenApiSpec } from './docs/openapi.js';
import { errorHandlerMiddleware } from './middlewares/errorHandler.js';
import { notFoundMiddleware } from './middlewares/notFound.js';
import { createRateLimiters } from './middlewares/rateLimiter.js';
import { requestIdMiddleware } from './middlewares/requestId.js';
import { healthRouter } from './modules/health/health.routes.js';
import { doctorIntegrations } from './modules/doctor-management/integrations/doctor-integrations.registry.js';
import { patientDoctorAdapter } from './modules/patient-management/patient-integrations/patient-doctor.adapter.js';
import { appointmentDoctorAdapter } from './modules/appointment-management/appointment-doctor.adapter.js';
import { billingDoctorAdapter } from './modules/billing-management/billing-doctor.adapter.js';
import { labDoctorAdapter } from './modules/laboratory-management/lab-integrations/lab-doctor.adapter.js';
import { createApiRouter } from './routes/index.js';

export function createApp(): Express {
  const app = express();

  // Wire REAL Phase 17 Patient, Phase 19 Appointment, Phase 20 Billing, and Phase 22 Lab adapters
  // into Phase 16 Doctor Management. Pharmacy remains strictly fail-closed until implemented.
  doctorIntegrations.patient = patientDoctorAdapter;
  doctorIntegrations.appointment = appointmentDoctorAdapter;
  doctorIntegrations.billing = billingDoctorAdapter;
  doctorIntegrations.lab = labDoctorAdapter;

  // Disable Express fingerprinting header
  app.disable('x-powered-by');

  // Strict trust proxy configuration for Nginx deployments (never blindly true)
  app.set('trust proxy', env.TRUST_PROXY);

  // Request correlation ID first so logs, responses, and errors all carry it
  app.use(requestIdMiddleware);

  // Structured HTTP logging with sensitive header redaction
  app.use(
    pinoHttp({
      logger,
      genReqId: (_req, res) => (res.locals as { requestId?: string }).requestId ?? 'unknown',
      autoLogging: {
        ignore: (req) => req.url === '/health' || req.url === '/health/ready',
      },
      customProps: (_req, res) => ({
        requestId: (res.locals as { requestId?: string }).requestId,
      }),
      serializers: {
        req: (req: { method?: string; url?: string; remoteAddress?: string }) => ({
          method: req.method,
          url: redactVerificationUrl(req.url),
          remoteAddress: req.remoteAddress,
        }),
        res: (res: { statusCode?: number }) => ({
          statusCode: res.statusCode,
        }),
      },
    }),
  );

  // Security headers
  app.use(helmet(helmetOptions));

  // Strict CORS allowlist with credentials
  app.use(cors(corsOptions));

  // Request body parsing with strict size limits and rawBody preservation for webhook HMAC verification
  app.use(
    express.json({
      limit: REQUEST_BODY_LIMIT,
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: Buffer }).rawBody = Buffer.from(buf);
      },
    }),
  );
  app.use(express.urlencoded({ extended: false, limit: REQUEST_BODY_LIMIT }));
  app.use(cookieParser());

  // Health endpoints (outside API rate limiters so probes always respond)
  app.use('/health', healthRouter);

  // Swagger/OpenAPI documentation (disabled in production via env validation)
  if (env.SWAGGER_ENABLED) {
    const openApiSpec = buildOpenApiSpec();
    app.get('/api-docs.json', (_req, res) => {
      res.status(200).json(openApiSpec);
    });
    app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(openApiSpec, {
      customSiteTitle: `${env.APP_NAME} API Docs`,
    }));
  }

  // Rate limiters created once per app instance
  const rateLimiters = createRateLimiters();
  app.use(env.API_PREFIX, rateLimiters.globalLimiter);

  // Versioned API routes
  app.use(
    env.API_PREFIX,
    createApiRouter({
      loginLimiter: rateLimiters.loginLimiter,
      refreshLimiter: rateLimiters.refreshLimiter,
      changePasswordLimiter: rateLimiters.changePasswordLimiter,
    }),
  );

  // 404 and centralized error handling
  app.use(notFoundMiddleware);
  app.use(errorHandlerMiddleware);

  return app;
}
