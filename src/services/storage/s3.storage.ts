import { Readable } from 'node:stream';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  type S3ClientConfig,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import {
  assertSafeStorageKey,
  type GetObjectStreamResult,
  type PutObjectInput,
  type SignedUrlOptions,
  type StorageProvider,
  type StoredObject,
} from './storage.interface.js';

export interface S3StorageConfig {
  bucket: string;
  region: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  signedUrlExpiresInSeconds: number;
  client?: S3Client;
}

export class S3StorageProvider implements StorageProvider {
  public readonly type = 's3' as const;
  private readonly bucket: string;
  private readonly signedUrlExpiresInSeconds: number;
  private readonly client: S3Client;

  constructor(config: S3StorageConfig) {
    if (!config.bucket || !config.bucket.trim()) {
      throw new Error('AWS_S3_BUCKET is required for S3StorageProvider');
    }

    this.bucket = config.bucket.trim();
    this.signedUrlExpiresInSeconds = config.signedUrlExpiresInSeconds;

    if (config.client) {
      this.client = config.client;
      return;
    }

    const clientConfig: S3ClientConfig = {
      region: config.region,
    };

    // Only attach explicit credentials if provided; otherwise AWS SDK default chain
    // automatically resolves EC2/ECS/EKS IAM role credentials in production.
    if (config.accessKeyId && config.secretAccessKey) {
      clientConfig.credentials = {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      };
    }

    this.client = new S3Client(clientConfig);
  }

  public async putObject(input: PutObjectInput): Promise<StoredObject> {
    const key = assertSafeStorageKey(input.key);

    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: input.body,
        ContentType: input.contentType,
        ContentLength: input.body.byteLength,
        CacheControl: input.cacheControl ?? 'private, no-store',
        ...(input.contentDisposition ? { ContentDisposition: input.contentDisposition } : {}),
        ServerSideEncryption: 'AES256',
      }),
    );

    return {
      key,
      size: input.body.byteLength,
      contentType: input.contentType,
    };
  }

  public async deleteObject(rawKey: string): Promise<void> {
    const key = assertSafeStorageKey(rawKey);
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: key,
      }),
    );
  }

  public async getObjectStream(rawKey: string): Promise<GetObjectStreamResult> {
    const key = assertSafeStorageKey(rawKey);
    const response = await this.client.send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
      }),
    );

    if (!response.Body) {
      throw new Error('S3 object response body is empty');
    }

    const stream =
      response.Body instanceof Readable
        ? response.Body
        : Readable.fromWeb(response.Body.transformToWebStream() as Parameters<typeof Readable.fromWeb>[0]);

    return {
      stream,
      contentType: response.ContentType,
      contentLength: response.ContentLength,
    };
  }

  public async exists(rawKey: string): Promise<boolean> {
    const key = assertSafeStorageKey(rawKey);
    try {
      await this.client.send(
        new HeadObjectCommand({
          Bucket: this.bucket,
          Key: key,
        }),
      );
      return true;
    } catch (err) {
      const errorObj = err as { name?: string; $metadata?: { httpStatusCode?: number } };
      if (errorObj.name === 'NotFound' || errorObj.$metadata?.httpStatusCode === 404) {
        return false;
      }
      throw err;
    }
  }

  public async getSignedDownloadUrl(
    rawKey: string,
    options?: SignedUrlOptions,
  ): Promise<string> {
    const key = assertSafeStorageKey(rawKey);
    const expiresIn = options?.expiresInSeconds ?? this.signedUrlExpiresInSeconds;

    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ...(options?.responseContentDisposition
        ? { ResponseContentDisposition: options.responseContentDisposition }
        : {}),
      ...(options?.responseContentType
        ? { ResponseContentType: options.responseContentType }
        : {}),
    });

    return getSignedUrl(this.client, command, { expiresIn });
  }
}
