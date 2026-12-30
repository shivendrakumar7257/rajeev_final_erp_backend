import { env } from '../config/env.js';
import { buildHrmsOpenApiPaths, buildHrmsOpenApiTags } from './hrms-openapi.js';
import {
  buildHrmsPhase8OpenApiPaths,
  buildHrmsPhase8OpenApiTags,
} from './hrms-phase8-openapi.js';
import {
  buildHrmsPhase9OpenApiPaths,
  buildHrmsPhase9OpenApiTags,
} from './hrms-phase9-openapi.js';
import {
  buildHrmsPhase10OpenApiPaths,
  buildHrmsPhase10OpenApiTags,
} from './hrms-phase10-openapi.js';
import {
  buildHrmsPhase11OpenApiPaths,
  buildHrmsPhase11OpenApiTags,
} from './hrms-phase11-openapi.js';
import {
  buildHrmsPhase12OpenApiPaths,
  buildHrmsPhase12OpenApiTags,
} from './hrms-phase12-openapi.js';
import {
  buildDoctorOpenApiPaths,
  buildDoctorOpenApiTags,
} from './doctor-openapi.js';
import {
  buildPatientOpenApiPaths,
  buildPatientOpenApiTags,
} from './patient-openapi.js';
import {
  buildClinicalPhasesOpenApiPaths,
  buildClinicalPhasesOpenApiTags,
} from './clinical-phases-openapi.js';
import {
  buildPhase22To23OpenApiPaths,
  buildPhase22To23OpenApiTags,
} from './phase22-23-openapi.js';
import {
  buildPhase24OpenApiPaths,
  buildPhase24OpenApiTags,
} from './phase24-openapi.js';

export function buildOpenApiSpec(): Record<string, unknown> {
  const apiPrefix = env.API_PREFIX;

  const successResponse = (description: string, dataSchema: Record<string, unknown>) => ({
    description,
    content: {
      'application/json': {
        schema: {
          type: 'object',
          required: ['success', 'message', 'data', 'requestId'],
          properties: {
            success: { type: 'boolean', enum: [true] },
            message: { type: 'string' },
            data: dataSchema,
            requestId: { type: 'string', format: 'uuid' },
          },
        },
      },
    },
  });

  const errorRef = (description: string, exampleCode: string, exampleMessage: string) => ({
    description,
    content: {
      'application/json': {
        schema: { $ref: '#/components/schemas/ErrorResponse' },
        example: {
          success: false,
          message: exampleMessage,
          code: exampleCode,
          requestId: '7f1a4d32-8c5e-4e92-a3d1-0f1b2c3d4e5f',
        },
      },
    },
  });

  const validationErrorResponse = {
    description: 'Request validation failed',
    content: {
      'application/json': {
        schema: { $ref: '#/components/schemas/ValidationErrorResponse' },
      },
    },
  };

  const rateLimitResponse = {
    description: 'Rate limit exceeded. Check Retry-After header.',
    headers: {
      'Retry-After': {
        schema: { type: 'integer' },
        description: 'Seconds to wait before retrying',
      },
    },
    content: {
      'application/json': {
        schema: { $ref: '#/components/schemas/ErrorResponse' },
        example: {
          success: false,
          message: 'Too many requests. Please try again later.',
          code: 'RATE_LIMIT_EXCEEDED',
          requestId: '7f1a4d32-8c5e-4e92-a3d1-0f1b2c3d4e5f',
        },
      },
    },
  };

  return {
    openapi: '3.0.3',
    info: {
      title: `${env.APP_NAME} API (Phases 1–12: Loans, Expenses, Bonus/Incentives & Statutory Compliance)`,
      version: env.APP_VERSION,
      description:
        'Centralized authentication, session management, profile, audit logging, and health foundation for Dr. Rajeev\'s Healthcare ERP.\n\n' +
        '### Authentication Model\n' +
        '- **Access Token**: Short-lived JWT (default 15m) sent via `Authorization: Bearer <token>`.\n' +
        '- **Refresh Token**: Cryptographically random opaque token stored in an `HttpOnly` cookie (`' +
        env.COOKIE_NAME +
        '`), rotated on every refresh with replay detection. Never returned in JSON responses.\n' +
        '- **CSRF Protection**: Browser state-changing requests to cookie-authenticated endpoints enforce strict `Origin`/`Referer` validation and double-submit token checking via `' +
        env.CSRF_COOKIE_NAME +
        '` cookie / `' +
        env.CSRF_HEADER_NAME +
        '` header.\n\n' +
        '### Note\n' +
        'Super Admin initialization is exclusively via the interactive CLI (`npm run bootstrap:super-admin`). No public signup API exists.',
    },
    servers: [
      {
        url: `http://localhost:${env.PORT}`,
        description: 'Local Development Server',
      },
    ],
    tags: [
      { name: 'Health', description: 'Liveness and database readiness probes' },
      { name: 'Authentication', description: 'Login, token rotation, logout, and password change' },
      { name: 'Profile', description: 'Authenticated user profile endpoints' },
      { name: 'Sessions', description: 'Active session management and revocation' },
      { name: 'Login History', description: 'Paginated authentication attempt history' },
      {
        name: 'Branch Management',
        description:
          'Dynamic branch CRUD, image and certification uploads, status management, soft delete/restore, and authenticated private file delivery (Super Admin only)',
      },
      {
        name: 'Module Management',
        description:
          'Dynamic organization-level ERP module registration and listing (Super Admin only)',
      },
      {
        name: 'Admin Management',
        description:
          'Super Admin controlled Admin creation, profile management, status activation/deactivation, listing, and authenticated private document streaming',
      },
      {
        name: 'Admin Onboarding',
        description:
          'Temporary credential onboarding, restricted first-login password change, and invitation resend workflows',
      },
      {
        name: 'Admin Access Management',
        description:
          'Super Admin controlled branch and dynamic ERP module permission assignments for Admins',
      },
      {
        name: 'My Access',
        description:
          'Authenticated user effective access matrix for dynamic menu and dashboard rendering',
      },
      {
        name: 'Employee Management',
        description:
          'Centralized employee creation, scoped directory listing, profile viewing/updating, status control, and protected photo/document streaming',
      },
      {
        name: 'Employee Assignments',
        description:
          'Dynamic branch and ERP module assignments with HEAD/EMPLOYEE structural roles and Read/Write permissions',
      },
      {
        name: 'Employee Onboarding',
        description:
          'Employee email onboarding invitation resend and shared temporary credential first-login flow',
      },
      ...buildHrmsOpenApiTags(),
      ...buildHrmsPhase8OpenApiTags(),
      ...buildHrmsPhase9OpenApiTags(),
      ...buildHrmsPhase10OpenApiTags(),
      ...buildHrmsPhase11OpenApiTags(),
      ...buildHrmsPhase12OpenApiTags(),
      ...buildDoctorOpenApiTags(),
      ...buildPatientOpenApiTags(),
      ...buildClinicalPhasesOpenApiTags(),
      ...buildPhase22To23OpenApiTags(),
      ...buildPhase24OpenApiTags(),
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'JWT access token returned by POST /auth/login or POST /auth/refresh',
        },
        patientPortalBearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'Separate Patient Portal JWT access token (audience: rajeev-erp-patient-portal)',
        },
        refreshCookie: {
          type: 'apiKey',
          in: 'cookie',
          name: env.COOKIE_NAME,
          description: 'HttpOnly opaque refresh token cookie set by POST /auth/login and rotated by POST /auth/refresh',
        },
      },
      schemas: {
        ErrorResponse: {
          type: 'object',
          required: ['success', 'message', 'code', 'requestId'],
          properties: {
            success: { type: 'boolean', enum: [false] },
            message: { type: 'string' },
            code: { type: 'string' },
            requestId: { type: 'string' },
          },
        },
        ValidationErrorResponse: {
          type: 'object',
          required: ['success', 'message', 'code', 'errors', 'requestId'],
          properties: {
            success: { type: 'boolean', enum: [false] },
            message: { type: 'string', example: 'Validation failed' },
            code: { type: 'string', example: 'VALIDATION_ERROR' },
            errors: {
              type: 'array',
              items: {
                type: 'object',
                required: ['field', 'message'],
                properties: {
                  field: { type: 'string', example: 'identifier' },
                  message: { type: 'string', example: 'Identifier is required' },
                },
              },
            },
            requestId: { type: 'string' },
          },
        },
        SafeUser: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            organizationId: { type: 'string', format: 'uuid' },
            fullName: { type: 'string', example: 'Dr. Rajeev Kumar' },
            email: { type: 'string', format: 'email', example: 'admin@example.com' },
            mobile: { type: 'string', nullable: true, example: '+919876543210' },
            isSuperAdmin: { type: 'boolean', example: true },
            isActive: { type: 'boolean', example: true },
            mustChangePassword: { type: 'boolean', example: false },
            lastLoginAt: { type: 'string', format: 'date-time', nullable: true },
            passwordChangedAt: { type: 'string', format: 'date-time', nullable: true },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
        },
        SafeOrganization: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            name: { type: 'string', example: 'Example Healthcare Clinic' },
            legalName: { type: 'string', nullable: true },
            email: { type: 'string', format: 'email' },
            phone: { type: 'string' },
            address: { type: 'string' },
            city: { type: 'string' },
            state: { type: 'string' },
            country: { type: 'string' },
            postalCode: { type: 'string' },
            gstNumber: { type: 'string', nullable: true },
            timezone: { type: 'string', example: 'Asia/Kolkata' },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
        },
        SessionSummary: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            deviceName: { type: 'string', nullable: true, example: 'Chrome on Windows' },
            ipAddress: { type: 'string', nullable: true, example: '127.0.0.1' },
            userAgent: { type: 'string', nullable: true },
            createdAt: { type: 'string', format: 'date-time' },
            lastUsedAt: { type: 'string', format: 'date-time' },
            expiresAt: { type: 'string', format: 'date-time' },
            isCurrent: { type: 'boolean', example: true },
          },
        },
        LoginHistoryItem: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            attemptedIdentifier: { type: 'string', example: 'ad***@example.com' },
            ipAddress: { type: 'string', nullable: true },
            userAgent: { type: 'string', nullable: true },
            status: { type: 'string', enum: ['SUCCESS', 'FAILED', 'LOCKED', 'DISABLED'] },
            failureReason: { type: 'string', nullable: true },
            createdAt: { type: 'string', format: 'date-time' },
          },
        },
        BranchCertification: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            originalFileName: { type: 'string', example: 'clinic-registration.pdf' },
            mimeType: {
              type: 'string',
              enum: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
              example: 'application/pdf',
            },
            fileSize: { type: 'integer', example: 245760 },
            url: {
              type: 'string',
              example: `${apiPrefix}/branches/550e8400-e29b-41d4-a716-446655440000/certifications/660e8400-e29b-41d4-a716-446655440001/download`,
            },
            createdAt: { type: 'string', format: 'date-time' },
          },
        },
        BranchCreateData: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            branchCode: { type: 'string', example: 'BR-0001' },
            branchName: { type: 'string', example: 'Ranchi Main Branch' },
            branchAddress: {
              type: 'string',
              example: 'Elixir Tower, Sethia Compound, Opp. Ranchi Club, Ranchi, Jharkhand 834001',
            },
            branchMobile: { type: 'string', example: '+919876543210' },
            branchEmail: { type: 'string', format: 'email', example: 'ranchi@example.com' },
            branchImage: {
              type: 'object',
              properties: {
                url: {
                  type: 'string',
                  example: `${apiPrefix}/branches/550e8400-e29b-41d4-a716-446655440000/image`,
                },
              },
            },
            certifications: {
              type: 'array',
              items: { $ref: '#/components/schemas/BranchCertification' },
            },
            isActive: { type: 'boolean', example: true },
            createdAt: { type: 'string', format: 'date-time' },
          },
        },
        BranchListItem: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            branchCode: { type: 'string', example: 'BR-0001' },
            branchName: { type: 'string', example: 'Ranchi Main Branch' },
            branchAddress: { type: 'string' },
            branchMobile: { type: 'string', example: '+919876543210' },
            branchEmail: { type: 'string', format: 'email', example: 'ranchi@example.com' },
            branchImage: {
              type: 'object',
              properties: {
                url: { type: 'string' },
              },
            },
            certificationCount: { type: 'integer', example: 2 },
            isActive: { type: 'boolean', example: true },
            deletedAt: { type: 'string', format: 'date-time', nullable: true },
            createdAt: { type: 'string', format: 'date-time' },
          },
        },
        BranchDetail: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            branchCode: { type: 'string', example: 'BR-0001' },
            branchName: { type: 'string', example: 'Ranchi Main Branch' },
            branchAddress: { type: 'string' },
            branchMobile: { type: 'string', example: '+919876543210' },
            branchEmail: { type: 'string', format: 'email', example: 'ranchi@example.com' },
            branchImage: {
              type: 'object',
              properties: {
                url: { type: 'string' },
                mimeType: { type: 'string', example: 'image/webp' },
                size: { type: 'integer', example: 102400 },
              },
            },
            certifications: {
              type: 'array',
              items: { $ref: '#/components/schemas/BranchCertification' },
            },
            isActive: { type: 'boolean', example: true },
            deletedAt: { type: 'string', format: 'date-time', nullable: true },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
        },
        BranchSummary: {
          type: 'object',
          properties: {
            totalBranches: { type: 'integer', example: 6 },
            activeBranches: { type: 'integer', example: 5 },
            inactiveBranches: { type: 'integer', example: 1 },
            deletedBranches: { type: 'integer', example: 0 },
          },
        },
        CreateErpModuleRequest: {
          type: 'object',
          additionalProperties: false,
          required: ['moduleName'],
          properties: {
            moduleName: {
              type: 'string',
              minLength: 2,
              maxLength: 100,
              example: 'Doctor Management',
              description:
                'Dynamic module name (trimmed, consecutive whitespace collapsed, unique case-insensitively per organization).',
            },
          },
        },
        ErpModule: {
          type: 'object',
          required: ['id', 'moduleName', 'createdAt'],
          properties: {
            id: { type: 'string', format: 'uuid' },
            moduleName: { type: 'string', example: 'Doctor Management' },
            createdAt: { type: 'string', format: 'date-time' },
          },
        },
        ErpModuleListResponseData: {
          type: 'object',
          required: ['totalModules', 'modules'],
          properties: {
            totalModules: { type: 'integer', example: 3 },
            modules: {
              type: 'array',
              items: { $ref: '#/components/schemas/ErpModule' },
            },
          },
        },
        AdminSummary: {
          type: 'object',
          properties: {
            totalAdmins: { type: 'integer', example: 5 },
            activeAdmins: { type: 'integer', example: 4 },
            inactiveAdmins: { type: 'integer', example: 1 },
            pendingOnboarding: { type: 'integer', example: 2 },
            completedOnboarding: { type: 'integer', example: 3 },
            failedInvitationEmails: { type: 'integer', example: 0 },
          },
        },
        AdminInvitationSummary: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            expiresAt: { type: 'string', format: 'date-time' },
            consumedAt: { type: 'string', format: 'date-time', nullable: true },
            revokedAt: { type: 'string', format: 'date-time', nullable: true },
            emailDeliveryStatus: { type: 'string', enum: ['PENDING', 'ACCEPTED', 'FAILED'] },
            emailSentAt: { type: 'string', format: 'date-time', nullable: true },
            deliveryAttempts: { type: 'integer', example: 1 },
            sanitizedFailureReason: { type: 'string', nullable: true },
            createdAt: { type: 'string', format: 'date-time' },
          },
        },
        AdminCreateResponse: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            adminCode: { type: 'string', example: 'ADM-0001' },
            fullName: { type: 'string', example: 'Amit Kumar' },
            email: { type: 'string', format: 'email', example: 'amit@example.com' },
            mobile: { type: 'string', example: '+919876543210' },
            secondaryMobile: { type: 'string', example: '+919876543211' },
            aadhaarNumber: { type: 'string', example: 'XXXX XXXX 1234' },
            isActive: { type: 'boolean', example: true },
            mustChangePassword: { type: 'boolean', example: true },
            onboardingStatus: { type: 'string', enum: ['PENDING', 'COMPLETED'] },
            emailDeliveryStatus: { type: 'string', enum: ['PENDING', 'ACCEPTED', 'FAILED'] },
            joiningDate: { type: 'string', format: 'date', example: '2026-12-29' },
            profilePhotoUrl: { type: 'string', example: '/api/v1/admins/{id}/photo' },
            aadhaarDocumentUrl: { type: 'string', example: '/api/v1/admins/{id}/aadhaar' },
            createdAt: { type: 'string', format: 'date-time' },
          },
        },
        AdminListItem: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            adminCode: { type: 'string', example: 'ADM-0001' },
            fullName: { type: 'string', example: 'Amit Kumar' },
            email: { type: 'string', format: 'email', example: 'amit@example.com' },
            mobile: { type: 'string', example: '+919876543210' },
            profilePhotoUrl: { type: 'string', example: '/api/v1/admins/{id}/photo' },
            joiningDate: { type: 'string', format: 'date', example: '2026-12-29' },
            isActive: { type: 'boolean', example: true },
            onboardingStatus: { type: 'string', enum: ['PENDING', 'COMPLETED'] },
            emailDeliveryStatus: { type: 'string', enum: ['PENDING', 'ACCEPTED', 'FAILED'] },
            lastLoginAt: { type: 'string', format: 'date-time', nullable: true },
            createdAt: { type: 'string', format: 'date-time' },
          },
        },
        AdminDetail: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            userId: { type: 'string', format: 'uuid' },
            adminCode: { type: 'string', example: 'ADM-0001' },
            fullName: { type: 'string', example: 'Amit Kumar' },
            email: { type: 'string', format: 'email', example: 'amit@example.com' },
            mobile: { type: 'string', example: '+919876543210' },
            secondaryMobile: { type: 'string', example: '+919876543211' },
            address: { type: 'string', example: '123 Main Road, Ranchi, Jharkhand 834001' },
            aadhaarNumber: { type: 'string', example: 'XXXX XXXX 1234' },
            aadhaarDocumentUrl: { type: 'string', example: '/api/v1/admins/{id}/aadhaar' },
            aadhaarDocumentMimeType: { type: 'string', example: 'application/pdf' },
            aadhaarDocumentSize: { type: 'integer', example: 245760 },
            profilePhotoUrl: { type: 'string', example: '/api/v1/admins/{id}/photo' },
            joiningDate: { type: 'string', format: 'date', example: '2026-12-29' },
            isActive: { type: 'boolean', example: true },
            mustChangePassword: { type: 'boolean', example: true },
            onboardingStatus: { type: 'string', enum: ['PENDING', 'COMPLETED'] },
            onboardingCompletedAt: { type: 'string', format: 'date-time', nullable: true },
            emailDeliveryStatus: { type: 'string', enum: ['PENDING', 'ACCEPTED', 'FAILED'] },
            lastLoginAt: { type: 'string', format: 'date-time', nullable: true },
            latestInvitation: {
              allOf: [{ $ref: '#/components/schemas/AdminInvitationSummary' }],
              nullable: true,
            },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
        },
        FirstLoginRequiredResponse: {
          type: 'object',
          properties: {
            mustChangePassword: { type: 'boolean', enum: [true] },
            nextAction: { type: 'string', enum: ['CHANGE_PASSWORD'] },
            passwordChangeToken: {
              type: 'string',
              description: 'Single-use restricted token valid only for POST /auth/first-login/change-password',
            },
            expiresIn: { type: 'integer', example: 600 },
          },
        },
        FirstLoginChangedResponse: {
          type: 'object',
          properties: {
            mustChangePassword: { type: 'boolean', enum: [false] },
            nextAction: { type: 'string', enum: ['LOGIN'] },
          },
        },
      },
    },
    paths: {
      '/health': {
        get: {
          tags: ['Health'],
          summary: 'Application liveness check',
          responses: {
            '200': successResponse('Application is alive', {
              type: 'object',
              properties: {
                status: { type: 'string', example: 'ok' },
                uptimeSeconds: { type: 'integer', example: 42 },
                timestamp: { type: 'string', format: 'date-time' },
              },
            }),
          },
        },
      },
      '/health/ready': {
        get: {
          tags: ['Health'],
          summary: 'Application readiness check (verifies PostgreSQL connectivity)',
          responses: {
            '200': successResponse('Application and database are ready', {
              type: 'object',
              properties: {
                status: { type: 'string', example: 'ready' },
                database: { type: 'string', example: 'connected' },
                timestamp: { type: 'string', format: 'date-time' },
              },
            }),
            '503': errorRef('Database unavailable', 'SERVICE_UNAVAILABLE', 'Database connectivity check failed'),
          },
        },
      },
      [`${apiPrefix}/auth/login`]: {
        post: {
          tags: ['Authentication'],
          summary: 'Login with email or mobile number',
          description:
            'Authenticates the user with Argon2id password verification, creates a new session, returns a short-lived JWT access token, and sets the opaque refresh token inside an HttpOnly cookie (plus a readable CSRF cookie).',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['identifier', 'password'],
                  additionalProperties: false,
                  properties: {
                    identifier: {
                      type: 'string',
                      description: 'Registered email address or mobile number',
                      example: 'admin@example.com',
                    },
                    password: {
                      type: 'string',
                      format: 'password',
                      example: 'your-secure-passphrase-here',
                    },
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description:
                'Returns normal JWT/session response for onboarded accounts, OR restricted first-login password-change challenge for accounts with mustChangePassword=true (no session, access token, or refresh cookie issued).',
              content: {
                'application/json': {
                  schema: {
                    oneOf: [
                      {
                        type: 'object',
                        required: ['success', 'message', 'data', 'requestId'],
                        properties: {
                          success: { type: 'boolean', enum: [true] },
                          message: { type: 'string', example: 'Login successful' },
                          data: {
                            type: 'object',
                            properties: {
                              accessToken: { type: 'string' },
                              tokenType: { type: 'string', enum: ['Bearer'] },
                              expiresIn: { type: 'integer', example: 900 },
                              sessionId: { type: 'string', format: 'uuid' },
                              user: { $ref: '#/components/schemas/SafeUser' },
                              organization: { $ref: '#/components/schemas/SafeOrganization' },
                            },
                          },
                          requestId: { type: 'string', format: 'uuid' },
                        },
                      },
                      {
                        type: 'object',
                        required: ['success', 'message', 'data', 'requestId'],
                        properties: {
                          success: { type: 'boolean', enum: [true] },
                          message: { type: 'string', example: 'Password change required' },
                          data: { $ref: '#/components/schemas/FirstLoginRequiredResponse' },
                          requestId: { type: 'string', format: 'uuid' },
                        },
                      },
                    ],
                  },
                },
              },
              headers: {
                'Set-Cookie': {
                  schema: { type: 'string' },
                  description: `Normal login sets HttpOnly ${env.COOKIE_NAME} refresh cookie and ${env.CSRF_COOKIE_NAME} CSRF cookie. Temporary first-login clears cookies and sets none.`,
                },
              },
            },
            '401': errorRef('Invalid credentials, disabled account, or temporarily locked account', 'INVALID_CREDENTIALS', 'Invalid credentials'),
            '403': errorRef('Origin denied by CORS/CSRF policy', 'CSRF_ORIGIN_DENIED', 'Request origin is not permitted'),
            '422': validationErrorResponse,
            '429': rateLimitResponse,
          },
        },
      },
      [`${apiPrefix}/auth/first-login/change-password`]: {
        post: {
          tags: ['Admin Onboarding'],
          summary: 'Complete mandatory first-login password change',
          description:
            'Accepts the short-lived, single-use restricted passwordChangeToken issued by POST /auth/login when mustChangePassword=true. Rejects normal JWT access tokens. Does not auto-login; user must sign in again with the new password.',
          security: [{ bearerAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['password', 'confirmPassword'],
                  additionalProperties: false,
                  properties: {
                    password: {
                      type: 'string',
                      format: 'password',
                      minLength: 15,
                      maxLength: 128,
                    },
                    confirmPassword: {
                      type: 'string',
                      format: 'password',
                      minLength: 15,
                      maxLength: 128,
                    },
                  },
                },
              },
            },
          },
          responses: {
            '200': successResponse(
              'Password changed successfully. Please log in again.',
              { $ref: '#/components/schemas/FirstLoginChangedResponse' },
            ),
            '401': errorRef(
              'Missing, invalid, expired, or already-used restricted password change token',
              'INVALID_PASSWORD_CHANGE_TOKEN',
              'Invalid or expired password change token',
            ),
            '422': validationErrorResponse,
            '429': rateLimitResponse,
          },
        },
      },
      [`${apiPrefix}/auth/refresh`]: {
        post: {
          tags: ['Authentication'],
          summary: 'Rotate refresh token and issue a new access token',
          description:
            'Reads the opaque refresh token from the HttpOnly cookie, verifies it atomically, rotates it, and issues a new access token. Reusing a previously rotated token revokes the entire session.',
          security: [{ refreshCookie: [] }],
          parameters: [
            {
              in: 'header',
              name: env.CSRF_HEADER_NAME,
              required: false,
              schema: { type: 'string' },
              description: `Required for browser requests (must match the ${env.CSRF_COOKIE_NAME} cookie value).`,
            },
          ],
          responses: {
            '200': successResponse('Token refreshed successfully', {
              type: 'object',
              properties: {
                accessToken: { type: 'string' },
                tokenType: { type: 'string', enum: ['Bearer'] },
                expiresIn: { type: 'integer', example: 900 },
                sessionId: { type: 'string', format: 'uuid' },
              },
            }),
            '401': errorRef('Missing, invalid, expired, or reused refresh token', 'INVALID_REFRESH_TOKEN', 'Invalid or expired refresh token'),
            '403': errorRef('CSRF validation failed', 'CSRF_TOKEN_INVALID', 'Invalid or missing CSRF token'),
            '429': rateLimitResponse,
          },
        },
      },
      [`${apiPrefix}/auth/logout`]: {
        post: {
          tags: ['Authentication'],
          summary: 'Logout current session',
          description:
            'Revokes the current session and its refresh tokens using either a valid Bearer access token or a valid refresh cookie (supports logout even after access token expiry). Safe to call repeatedly.',
          parameters: [
            {
              in: 'header',
              name: env.CSRF_HEADER_NAME,
              required: false,
              schema: { type: 'string' },
              description: `Required for browser requests with a refresh cookie (must match ${env.CSRF_COOKIE_NAME}).`,
            },
          ],
          responses: {
            '200': successResponse('Logged out successfully', {
              type: 'object',
              properties: { loggedOut: { type: 'boolean', example: true } },
            }),
            '403': errorRef('CSRF validation failed', 'CSRF_TOKEN_INVALID', 'Invalid or missing CSRF token'),
          },
        },
      },
      [`${apiPrefix}/auth/logout-all`]: {
        post: {
          tags: ['Authentication'],
          summary: 'Logout from all active devices',
          security: [{ bearerAuth: [] }],
          responses: {
            '200': successResponse('Logged out from all devices successfully', {
              type: 'object',
              properties: { revokedSessions: { type: 'integer', example: 3 } },
            }),
            '401': errorRef('Authentication required', 'UNAUTHORIZED', 'Authentication required'),
          },
        },
      },
      [`${apiPrefix}/auth/change-password`]: {
        patch: {
          tags: ['Authentication'],
          summary: 'Change current user password',
          description:
            'Verifies the current password, updates the password hash with Argon2id, revokes all active sessions (including the current session), clears auth cookies, and requires a fresh login.',
          security: [{ bearerAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['currentPassword', 'newPassword', 'confirmPassword'],
                  additionalProperties: false,
                  properties: {
                    currentPassword: { type: 'string', format: 'password' },
                    newPassword: { type: 'string', format: 'password', minLength: 15, maxLength: 128 },
                    confirmPassword: { type: 'string', format: 'password', minLength: 15, maxLength: 128 },
                  },
                },
              },
            },
          },
          responses: {
            '200': successResponse('Password changed successfully. Please log in again.', {
              type: 'object',
              properties: {
                passwordChanged: { type: 'boolean', example: true },
                revokedSessions: { type: 'integer', example: 2 },
              },
            }),
            '401': errorRef('Unauthorized or incorrect current password', 'INVALID_CURRENT_PASSWORD', 'Current password is incorrect'),
            '422': validationErrorResponse,
            '429': rateLimitResponse,
          },
        },
      },
      [`${apiPrefix}/auth/me`]: {
        get: {
          tags: ['Profile'],
          summary: 'Get authenticated user profile and organization',
          security: [{ bearerAuth: [] }],
          responses: {
            '200': successResponse('Profile fetched successfully', {
              type: 'object',
              properties: {
                user: { $ref: '#/components/schemas/SafeUser' },
                organization: { $ref: '#/components/schemas/SafeOrganization' },
                isSuperAdmin: { type: 'boolean', example: true },
                sessionId: { type: 'string', format: 'uuid' },
              },
            }),
            '401': errorRef('Authentication required', 'UNAUTHORIZED', 'Authentication required'),
          },
        },
        patch: {
          tags: ['Profile'],
          summary: 'Update authenticated user profile (fullName only)',
          description:
            'Only `fullName` may be updated. Any unknown or protected field (`isSuperAdmin`, `isActive`, `email`, `mobile`, `organizationId`, `passwordHash`, etc.) is rejected with HTTP 422.',
          security: [{ bearerAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['fullName'],
                  additionalProperties: false,
                  properties: {
                    fullName: { type: 'string', minLength: 2, maxLength: 120, example: 'Dr. Rajeev Kumar' },
                  },
                },
              },
            },
          },
          responses: {
            '200': successResponse('Profile updated successfully', {
              type: 'object',
              properties: {
                user: { $ref: '#/components/schemas/SafeUser' },
              },
            }),
            '401': errorRef('Authentication required', 'UNAUTHORIZED', 'Authentication required'),
            '422': validationErrorResponse,
          },
        },
      },
      [`${apiPrefix}/auth/sessions`]: {
        get: {
          tags: ['Sessions'],
          summary: 'List active sessions for the authenticated user',
          security: [{ bearerAuth: [] }],
          responses: {
            '200': successResponse('Active sessions fetched successfully', {
              type: 'object',
              properties: {
                sessions: {
                  type: 'array',
                  items: { $ref: '#/components/schemas/SessionSummary' },
                },
              },
            }),
            '401': errorRef('Authentication required', 'UNAUTHORIZED', 'Authentication required'),
          },
        },
      },
      [`${apiPrefix}/auth/sessions/{sessionId}`]: {
        delete: {
          tags: ['Sessions'],
          summary: 'Revoke a specific active session owned by the authenticated user',
          security: [{ bearerAuth: [] }],
          parameters: [
            {
              in: 'path',
              name: 'sessionId',
              required: true,
              schema: { type: 'string', format: 'uuid' },
            },
          ],
          responses: {
            '200': successResponse('Session revoked successfully', {
              type: 'object',
              properties: {
                sessionId: { type: 'string', format: 'uuid' },
                revoked: { type: 'boolean', example: true },
                wasCurrent: { type: 'boolean', example: false },
              },
            }),
            '401': errorRef('Authentication required', 'UNAUTHORIZED', 'Authentication required'),
            '404': errorRef('Session not found or not owned by user', 'SESSION_NOT_FOUND', 'Session not found'),
            '422': validationErrorResponse,
          },
        },
      },
      [`${apiPrefix}/auth/login-history`]: {
        get: {
          tags: ['Login History'],
          summary: 'Get paginated login history for the authenticated user',
          security: [{ bearerAuth: [] }],
          parameters: [
            { in: 'query', name: 'page', schema: { type: 'integer', minimum: 1, default: 1 } },
            { in: 'query', name: 'limit', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
            {
              in: 'query',
              name: 'status',
              schema: { type: 'string', enum: ['SUCCESS', 'FAILED', 'LOCKED', 'DISABLED'] },
            },
            { in: 'query', name: 'dateFrom', schema: { type: 'string', format: 'date-time' } },
            { in: 'query', name: 'dateTo', schema: { type: 'string', format: 'date-time' } },
          ],
          responses: {
            '200': successResponse('Login history fetched successfully', {
              type: 'object',
              properties: {
                items: {
                  type: 'array',
                  items: { $ref: '#/components/schemas/LoginHistoryItem' },
                },
                pagination: {
                  type: 'object',
                  properties: {
                    page: { type: 'integer', example: 1 },
                    limit: { type: 'integer', example: 20 },
                    total: { type: 'integer', example: 5 },
                    totalPages: { type: 'integer', example: 1 },
                    hasNext: { type: 'boolean', example: false },
                    hasPrev: { type: 'boolean', example: false },
                  },
                },
              },
            }),
            '401': errorRef('Authentication required', 'UNAUTHORIZED', 'Authentication required'),
            '422': validationErrorResponse,
          },
        },
      },
      [`${apiPrefix}/branches`]: {
        post: {
          tags: ['Branch Management'],
          summary: 'Create a new branch',
          description:
            `Creates a new branch under the authenticated Super Admin's organization with an auto-generated unique branch code (e.g. BR-0001). ` +
            `Accepts multipart/form-data with a required branchImage (JPG/JPEG/PNG/WEBP, max ${env.BRANCH_IMAGE_MAX_SIZE_MB} MB, converted to WebP up to 1920px wide) ` +
            `and optional certifications (repeated form-data key, max ${env.BRANCH_CERTIFICATION_MAX_COUNT} files, PDF/JPG/JPEG/PNG/WEBP, max ${env.BRANCH_CERTIFICATION_MAX_SIZE_MB} MB each).`,
          security: [{ bearerAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'multipart/form-data': {
                schema: {
                  type: 'object',
                  required: [
                    'branchName',
                    'branchAddress',
                    'branchMobile',
                    'branchEmail',
                    'branchImage',
                  ],
                  properties: {
                    branchName: {
                      type: 'string',
                      minLength: 2,
                      maxLength: 150,
                      example: 'Ranchi Main Branch',
                    },
                    branchAddress: {
                      type: 'string',
                      minLength: 10,
                      maxLength: 1000,
                      example: 'Elixir Tower, Sethia Compound, Opp. Ranchi Club, Ranchi, Jharkhand 834001',
                    },
                    branchMobile: {
                      type: 'string',
                      description: 'Indian mobile number (10-digit or +91 format), stored as E.164',
                      example: '9876543210',
                    },
                    branchEmail: {
                      type: 'string',
                      format: 'email',
                      example: 'ranchi@example.com',
                    },
                    branchImage: {
                      type: 'string',
                      format: 'binary',
                      description: `Required single branch image (JPG, JPEG, PNG, WEBP; max ${env.BRANCH_IMAGE_MAX_SIZE_MB} MB)`,
                    },
                    certifications: {
                      type: 'array',
                      maxItems: env.BRANCH_CERTIFICATION_MAX_COUNT,
                      description: `Optional multiple certification documents (repeat field name "certifications"; PDF, JPG, JPEG, PNG, WEBP; max ${env.BRANCH_CERTIFICATION_MAX_SIZE_MB} MB each, max ${env.BRANCH_CERTIFICATION_MAX_COUNT} files)`,
                      items: {
                        type: 'string',
                        format: 'binary',
                      },
                    },
                  },
                },
              },
            },
          },
          responses: {
            '201': successResponse('Branch created successfully', {
              $ref: '#/components/schemas/BranchCreateData',
            }),
            '401': errorRef('Authentication required', 'UNAUTHORIZED', 'Authentication required'),
            '403': errorRef('Super Admin privileges required', 'FORBIDDEN', 'Super Admin privileges required'),
            '409': errorRef('Duplicate branch name in organization', 'BRANCH_NAME_EXISTS', 'A branch with this name already exists in this organization'),
            '413': errorRef('File exceeds maximum allowed size', 'FILE_TOO_LARGE', 'Uploaded file exceeds the maximum allowed size limit'),
            '422': validationErrorResponse,
          },
        },
        get: {
          tags: ['Branch Management'],
          summary: 'List branches with pagination, search, filtering, and summary',
          description:
            'Returns branches belonging to the authenticated organization. Default excludes soft-deleted branches. Summary counts are calculated across the entire organization independently of pagination.',
          security: [{ bearerAuth: [] }],
          parameters: [
            { in: 'query', name: 'page', schema: { type: 'integer', minimum: 1, default: 1 } },
            { in: 'query', name: 'limit', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
            {
              in: 'query',
              name: 'search',
              description: 'Search across branchName, branchCode, branchAddress, branchMobile, and branchEmail',
              schema: { type: 'string', maxLength: 150 },
            },
            {
              in: 'query',
              name: 'status',
              description: 'Filter by status (default returns active and inactive, excluding deleted)',
              schema: { type: 'string', enum: ['active', 'inactive', 'deleted', 'all'] },
            },
            {
              in: 'query',
              name: 'sortBy',
              schema: {
                type: 'string',
                enum: ['createdAt', 'updatedAt', 'branchName', 'branchCode', 'isActive'],
                default: 'createdAt',
              },
            },
            {
              in: 'query',
              name: 'sortOrder',
              schema: { type: 'string', enum: ['asc', 'desc'], default: 'desc' },
            },
          ],
          responses: {
            '200': successResponse('Branches fetched successfully', {
              type: 'object',
              properties: {
                branches: {
                  type: 'array',
                  items: { $ref: '#/components/schemas/BranchListItem' },
                },
                pagination: {
                  type: 'object',
                  properties: {
                    page: { type: 'integer', example: 1 },
                    limit: { type: 'integer', example: 20 },
                    totalRecords: { type: 'integer', example: 6 },
                    totalPages: { type: 'integer', example: 1 },
                  },
                },
                summary: { $ref: '#/components/schemas/BranchSummary' },
              },
            }),
            '401': errorRef('Authentication required', 'UNAUTHORIZED', 'Authentication required'),
            '403': errorRef('Super Admin privileges required', 'FORBIDDEN', 'Super Admin privileges required'),
            '422': validationErrorResponse,
          },
        },
      },
      [`${apiPrefix}/branches/{id}`]: {
        get: {
          tags: ['Branch Management'],
          summary: 'Get individual branch details',
          security: [{ bearerAuth: [] }],
          parameters: [
            {
              in: 'path',
              name: 'id',
              required: true,
              schema: { type: 'string', format: 'uuid' },
            },
          ],
          responses: {
            '200': successResponse('Branch fetched successfully', {
              $ref: '#/components/schemas/BranchDetail',
            }),
            '401': errorRef('Authentication required', 'UNAUTHORIZED', 'Authentication required'),
            '403': errorRef('Super Admin privileges required', 'FORBIDDEN', 'Super Admin privileges required'),
            '404': errorRef('Branch not found', 'BRANCH_NOT_FOUND', 'Branch not found'),
            '422': validationErrorResponse,
          },
        },
        patch: {
          tags: ['Branch Management'],
          summary: 'Partially update branch details, replace image, or append certifications',
          description:
            `All fields are optional, but at least one field or file must be provided. Omitted fields and existing branch image are preserved. ` +
            `Newly uploaded certifications are appended (total active certifications must not exceed ${env.BRANCH_CERTIFICATION_MAX_COUNT}). Protected fields (branchCode, organizationId, audit fields) are rejected.`,
          security: [{ bearerAuth: [] }],
          parameters: [
            {
              in: 'path',
              name: 'id',
              required: true,
              schema: { type: 'string', format: 'uuid' },
            },
          ],
          requestBody: {
            required: true,
            content: {
              'multipart/form-data': {
                schema: {
                  type: 'object',
                  properties: {
                    branchName: { type: 'string', minLength: 2, maxLength: 150 },
                    branchAddress: { type: 'string', minLength: 10, maxLength: 1000 },
                    branchMobile: { type: 'string' },
                    branchEmail: { type: 'string', format: 'email' },
                    branchImage: {
                      type: 'string',
                      format: 'binary',
                      description: `Optional replacement branch image (max ${env.BRANCH_IMAGE_MAX_SIZE_MB} MB)`,
                    },
                    certifications: {
                      type: 'array',
                      description: `Optional additional certification files to append (max ${env.BRANCH_CERTIFICATION_MAX_SIZE_MB} MB each)`,
                      items: {
                        type: 'string',
                        format: 'binary',
                      },
                    },
                  },
                },
              },
            },
          },
          responses: {
            '200': successResponse('Branch updated successfully', {
              $ref: '#/components/schemas/BranchDetail',
            }),
            '401': errorRef('Authentication required', 'UNAUTHORIZED', 'Authentication required'),
            '403': errorRef('Super Admin privileges required', 'FORBIDDEN', 'Super Admin privileges required'),
            '404': errorRef('Branch not found', 'BRANCH_NOT_FOUND', 'Branch not found'),
            '409': errorRef('Duplicate branch name or branch is deleted', 'BRANCH_NAME_EXISTS', 'A branch with this name already exists'),
            '413': errorRef('File exceeds maximum allowed size', 'FILE_TOO_LARGE', 'Uploaded file exceeds the maximum allowed size limit'),
            '422': validationErrorResponse,
          },
        },
        delete: {
          tags: ['Branch Management'],
          summary: 'Soft delete a branch',
          description:
            'Sets deletedAt, deletedBy, and isActive=false. Preserves branch files, certification records, and branchCode.',
          security: [{ bearerAuth: [] }],
          parameters: [
            {
              in: 'path',
              name: 'id',
              required: true,
              schema: { type: 'string', format: 'uuid' },
            },
          ],
          responses: {
            '200': successResponse('Branch deleted successfully', {
              type: 'object',
              properties: {
                id: { type: 'string', format: 'uuid' },
                branchCode: { type: 'string', example: 'BR-0001' },
                isActive: { type: 'boolean', example: false },
                deletedAt: { type: 'string', format: 'date-time' },
              },
            }),
            '401': errorRef('Authentication required', 'UNAUTHORIZED', 'Authentication required'),
            '403': errorRef('Super Admin privileges required', 'FORBIDDEN', 'Super Admin privileges required'),
            '404': errorRef('Branch not found', 'BRANCH_NOT_FOUND', 'Branch not found'),
            '409': errorRef('Branch is already deleted', 'BRANCH_ALREADY_DELETED', 'Branch is already deleted'),
            '422': validationErrorResponse,
          },
        },
      },
      [`${apiPrefix}/branches/{id}/status`]: {
        patch: {
          tags: ['Branch Management'],
          summary: 'Activate or deactivate a branch',
          description: 'Status changes are rejected for soft-deleted branches.',
          security: [{ bearerAuth: [] }],
          parameters: [
            {
              in: 'path',
              name: 'id',
              required: true,
              schema: { type: 'string', format: 'uuid' },
            },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['isActive'],
                  additionalProperties: false,
                  properties: {
                    isActive: { type: 'boolean', example: false },
                  },
                },
              },
            },
          },
          responses: {
            '200': successResponse('Branch status updated successfully', {
              type: 'object',
              properties: {
                id: { type: 'string', format: 'uuid' },
                branchCode: { type: 'string', example: 'BR-0001' },
                isActive: { type: 'boolean', example: false },
                updatedAt: { type: 'string', format: 'date-time' },
              },
            }),
            '401': errorRef('Authentication required', 'UNAUTHORIZED', 'Authentication required'),
            '403': errorRef('Super Admin privileges required', 'FORBIDDEN', 'Super Admin privileges required'),
            '404': errorRef('Branch not found', 'BRANCH_NOT_FOUND', 'Branch not found'),
            '409': errorRef('Cannot change status of a deleted branch', 'BRANCH_DELETED', 'Cannot change status of a deleted branch. Restore it first.'),
            '422': validationErrorResponse,
          },
        },
      },
      [`${apiPrefix}/branches/{id}/restore`]: {
        patch: {
          tags: ['Branch Management'],
          summary: 'Restore a soft-deleted branch',
          description:
            'Clears deletion metadata, preserves original branchCode and documents, and restores the branch in inactive state (isActive=false). Returns 409 if an active branch uses the same normalized name.',
          security: [{ bearerAuth: [] }],
          parameters: [
            {
              in: 'path',
              name: 'id',
              required: true,
              schema: { type: 'string', format: 'uuid' },
            },
          ],
          responses: {
            '200': successResponse('Branch restored successfully', {
              $ref: '#/components/schemas/BranchDetail',
            }),
            '401': errorRef('Authentication required', 'UNAUTHORIZED', 'Authentication required'),
            '403': errorRef('Super Admin privileges required', 'FORBIDDEN', 'Super Admin privileges required'),
            '404': errorRef('Branch not found', 'BRANCH_NOT_FOUND', 'Branch not found'),
            '409': errorRef('Branch name conflict or branch is not deleted', 'BRANCH_NAME_CONFLICT', 'Cannot restore branch because another active branch already uses this name'),
            '422': validationErrorResponse,
          },
        },
      },
      [`${apiPrefix}/branches/{id}/certifications/{certificationId}`]: {
        delete: {
          tags: ['Branch Management'],
          summary: 'Remove (soft delete) an individual branch certification',
          description:
            'Soft-deletes the selected certification metadata, revokes private document download access, and preserves all other certifications and the branch image.',
          security: [{ bearerAuth: [] }],
          parameters: [
            {
              in: 'path',
              name: 'id',
              required: true,
              schema: { type: 'string', format: 'uuid' },
            },
            {
              in: 'path',
              name: 'certificationId',
              required: true,
              schema: { type: 'string', format: 'uuid' },
            },
          ],
          responses: {
            '200': successResponse('Certification removed successfully', {
              type: 'object',
              properties: {
                branchId: { type: 'string', format: 'uuid' },
                certificationId: { type: 'string', format: 'uuid' },
                deletedAt: { type: 'string', format: 'date-time' },
              },
            }),
            '401': errorRef('Authentication required', 'UNAUTHORIZED', 'Authentication required'),
            '403': errorRef('Super Admin privileges required', 'FORBIDDEN', 'Super Admin privileges required'),
            '404': errorRef('Branch or certification not found', 'CERTIFICATION_NOT_FOUND', 'Certification not found'),
            '422': validationErrorResponse,
          },
        },
      },
      [`${apiPrefix}/branches/{id}/image`]: {
        get: {
          tags: ['Branch Management'],
          summary: 'Fetch branch image (authenticated private file delivery)',
          description:
            'Streams the processed WebP branch image in local development storage, or redirects (302) to a short-lived signed S3 URL in production.',
          security: [{ bearerAuth: [] }],
          parameters: [
            {
              in: 'path',
              name: 'id',
              required: true,
              schema: { type: 'string', format: 'uuid' },
            },
          ],
          responses: {
            '200': {
              description: 'Processed branch WebP image stream (local storage)',
              content: {
                'image/webp': {
                  schema: { type: 'string', format: 'binary' },
                },
              },
            },
            '302': {
              description: 'Redirect to short-lived S3 signed URL (S3 storage)',
            },
            '401': errorRef('Authentication required', 'UNAUTHORIZED', 'Authentication required'),
            '403': errorRef('Super Admin privileges required', 'FORBIDDEN', 'Super Admin privileges required'),
            '404': errorRef('Branch or image not found', 'BRANCH_NOT_FOUND', 'Branch not found'),
          },
        },
      },
      [`${apiPrefix}/branches/{id}/certifications/{certificationId}/download`]: {
        get: {
          tags: ['Branch Management'],
          summary: 'Download private branch certification document',
          description:
            'Streams the private certification document with attachment Content-Disposition in local development storage, or redirects (302) to a short-lived signed S3 URL in production. Soft-deleted certifications return 404.',
          security: [{ bearerAuth: [] }],
          parameters: [
            {
              in: 'path',
              name: 'id',
              required: true,
              schema: { type: 'string', format: 'uuid' },
            },
            {
              in: 'path',
              name: 'certificationId',
              required: true,
              schema: { type: 'string', format: 'uuid' },
            },
          ],
          responses: {
            '200': {
              description: 'Private certification document stream (local storage)',
              content: {
                'application/pdf': { schema: { type: 'string', format: 'binary' } },
                'image/jpeg': { schema: { type: 'string', format: 'binary' } },
                'image/png': { schema: { type: 'string', format: 'binary' } },
                'image/webp': { schema: { type: 'string', format: 'binary' } },
              },
            },
            '302': {
              description: 'Redirect to short-lived S3 signed URL (S3 storage)',
            },
            '401': errorRef('Authentication required', 'UNAUTHORIZED', 'Authentication required'),
            '403': errorRef('Super Admin privileges required', 'FORBIDDEN', 'Super Admin privileges required'),
            '404': errorRef('Branch or certification not found', 'CERTIFICATION_NOT_FOUND', 'Certification not found'),
          },
        },
      },
      [`${apiPrefix}/modules`]: {
        post: {
          tags: ['Module Management'],
          summary: 'Create a dynamic ERP module',
          description:
            'Registers a new organization-level ERP module using only its module name. Enforces case-insensitive, whitespace-normalized uniqueness per organization and records a MODULE_CREATED audit event atomically.',
          security: [{ bearerAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/CreateErpModuleRequest' },
                example: {
                  moduleName: 'Doctor Management',
                },
              },
            },
          },
          responses: {
            '201': {
              description: 'Module created successfully',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['success', 'message', 'data', 'requestId'],
                    properties: {
                      success: { type: 'boolean', enum: [true] },
                      message: { type: 'string', example: 'Module created successfully' },
                      data: { $ref: '#/components/schemas/ErpModule' },
                      requestId: { type: 'string', format: 'uuid' },
                    },
                  },
                  example: {
                    success: true,
                    message: 'Module created successfully',
                    data: {
                      id: '11111111-2222-4333-8444-555555555555',
                      moduleName: 'Doctor Management',
                      createdAt: '2026-12-29T00:00:00.000Z',
                    },
                    requestId: '7f1a4d32-8c5e-4e92-a3d1-0f1b2c3d4e5f',
                  },
                },
              },
            },
            '401': errorRef(
              'Missing or invalid authentication',
              'MISSING_ACCESS_TOKEN',
              'Authentication token is missing',
            ),
            '403': errorRef(
              'Super Admin privileges required',
              'FORBIDDEN',
              'Super Admin privileges required',
            ),
            '409': errorRef(
              'Duplicate module name within organization',
              'MODULE_ALREADY_EXISTS',
              'A module with this name already exists',
            ),
            '422': validationErrorResponse,
            '500': errorRef(
              'Unexpected internal server error',
              'INTERNAL_SERVER_ERROR',
              'Internal server error',
            ),
          },
        },
        get: {
          tags: ['Module Management'],
          summary: 'Get all ERP modules',
          description:
            'Returns all dynamic ERP modules belonging to the authenticated Super Admin organization, sorted by createdAt descending with a stable secondary sort by id. Supports optional case-insensitive search by module name.',
          security: [{ bearerAuth: [] }],
          parameters: [
            {
              in: 'query',
              name: 'search',
              required: false,
              schema: { type: 'string', maxLength: 100 },
              description: 'Optional case-insensitive substring search against moduleName',
              example: 'doctor',
            },
          ],
          responses: {
            '200': {
              description: 'Modules fetched successfully',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['success', 'message', 'data', 'requestId'],
                    properties: {
                      success: { type: 'boolean', enum: [true] },
                      message: { type: 'string', example: 'Modules fetched successfully' },
                      data: { $ref: '#/components/schemas/ErpModuleListResponseData' },
                      requestId: { type: 'string', format: 'uuid' },
                    },
                  },
                  example: {
                    success: true,
                    message: 'Modules fetched successfully',
                    data: {
                      totalModules: 2,
                      modules: [
                        {
                          id: '22222222-3333-4444-8555-666666666666',
                          moduleName: 'HRMS',
                          createdAt: '2026-12-29T00:05:00.000Z',
                        },
                        {
                          id: '11111111-2222-4333-8444-555555555555',
                          moduleName: 'Doctor Management',
                          createdAt: '2026-12-29T00:00:00.000Z',
                        },
                      ],
                    },
                    requestId: '7f1a4d32-8c5e-4e92-a3d1-0f1b2c3d4e5f',
                  },
                },
              },
            },
            '401': errorRef(
              'Missing or invalid authentication',
              'MISSING_ACCESS_TOKEN',
              'Authentication token is missing',
            ),
            '403': errorRef(
              'Super Admin privileges required',
              'FORBIDDEN',
              'Super Admin privileges required',
            ),
            '422': validationErrorResponse,
            '500': errorRef(
              'Unexpected internal server error',
              'INTERNAL_SERVER_ERROR',
              'Internal server error',
            ),
          },
        },
      },
      [`${apiPrefix}/admins`]: {
        post: {
          tags: ['Admin Management'],
          summary: 'Create a new Admin account (Super Admin only)',
          description:
            'Creates an Admin user linked 1-to-1 with AdminProfile, generates an atomic ADM-XXXX code, stores Aadhaar fingerprint (HMAC-SHA256) and last 4 digits only (never plaintext Aadhaar), encrypts the uploaded Aadhaar document at rest, processes profile photo to WEBP (max width 1024px), hashes a cryptographically generated temporary password with Argon2id, and sends the onboarding welcome email after commit. Never returns the temporary password.',
          security: [{ bearerAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'multipart/form-data': {
                schema: {
                  type: 'object',
                  required: [
                    'fullName',
                    'email',
                    'mobile',
                    'secondaryMobile',
                    'address',
                    'aadhaarNumber',
                    'aadhaarDocument',
                    'profilePhoto',
                    'joiningDate',
                  ],
                  properties: {
                    fullName: { type: 'string', minLength: 2, maxLength: 150, example: 'Amit Kumar' },
                    email: { type: 'string', format: 'email', example: 'amit@example.com' },
                    mobile: { type: 'string', example: '+919876543210' },
                    secondaryMobile: { type: 'string', example: '+919876543211' },
                    address: { type: 'string', minLength: 10, maxLength: 1000 },
                    aadhaarNumber: {
                      type: 'string',
                      description: '12-digit Aadhaar number (validated transiently; never stored in full)',
                    },
                    aadhaarDocument: {
                      type: 'string',
                      format: 'binary',
                      description: 'Masked Aadhaar copy (PDF/JPG/JPEG/PNG/WEBP, max 10 MB)',
                    },
                    profilePhoto: {
                      type: 'string',
                      format: 'binary',
                      description: 'Profile image (JPG/JPEG/PNG/WEBP, max 5 MB)',
                    },
                    joiningDate: { type: 'string', format: 'date', example: '2026-12-29' },
                  },
                },
              },
            },
          },
          responses: {
            '201': successResponse('Admin created successfully', {
              $ref: '#/components/schemas/AdminCreateResponse',
            }),
            '401': errorRef('Unauthorized', 'MISSING_ACCESS_TOKEN', 'Authentication token is missing'),
            '403': errorRef('Super Admin privileges required', 'FORBIDDEN', 'Super Admin privileges required'),
            '409': errorRef('Duplicate email, mobile, or Aadhaar number', 'EMAIL_EXISTS', 'An account with this email address already exists'),
            '413': errorRef('Uploaded file exceeds maximum allowed size', 'FILE_TOO_LARGE', 'Uploaded file exceeds the maximum allowed size limit'),
            '422': validationErrorResponse,
          },
        },
        get: {
          tags: ['Admin Management'],
          summary: 'List all Admin accounts (Super Admin only)',
          description:
            'Returns paginated Admin accounts (excluding Super Admin) with summary metrics. Never includes Aadhaar details or document URLs in listing results.',
          security: [{ bearerAuth: [] }],
          parameters: [
            { in: 'query', name: 'page', schema: { type: 'integer', minimum: 1, default: 1 } },
            { in: 'query', name: 'limit', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
            { in: 'query', name: 'search', schema: { type: 'string', maxLength: 150 } },
            { in: 'query', name: 'status', schema: { type: 'string', enum: ['all', 'active', 'inactive'], default: 'all' } },
            { in: 'query', name: 'onboardingStatus', schema: { type: 'string', enum: ['all', 'PENDING', 'COMPLETED'], default: 'all' } },
            { in: 'query', name: 'emailDeliveryStatus', schema: { type: 'string', enum: ['all', 'PENDING', 'ACCEPTED', 'FAILED'], default: 'all' } },
            {
              in: 'query',
              name: 'sortBy',
              schema: {
                type: 'string',
                enum: ['createdAt', 'updatedAt', 'fullName', 'adminCode', 'joiningDate', 'lastLoginAt', 'isActive'],
                default: 'createdAt',
              },
            },
            { in: 'query', name: 'sortOrder', schema: { type: 'string', enum: ['asc', 'desc'], default: 'desc' } },
          ],
          responses: {
            '200': successResponse('Admins fetched successfully', {
              type: 'object',
              properties: {
                items: { type: 'array', items: { $ref: '#/components/schemas/AdminListItem' } },
                pagination: { $ref: '#/components/schemas/Pagination' },
                summary: { $ref: '#/components/schemas/AdminSummary' },
              },
            }),
            '401': errorRef('Unauthorized', 'MISSING_ACCESS_TOKEN', 'Authentication token is missing'),
            '403': errorRef('Super Admin privileges required', 'FORBIDDEN', 'Super Admin privileges required'),
            '422': validationErrorResponse,
          },
        },
      },
      [`${apiPrefix}/admins/{id}`]: {
        get: {
          tags: ['Admin Management'],
          summary: 'Get single Admin profile (Super Admin only)',
          security: [{ bearerAuth: [] }],
          parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string', format: 'uuid' } }],
          responses: {
            '200': successResponse('Admin fetched successfully', { $ref: '#/components/schemas/AdminDetail' }),
            '401': errorRef('Unauthorized', 'MISSING_ACCESS_TOKEN', 'Authentication token is missing'),
            '403': errorRef('Super Admin privileges required', 'FORBIDDEN', 'Super Admin privileges required'),
            '404': errorRef('Admin not found', 'ADMIN_NOT_FOUND', 'Admin not found'),
          },
        },
        patch: {
          tags: ['Admin Management'],
          summary: 'Partially update Admin profile (Super Admin only)',
          description:
            'Updates fullName, secondaryMobile, address, joiningDate, profilePhoto, and/or aadhaarNumber+aadhaarDocument (replacement document required when updating Aadhaar number). Rejects identity/security fields such as email, mobile, adminCode, password, or isSuperAdmin.',
          security: [{ bearerAuth: [] }],
          parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string', format: 'uuid' } }],
          requestBody: {
            required: true,
            content: {
              'multipart/form-data': {
                schema: {
                  type: 'object',
                  properties: {
                    fullName: { type: 'string', minLength: 2, maxLength: 150 },
                    secondaryMobile: { type: 'string' },
                    address: { type: 'string', minLength: 10, maxLength: 1000 },
                    aadhaarNumber: { type: 'string' },
                    aadhaarDocument: { type: 'string', format: 'binary' },
                    profilePhoto: { type: 'string', format: 'binary' },
                    joiningDate: { type: 'string', format: 'date' },
                  },
                },
              },
            },
          },
          responses: {
            '200': successResponse('Admin updated successfully', { $ref: '#/components/schemas/AdminDetail' }),
            '401': errorRef('Unauthorized', 'MISSING_ACCESS_TOKEN', 'Authentication token is missing'),
            '403': errorRef('Super Admin privileges required', 'FORBIDDEN', 'Super Admin privileges required'),
            '404': errorRef('Admin not found', 'ADMIN_NOT_FOUND', 'Admin not found'),
            '409': errorRef('Duplicate Aadhaar number', 'AADHAAR_EXISTS', 'An administrator with this Aadhaar number already exists in the organization'),
            '422': validationErrorResponse,
          },
        },
      },
      [`${apiPrefix}/admins/{id}/status`]: {
        patch: {
          tags: ['Admin Management'],
          summary: 'Activate or deactivate an Admin account (Super Admin only)',
          description:
            'Deactivation immediately revokes all active sessions, refresh tokens, pending invitations, and first-login challenges while preserving records and documents.',
          security: [{ bearerAuth: [] }],
          parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string', format: 'uuid' } }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['isActive'],
                  additionalProperties: false,
                  properties: {
                    isActive: { type: 'boolean', example: false },
                  },
                },
              },
            },
          },
          responses: {
            '200': successResponse('Admin status updated successfully', { $ref: '#/components/schemas/AdminDetail' }),
            '401': errorRef('Unauthorized', 'MISSING_ACCESS_TOKEN', 'Authentication token is missing'),
            '403': errorRef('Super Admin privileges required', 'FORBIDDEN', 'Super Admin privileges required'),
            '404': errorRef('Admin not found', 'ADMIN_NOT_FOUND', 'Admin not found'),
            '422': validationErrorResponse,
          },
        },
      },
      [`${apiPrefix}/admins/{id}/resend-invitation`]: {
        post: {
          tags: ['Admin Onboarding'],
          summary: 'Resend onboarding invitation (Super Admin only)',
          description:
            'Allowed only while onboarding is incomplete and the account is active. Generates a new temporary password, revokes prior invitations/challenges, enforces per-Admin cooldown and hourly limits, and sends a fresh welcome email.',
          security: [{ bearerAuth: [] }],
          parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string', format: 'uuid' } }],
          responses: {
            '200': successResponse('Admin invitation resent successfully', {
              type: 'object',
              properties: {
                id: { type: 'string', format: 'uuid' },
                adminCode: { type: 'string', example: 'ADM-0001' },
                email: { type: 'string', format: 'email' },
                emailDeliveryStatus: { type: 'string', enum: ['ACCEPTED', 'FAILED'] },
                expiresAt: { type: 'string', format: 'date-time' },
              },
            }),
            '401': errorRef('Unauthorized', 'MISSING_ACCESS_TOKEN', 'Authentication token is missing'),
            '403': errorRef('Super Admin privileges required', 'FORBIDDEN', 'Super Admin privileges required'),
            '404': errorRef('Admin not found', 'ADMIN_NOT_FOUND', 'Admin not found'),
            '409': errorRef('Onboarding already completed or Admin inactive', 'ONBOARDING_ALREADY_COMPLETED', 'Invitation resend is only allowed for Admin accounts with incomplete onboarding'),
            '429': rateLimitResponse,
          },
        },
      },
      [`${apiPrefix}/admins/{id}/photo`]: {
        get: {
          tags: ['Admin Management'],
          summary: 'Stream Admin profile photo (Super Admin only)',
          security: [{ bearerAuth: [] }],
          parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string', format: 'uuid' } }],
          responses: {
            '200': {
              description: 'WEBP profile photo stream (Cache-Control: private, no-store)',
              content: { 'image/webp': { schema: { type: 'string', format: 'binary' } } },
            },
            '401': errorRef('Unauthorized', 'MISSING_ACCESS_TOKEN', 'Authentication token is missing'),
            '403': errorRef('Super Admin privileges required', 'FORBIDDEN', 'Super Admin privileges required'),
            '404': errorRef('Admin not found', 'ADMIN_NOT_FOUND', 'Admin not found'),
          },
        },
      },
      [`${apiPrefix}/admins/{id}/aadhaar`]: {
        get: {
          tags: ['Admin Management'],
          summary: 'Stream decrypted Admin Aadhaar document (Super Admin only)',
          description:
            'Streams the decrypted Aadhaar document directly through the backend with private no-store cache headers and logs authorized access without logging document contents.',
          security: [{ bearerAuth: [] }],
          parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string', format: 'uuid' } }],
          responses: {
            '200': {
              description: 'Decrypted Aadhaar document stream (Cache-Control: private, no-store)',
              content: {
                'application/pdf': { schema: { type: 'string', format: 'binary' } },
                'image/jpeg': { schema: { type: 'string', format: 'binary' } },
                'image/png': { schema: { type: 'string', format: 'binary' } },
                'image/webp': { schema: { type: 'string', format: 'binary' } },
              },
            },
            '401': errorRef('Unauthorized', 'MISSING_ACCESS_TOKEN', 'Authentication token is missing'),
            '403': errorRef('Super Admin privileges required', 'FORBIDDEN', 'Super Admin privileges required'),
            '404': errorRef('Admin not found', 'ADMIN_NOT_FOUND', 'Admin not found'),
          },
        },
      },
      [`${apiPrefix}/admins/{id}/access`]: {
        get: {
          tags: ['Admin Access Management'],
          summary: 'Get Admin branch and dynamic module permissions (Super Admin only)',
          security: [{ bearerAuth: [] }],
          parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string', format: 'uuid' } }],
          responses: {
            '200': successResponse('Admin access fetched successfully', { type: 'object' }),
            '401': errorRef('Unauthorized', 'MISSING_ACCESS_TOKEN', 'Authentication token is missing'),
            '403': errorRef('Super Admin privileges required', 'FORBIDDEN', 'Super Admin privileges required'),
            '404': errorRef('Admin not found', 'ADMIN_NOT_FOUND', 'Admin not found'),
          },
        },
        put: {
          tags: ['Admin Access Management'],
          summary: 'Assign or atomically replace Admin branch and dynamic module permissions (Super Admin only)',
          security: [{ bearerAuth: [] }],
          parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string', format: 'uuid' } }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['branches'],
                  additionalProperties: false,
                  properties: {
                    expectedVersion: { type: 'integer', minimum: 1, description: 'Optional optimistic concurrency version' },
                    branches: {
                      type: 'array',
                      items: {
                        type: 'object',
                        required: ['branchId', 'modules'],
                        additionalProperties: false,
                        properties: {
                          branchId: { type: 'string', format: 'uuid' },
                          modules: {
                            type: 'array',
                            minItems: 1,
                            items: {
                              type: 'object',
                              required: ['moduleId', 'canRead', 'canWrite'],
                              additionalProperties: false,
                              properties: {
                                moduleId: { type: 'string', format: 'uuid' },
                                canRead: { type: 'boolean' },
                                canWrite: { type: 'boolean', description: 'canWrite requires canRead=true' },
                              },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          responses: {
            '200': successResponse('Admin access updated successfully', { type: 'object' }),
            '401': errorRef('Unauthorized', 'MISSING_ACCESS_TOKEN', 'Authentication token is missing'),
            '403': errorRef('Super Admin privileges required', 'FORBIDDEN', 'Super Admin privileges required'),
            '404': errorRef('Admin not found', 'ADMIN_NOT_FOUND', 'Admin not found'),
            '409': errorRef('Concurrent access update conflict', 'ACCESS_VERSION_CONFLICT', 'Admin access permissions were modified concurrently. Refresh and retry.'),
            '422': validationErrorResponse,
          },
        },
      },
      [`${apiPrefix}/admins/{id}/access/branches/{branchId}`]: {
        delete: {
          tags: ['Admin Access Management'],
          summary: 'Revoke all Admin access for a specific branch (Super Admin only)',
          security: [{ bearerAuth: [] }],
          parameters: [
            { in: 'path', name: 'id', required: true, schema: { type: 'string', format: 'uuid' } },
            { in: 'path', name: 'branchId', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          responses: {
            '200': successResponse('Admin branch access revoked successfully', { type: 'object' }),
            '401': errorRef('Unauthorized', 'MISSING_ACCESS_TOKEN', 'Authentication token is missing'),
            '403': errorRef('Super Admin privileges required', 'FORBIDDEN', 'Super Admin privileges required'),
            '404': errorRef('Active branch assignment not found', 'BRANCH_ACCESS_NOT_FOUND', 'Active branch assignment not found for this Admin'),
          },
        },
      },
      [`${apiPrefix}/admins/{id}/access/branches/{branchId}/modules/{moduleId}`]: {
        delete: {
          tags: ['Admin Access Management'],
          summary: 'Revoke a single module permission for an Admin in a branch (Super Admin only)',
          security: [{ bearerAuth: [] }],
          parameters: [
            { in: 'path', name: 'id', required: true, schema: { type: 'string', format: 'uuid' } },
            { in: 'path', name: 'branchId', required: true, schema: { type: 'string', format: 'uuid' } },
            { in: 'path', name: 'moduleId', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          responses: {
            '200': successResponse('Admin module access revoked successfully', { type: 'object' }),
            '401': errorRef('Unauthorized', 'MISSING_ACCESS_TOKEN', 'Authentication token is missing'),
            '403': errorRef('Super Admin privileges required', 'FORBIDDEN', 'Super Admin privileges required'),
            '404': errorRef('Module permission not found', 'MODULE_ACCESS_NOT_FOUND', 'Module permission not found for this Admin and branch'),
          },
        },
      },
      [`${apiPrefix}/auth/my-access`]: {
        get: {
          tags: ['My Access'],
          summary: 'Get effective branch/module access for the authenticated onboarded user',
          security: [{ bearerAuth: [] }],
          responses: {
            '200': successResponse('Effective access fetched successfully', { type: 'object' }),
            '401': errorRef('Unauthorized', 'MISSING_ACCESS_TOKEN', 'Authentication token is missing'),
            '403': errorRef('Onboarding incomplete', 'ONBOARDING_REQUIRED', 'Password change required before accessing this resource'),
          },
        },
      },
      [`${apiPrefix}/employees/me`]: {
        get: {
          tags: ['Employee Management'],
          summary: 'Get authenticated employee self-profile',
          security: [{ bearerAuth: [] }],
          responses: {
            '200': successResponse('Employee profile fetched successfully', { type: 'object' }),
            '404': errorRef('Employee profile not found', 'EMPLOYEE_NOT_FOUND', 'Employee profile not found for current user'),
          },
        },
      },
      [`${apiPrefix}/employees/me/assignments`]: {
        get: {
          tags: ['Employee Assignments'],
          summary: 'Get authenticated employee own branch/module assignments',
          security: [{ bearerAuth: [] }],
          responses: {
            '200': successResponse('Employee assignments fetched successfully', { type: 'object' }),
          },
        },
      },
      [`${apiPrefix}/employees/assignment-options`]: {
        get: {
          tags: ['Employee Assignments'],
          summary: 'Get branches and modules current user is permitted to assign',
          security: [{ bearerAuth: [] }],
          responses: {
            '200': successResponse('Assignment options fetched successfully', { type: 'object' }),
          },
        },
      },
      [`${apiPrefix}/employees`]: {
        post: {
          tags: ['Employee Management'],
          summary: 'Create employee (Super Admin or Admin with Write permission on every requested assignment)',
          security: [{ bearerAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'multipart/form-data': {
                schema: {
                  type: 'object',
                  required: [
                    'fullName', 'email', 'mobile', 'gender', 'dateOfBirth',
                    'aadhaarNumber', 'address', 'designation', 'joiningDate',
                    'assignments', 'profilePhoto', 'aadhaarDocuments',
                  ],
                  properties: {
                    fullName: { type: 'string' },
                    email: { type: 'string', format: 'email' },
                    mobile: { type: 'string', example: '+919876543210' },
                    gender: { type: 'string', enum: ['MALE', 'FEMALE', 'OTHER', 'PREFER_NOT_TO_SAY'] },
                    dateOfBirth: { type: 'string', format: 'date' },
                    aadhaarNumber: { type: 'string', description: 'Transient validation & keyed fingerprint only; never stored in plaintext' },
                    address: { type: 'string' },
                    designation: { type: 'string' },
                    joiningDate: { type: 'string', format: 'date' },
                    assignments: {
                      type: 'string',
                      description: 'JSON array of {branchId, moduleId, assignmentRole: HEAD|EMPLOYEE, canRead, canWrite}',
                    },
                    secondaryMobile: { type: 'string' },
                    emergencyContactName: { type: 'string' },
                    emergencyContactMobile: { type: 'string' },
                    bloodGroup: { type: 'string' },
                    employmentType: { type: 'string', enum: ['FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERN', 'CONSULTANT', 'PROBATION'] },
                    reportingManagerId: { type: 'string', format: 'uuid' },
                    profilePhoto: { type: 'string', format: 'binary' },
                    aadhaarDocuments: {
                      type: 'array',
                      minItems: 1,
                      maxItems: 2,
                      items: { type: 'string', format: 'binary' },
                      description: '1 PDF or 1-2 front/back image files',
                    },
                  },
                },
              },
            },
          },
          responses: {
            '201': successResponse('Employee created successfully', { type: 'object' }),
            '403': errorRef('Forbidden', 'FORBIDDEN', 'You must have Admin Write permission for every requested branch and module assignment'),
            '409': errorRef('Identity conflict', 'EMAIL_EXISTS', 'An account with this email address already exists'),
            '422': validationErrorResponse,
          },
        },
        get: {
          tags: ['Employee Management'],
          summary: 'List authorized employee directory with pagination and filters',
          security: [{ bearerAuth: [] }],
          parameters: [
            { in: 'query', name: 'page', schema: { type: 'integer', default: 1 } },
            { in: 'query', name: 'limit', schema: { type: 'integer', default: 20 } },
            { in: 'query', name: 'search', schema: { type: 'string' } },
            { in: 'query', name: 'branchId', schema: { type: 'string', format: 'uuid' } },
            { in: 'query', name: 'moduleId', schema: { type: 'string', format: 'uuid' } },
            { in: 'query', name: 'assignmentRole', schema: { type: 'string', enum: ['HEAD', 'EMPLOYEE'] } },
            { in: 'query', name: 'status', schema: { type: 'string', enum: ['all', 'active', 'inactive'] } },
            { in: 'query', name: 'onboardingStatus', schema: { type: 'string', enum: ['all', 'PENDING', 'COMPLETED'] } },
            { in: 'query', name: 'sortBy', schema: { type: 'string', enum: ['createdAt', 'updatedAt', 'fullName', 'employeeCode', 'joiningDate', 'isActive'] } },
            { in: 'query', name: 'sortOrder', schema: { type: 'string', enum: ['asc', 'desc'] } },
          ],
          responses: {
            '200': successResponse('Employees fetched successfully', { type: 'object' }),
            '403': errorRef('Forbidden', 'FORBIDDEN', 'You do not have permission to view the employee directory'),
          },
        },
      },
      [`${apiPrefix}/employees/{id}`]: {
        get: {
          tags: ['Employee Management'],
          summary: 'Get employee details with role-based field-level filtering',
          security: [{ bearerAuth: [] }],
          parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string', format: 'uuid' } }],
          responses: {
            '200': successResponse('Employee fetched successfully', { type: 'object' }),
            '403': errorRef('Forbidden', 'FORBIDDEN', 'You do not have permission to view this employee'),
            '404': errorRef('Not found', 'EMPLOYEE_NOT_FOUND', 'Employee not found'),
          },
        },
        patch: {
          tags: ['Employee Management'],
          summary: 'Update permitted employee profile fields',
          security: [{ bearerAuth: [] }],
          parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string', format: 'uuid' } }],
          responses: {
            '200': successResponse('Employee updated successfully', { type: 'object' }),
            '403': errorRef('Forbidden', 'FORBIDDEN', 'You do not have permission to update this employee'),
          },
        },
      },
      [`${apiPrefix}/employees/{id}/status`]: {
        patch: {
          tags: ['Employee Management'],
          summary: 'Activate or deactivate employee account globally (Super Admin only)',
          security: [{ bearerAuth: [] }],
          parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string', format: 'uuid' } }],
          responses: {
            '200': successResponse('Employee status updated successfully', { type: 'object' }),
            '403': errorRef('Forbidden', 'FORBIDDEN', 'Only Super Admin can globally activate or deactivate an employee account'),
          },
        },
      },
      [`${apiPrefix}/employees/{id}/assignments`]: {
        get: {
          tags: ['Employee Assignments'],
          summary: 'Get visible employee assignments',
          security: [{ bearerAuth: [] }],
          parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string', format: 'uuid' } }],
          responses: {
            '200': successResponse('Employee assignments fetched successfully', { type: 'object' }),
          },
        },
        post: {
          tags: ['Employee Assignments'],
          summary: 'Add branch/module assignment within authorized scope',
          security: [{ bearerAuth: [] }],
          parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string', format: 'uuid' } }],
          responses: {
            '201': successResponse('Employee assignment created successfully', { type: 'object' }),
            '409': errorRef('Duplicate assignment', 'ASSIGNMENT_EXISTS', 'Employee already has an active assignment for this branch and module'),
          },
        },
      },
      [`${apiPrefix}/employees/{id}/assignments/{assignmentId}`]: {
        patch: {
          tags: ['Employee Assignments'],
          summary: 'Update employee assignment role and Read/Write permissions',
          security: [{ bearerAuth: [] }],
          parameters: [
            { in: 'path', name: 'id', required: true, schema: { type: 'string', format: 'uuid' } },
            { in: 'path', name: 'assignmentId', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          responses: {
            '200': successResponse('Employee assignment updated successfully', { type: 'object' }),
          },
        },
        delete: {
          tags: ['Employee Assignments'],
          summary: 'Revoke employee assignment without deleting employee profile',
          security: [{ bearerAuth: [] }],
          parameters: [
            { in: 'path', name: 'id', required: true, schema: { type: 'string', format: 'uuid' } },
            { in: 'path', name: 'assignmentId', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          responses: {
            '200': successResponse('Employee assignment revoked successfully', { type: 'object' }),
          },
        },
      },
      [`${apiPrefix}/employees/{id}/resend-invitation`]: {
        post: {
          tags: ['Employee Onboarding'],
          summary: 'Resend employee onboarding welcome email with new temporary password',
          security: [{ bearerAuth: [] }],
          parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string', format: 'uuid' } }],
          responses: {
            '200': successResponse('Employee invitation resent successfully', { type: 'object' }),
            '409': errorRef('Onboarding already completed', 'ONBOARDING_ALREADY_COMPLETED', 'Invitation resend is only allowed for employees with incomplete onboarding'),
            '429': rateLimitResponse,
          },
        },
      },
      [`${apiPrefix}/employees/{id}/photo`]: {
        get: {
          tags: ['Employee Management'],
          summary: 'Stream authorized employee profile photo',
          security: [{ bearerAuth: [] }],
          parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string', format: 'uuid' } }],
          responses: {
            '200': {
              description: 'WEBP image stream (Cache-Control: private, no-store)',
              content: { 'image/webp': { schema: { type: 'string', format: 'binary' } } },
            },
          },
        },
      },
      [`${apiPrefix}/employees/{id}/documents/{documentId}`]: {
        get: {
          tags: ['Employee Management'],
          summary: 'Stream decrypted employee identity document (Super Admin only)',
          security: [{ bearerAuth: [] }],
          parameters: [
            { in: 'path', name: 'id', required: true, schema: { type: 'string', format: 'uuid' } },
            { in: 'path', name: 'documentId', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          responses: {
            '200': {
              description: 'Decrypted document stream (Cache-Control: private, no-store)',
            },
            '403': errorRef('Restricted', 'FORBIDDEN', 'Identity document access is restricted to Super Admin'),
          },
        },
      },
      [`${apiPrefix}/branches/{branchId}/modules/{moduleId}/employees`]: {
        get: {
          tags: ['Employee Management'],
          summary: 'List authorized employees belonging to a specific branch and dynamic module',
          security: [{ bearerAuth: [] }],
          parameters: [
            { in: 'path', name: 'branchId', required: true, schema: { type: 'string', format: 'uuid' } },
            { in: 'path', name: 'moduleId', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          responses: {
            '200': successResponse('Employees fetched successfully', { type: 'object' }),
            '403': errorRef('Forbidden', 'FORBIDDEN', 'You do not have access to view employees in this branch and module'),
          },
        },
      },
      ...buildHrmsOpenApiPaths(apiPrefix),
      ...buildHrmsPhase8OpenApiPaths(apiPrefix),
      ...buildHrmsPhase9OpenApiPaths(apiPrefix),
      ...buildHrmsPhase10OpenApiPaths(apiPrefix),
      ...buildHrmsPhase11OpenApiPaths(apiPrefix),
      ...buildHrmsPhase12OpenApiPaths(),
      ...buildDoctorOpenApiPaths(apiPrefix),
      ...buildPatientOpenApiPaths(apiPrefix),
      ...buildClinicalPhasesOpenApiPaths(apiPrefix),
      ...buildPhase22To23OpenApiPaths(apiPrefix),
      ...buildPhase24OpenApiPaths(apiPrefix),
    },
  };
}
