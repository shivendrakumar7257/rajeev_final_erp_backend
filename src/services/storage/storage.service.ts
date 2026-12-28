import { env, type EnvConfig } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { LocalStorageProvider } from './local.storage.js';
import { S3StorageProvider } from './s3.storage.js';
import type {
  GetObjectStreamResult,
  PutObjectInput,
  SignedUrlOptions,
  StorageProvider,
  StorageProviderType,
  StoredObject,
} from './storage.interface.js';

export function createStorageProvider(config: Pick<
  EnvConfig,
  | 'NODE_ENV'
  | 'STORAGE_PROVIDER'
  | 'UPLOAD_DIR'
  | 'AWS_REGION'
  | 'AWS_S3_BUCKET'
  | 'AWS_ACCESS_KEY_ID'
  | 'AWS_SECRET_ACCESS_KEY'
  | 'AWS_SIGNED_URL_EXPIRES_IN'
>): StorageProvider {
  if (config.NODE_ENV === 'production' && config.STORAGE_PROVIDER !== 's3') {
    throw new Error(
      'Production environment requires STORAGE_PROVIDER=s3. Refusing to fall back to local storage.',
    );
  }

  if (config.STORAGE_PROVIDER === 's3') {
    return new S3StorageProvider({
      bucket: config.AWS_S3_BUCKET,
      region: config.AWS_REGION,
      accessKeyId: config.AWS_ACCESS_KEY_ID || undefined,
      secretAccessKey: config.AWS_SECRET_ACCESS_KEY || undefined,
      signedUrlExpiresInSeconds: config.AWS_SIGNED_URL_EXPIRES_IN,
    });
  }

  return new LocalStorageProvider({
    rootDir: config.UPLOAD_DIR,
  });
}

export class StorageService {
  private provider: StorageProvider;

  constructor(provider: StorageProvider) {
    this.provider = provider;
  }

  public getProviderType(): StorageProviderType {
    return this.provider.type;
  }

  public setProvider(provider: StorageProvider): void {
    this.provider = provider;
  }

  public async putObject(input: PutObjectInput): Promise<StoredObject> {
    return this.provider.putObject(input);
  }

  public async deleteObject(key: string): Promise<void> {
    return this.provider.deleteObject(key);
  }

  public async deleteManyBestEffort(keys: string[], context?: string): Promise<void> {
    const uniqueKeys = Array.from(new Set(keys.filter(Boolean)));
    if (uniqueKeys.length === 0) return;

    await Promise.all(
      uniqueKeys.map(async (key) => {
        try {
          await this.provider.deleteObject(key);
        } catch (err) {
          logger.warn(
            {
              storageProvider: this.provider.type,
              context: context ?? 'cleanup',
              key,
              err: err instanceof Error ? { name: err.name, message: err.message } : undefined,
            },
            'Best-effort storage object cleanup failed',
          );
        }
      }),
    );
  }

  public async getObjectStream(key: string): Promise<GetObjectStreamResult> {
    return this.provider.getObjectStream(key);
  }

  public async exists(key: string): Promise<boolean> {
    return this.provider.exists(key);
  }

  public async getSignedDownloadUrl(
    key: string,
    options?: SignedUrlOptions,
  ): Promise<string | null> {
    return this.provider.getSignedDownloadUrl(key, options);
  }
}

export const storageService = new StorageService(createStorageProvider(env));
