import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  type S3Client,
} from '@aws-sdk/client-s3';
import { loadEnv } from '../../src/config/env.js';
import { formatBranchCode } from '../../src/modules/branches/branch.repository.js';
import {
  formatContentDisposition,
  sanitizeOriginalFileName,
} from '../../src/modules/branches/branch.upload.js';
import {
  createBranchBodySchema,
  listBranchesQuerySchema,
  normalizeIndianMobile,
  updateBranchBodySchema,
} from '../../src/modules/branches/branch.validation.js';
import { LocalStorageProvider } from '../../src/services/storage/local.storage.js';
import { S3StorageProvider } from '../../src/services/storage/s3.storage.js';
import { assertSafeStorageKey } from '../../src/services/storage/storage.interface.js';
import { createStorageProvider } from '../../src/services/storage/storage.service.js';

describe('Branch Management Unit Tests', () => {
  describe('Indian mobile validation & normalization', () => {
    it('normalizes 10-digit Indian numbers to E.164', () => {
      expect(normalizeIndianMobile('9876543210')).toBe('+919876543210');
      expect(normalizeIndianMobile('6000000001')).toBe('+916000000001');
      expect(normalizeIndianMobile('98765 43210')).toBe('+919876543210');
    });

    it('normalizes +91 Indian numbers with formatting to E.164', () => {
      expect(normalizeIndianMobile('+919876543210')).toBe('+919876543210');
      expect(normalizeIndianMobile('+91 98765-43210')).toBe('+919876543210');
      expect(normalizeIndianMobile('+91 (987) 654-3210')).toBe('+919876543210');
    });

    it('rejects invalid mobile numbers', () => {
      expect(normalizeIndianMobile('5876543210')).toBeNull();
      expect(normalizeIndianMobile('12345')).toBeNull();
      expect(normalizeIndianMobile('+14155550123')).toBeNull();
      expect(normalizeIndianMobile('06512233445')).toBeNull();
      expect(normalizeIndianMobile('abcdefghij')).toBeNull();
    });
  });

  describe('Branch validation schemas', () => {
    it('trims and normalizes valid branch creation input', () => {
      const parsed = createBranchBodySchema.parse({
        branchName: '  Ranchi   Main   Branch  ',
        branchAddress: '  Elixir Tower, Sethia Compound,\r\nOpp. Ranchi Club, Ranchi 834001  ',
        branchMobile: '9876543210',
        branchEmail: '  Ranchi@Example.COM  ',
      });

      expect(parsed).toEqual({
        branchName: 'Ranchi Main Branch',
        branchAddress: 'Elixir Tower, Sethia Compound,\nOpp. Ranchi Club, Ranchi 834001',
        branchMobile: '+919876543210',
        branchEmail: 'ranchi@example.com',
      });
    });

    it('rejects protected fields on create and update', () => {
      expect(() =>
        createBranchBodySchema.parse({
          branchName: 'Main Branch',
          branchAddress: '123 Main Road, Ranchi 834001',
          branchMobile: '9876543210',
          branchEmail: 'main@example.com',
          branchCode: 'BR-9999',
        }),
      ).toThrow();

      expect(() =>
        updateBranchBodySchema.parse({
          organizationId: '550e8400-e29b-41d4-a716-446655440000',
        }),
      ).toThrow();
    });

    it('validates list query pagination and sort allowlist', () => {
      const defaults = listBranchesQuerySchema.parse({});
      expect(defaults).toEqual({
        page: 1,
        limit: 20,
        search: undefined,
        status: undefined,
        sortBy: 'createdAt',
        sortOrder: 'desc',
      });

      expect(() => listBranchesQuerySchema.parse({ limit: '101' })).toThrow();
      expect(() => listBranchesQuerySchema.parse({ sortBy: 'passwordHash' })).toThrow();
    });
  });

  describe('Branch code & filename helpers', () => {
    it('formats sequential branch codes cleanly', () => {
      expect(formatBranchCode(1)).toBe('BR-0001');
      expect(formatBranchCode(6)).toBe('BR-0006');
      expect(formatBranchCode(9999)).toBe('BR-9999');
      expect(formatBranchCode(10000)).toBe('BR-10000');
    });

    it('sanitizes original filenames and prevents header injection', () => {
      expect(sanitizeOriginalFileName('../../etc/passwd')).toBe('passwd');
      expect(sanitizeOriginalFileName('cert"name\r\n.pdf')).toBe('cert_name.pdf');
      const disposition = formatContentDisposition('Clinic License (2026).pdf');
      expect(disposition).toContain('attachment;');
      expect(disposition).not.toMatch(/[\r\n]/);
    });
  });

  describe('Storage key safety & LocalStorageProvider', () => {
    let tempDir: string;
    let localStorage: LocalStorageProvider;

    beforeAll(async () => {
      tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'rajeev-branch-unit-'));
      localStorage = new LocalStorageProvider({ rootDir: tempDir });
    });

    afterAll(async () => {
      await fsp.rm(tempDir, { recursive: true, force: true });
    });

    it('rejects unsafe storage keys and traversal attempts', () => {
      expect(() => assertSafeStorageKey('../secret.pdf')).toThrow();
      expect(() => assertSafeStorageKey('branches/../../etc/passwd')).toThrow();
      expect(() => assertSafeStorageKey('/absolute/path.webp')).toThrow();
      expect(() => assertSafeStorageKey('branches\\windows\\path.pdf')).toThrow();
      expect(() => assertSafeStorageKey('branches/id/file\0.pdf')).toThrow();
      expect(assertSafeStorageKey('branches/abc-123/images/file.webp')).toBe(
        'branches/abc-123/images/file.webp',
      );
    });

    it('stores, checks, streams, and deletes objects locally', async () => {
      const key = 'branches/test-id/certifications/doc.pdf';
      const payload = Buffer.from('%PDF-1.4 sample test document');

      await localStorage.putObject({
        key,
        body: payload,
        contentType: 'application/pdf',
      });

      expect(await localStorage.exists(key)).toBe(true);
      expect(await localStorage.getSignedDownloadUrl(key)).toBeNull();

      const streamRes = await localStorage.getObjectStream(key);
      const chunks: Buffer[] = [];
      for await (const chunk of streamRes.stream) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      expect(Buffer.concat(chunks).equals(payload)).toBe(true);

      await localStorage.deleteObject(key);
      expect(await localStorage.exists(key)).toBe(false);
      // Deleting missing key is idempotent
      await expect(localStorage.deleteObject(key)).resolves.toBeUndefined();
    });
  });

  describe('S3StorageProvider (mocked AWS SDK)', () => {
    it('uploads privately with AES256 encryption, checks existence, streams, and deletes', async () => {
      const sendMock = vi.fn();
      sendMock.mockImplementation((cmd: unknown) => {
        if (cmd instanceof PutObjectCommand) return Promise.resolve({});
        if (cmd instanceof DeleteObjectCommand) return Promise.resolve({});
        if (cmd instanceof HeadObjectCommand) {
          if (cmd.input.Key === 'branches/b1/images/missing.webp') {
            const notFoundErr = Object.assign(new Error('Not Found'), {
              name: 'NotFound',
              $metadata: { httpStatusCode: 404 },
            });
            return Promise.reject(notFoundErr);
          }
          return Promise.resolve({});
        }
        if (cmd instanceof GetObjectCommand) {
          return Promise.resolve({
            Body: Readable.from([Buffer.from('hello-s3')]),
            ContentType: 'application/pdf',
            ContentLength: 8,
          });
        }
        return Promise.resolve({});
      });

      const mockClient = { send: sendMock } as unknown as S3Client;
      const provider = new S3StorageProvider({
        bucket: 'rajeev-erp-test-bucket',
        region: 'ap-south-1',
        signedUrlExpiresInSeconds: 300,
        client: mockClient,
      });

      await provider.putObject({
        key: 'branches/b1/images/photo.webp',
        body: Buffer.from('webp-bytes'),
        contentType: 'image/webp',
      });

      const putCmd = sendMock.mock.calls[0]?.[0] as PutObjectCommand;
      expect(putCmd).toBeInstanceOf(PutObjectCommand);
      expect(putCmd.input.Bucket).toBe('rajeev-erp-test-bucket');
      expect(putCmd.input.ServerSideEncryption).toBe('AES256');
      expect(putCmd.input.ACL).toBeUndefined();

      expect(await provider.exists('branches/b1/images/photo.webp')).toBe(true);
      expect(await provider.exists('branches/b1/images/missing.webp')).toBe(false);

      const streamRes = await provider.getObjectStream('branches/b1/certifications/cert.pdf');
      expect(streamRes.contentType).toBe('application/pdf');
      expect(streamRes.contentLength).toBe(8);

      await provider.deleteObject('branches/b1/images/photo.webp');
      expect(sendMock.mock.calls.some(([c]) => c instanceof DeleteObjectCommand)).toBe(true);
    });

    it('generates short-lived signed URLs using IAM role or explicit credentials', async () => {
      const provider = new S3StorageProvider({
        bucket: 'rajeev-erp-prod-bucket',
        region: 'ap-south-1',
        accessKeyId: 'AKIAEXAMPLEKEYID1234',
        secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
        signedUrlExpiresInSeconds: 180,
      });

      const url = await provider.getSignedDownloadUrl('branches/b1/certifications/doc.pdf', {
        responseContentType: 'application/pdf',
        responseContentDisposition: 'attachment; filename="doc.pdf"',
      });

      expect(url).toContain('rajeev-erp-prod-bucket');
      expect(url).toContain('X-Amz-Expires=180');
      expect(url).toContain('X-Amz-Signature=');
    });
  });

  describe('Production storage configuration guards', () => {
    const baseProdEnv: NodeJS.ProcessEnv = {
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://postgres:pass@localhost:5432/prod_db?sslmode=verify-full',
      JWT_ACCESS_SECRET: 'prod_secret_9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f',
      COOKIE_SECURE: 'true',
      DATABASE_SSL_REJECT_UNAUTHORIZED: 'true',
      RATE_LIMIT_STORE: 'postgres',
      SWAGGER_ENABLED: 'false',
      ERP_LOGIN_URL: 'https://erp.example.com/login',
      ID_CARD_VERIFICATION_BASE_URL: 'https://api.example.com/api/v1/public/employee-cards/verify',
      SMTP_HOST: 'smtp.example.com',
      SMTP_PORT: '587',
      SMTP_SECURE: 'false',
      SMTP_USER: 'smtp-user',
      SMTP_PASS: 'smtp-pass-value',
      EMAIL_FROM_ADDRESS: 'noreply@erp.example.com',
      AADHAAR_HMAC_SECRET: 'prod_aadhaar_hmac_unique_secret_beta_5647382910_abc',
      IDENTITY_DOCUMENT_ENCRYPTION_KEY: 'prod_identity_enc_unique_secret_gamma_1029384756_def',
      BANK_ACCOUNT_ENCRYPTION_KEY: 'prod_bank_enc_unique_secret_delta_2468135790_ghi',
      BANK_ACCOUNT_HMAC_SECRET: 'prod_bank_hmac_unique_secret_epsilon_1357924680_jkl',
      STATUTORY_IDENTIFIER_ENCRYPTION_KEY: 'prod_stat_enc_unique_secret_zeta_9753186420_mno',
      STATUTORY_IDENTIFIER_HMAC_SECRET: 'prod_stat_hmac_unique_secret_eta_8642097531_pqr',
    };

    it('rejects local storage in production', () => {
      expect(() =>
        loadEnv({
          ...baseProdEnv,
          STORAGE_PROVIDER: 'local',
        }),
      ).toThrow(/STORAGE_PROVIDER must be "s3"/);

      expect(() =>
        createStorageProvider({
          NODE_ENV: 'production',
          STORAGE_PROVIDER: 'local',
          UPLOAD_DIR: 'uploads',
          AWS_REGION: 'ap-south-1',
          AWS_S3_BUCKET: 'my-bucket',
          AWS_ACCESS_KEY_ID: '',
          AWS_SECRET_ACCESS_KEY: '',
          AWS_SIGNED_URL_EXPIRES_IN: 300,
        }),
      ).toThrow(/Refusing to fall back to local storage/);
    });

    it('accepts S3 in production with IAM role (empty AWS access keys)', () => {
      const cfg = loadEnv({
        ...baseProdEnv,
        STORAGE_PROVIDER: 's3',
        AWS_S3_BUCKET: 'rajeev-healthcare-prod-docs',
        AWS_REGION: 'ap-south-1',
      });

      expect(cfg.STORAGE_PROVIDER).toBe('s3');
      expect(cfg.AWS_S3_BUCKET).toBe('rajeev-healthcare-prod-docs');
      expect(cfg.AWS_ACCESS_KEY_ID).toBe('');
      expect(cfg.AWS_SECRET_ACCESS_KEY).toBe('');
    });

    it('rejects partial AWS credentials and missing S3 bucket', () => {
      expect(() =>
        loadEnv({
          ...baseProdEnv,
          STORAGE_PROVIDER: 's3',
          AWS_S3_BUCKET: '',
        }),
      ).toThrow(/AWS_S3_BUCKET is required/);

      expect(() =>
        loadEnv({
          ...baseProdEnv,
          STORAGE_PROVIDER: 's3',
          AWS_S3_BUCKET: 'valid-bucket-name',
          AWS_ACCESS_KEY_ID: 'only-key-id',
          AWS_SECRET_ACCESS_KEY: '',
        }),
      ).toThrow(/AWS_ACCESS_KEY_ID/);
    });
  });
});
