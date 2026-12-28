import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import {
  assertSafeStorageKey,
  type GetObjectStreamResult,
  type PutObjectInput,
  type SignedUrlOptions,
  type StorageProvider,
  type StoredObject,
} from './storage.interface.js';

export interface LocalStorageConfig {
  rootDir: string;
}

export class LocalStorageProvider implements StorageProvider {
  public readonly type = 'local' as const;
  private readonly rootDir: string;

  constructor(config: LocalStorageConfig) {
    this.rootDir = path.resolve(config.rootDir);
  }

  public getRootDir(): string {
    return this.rootDir;
  }

  private resolveSafePath(rawKey: string): { key: string; absolutePath: string } {
    const key = assertSafeStorageKey(rawKey);
    const relativeFsPath = path.join(...key.split('/'));
    const absolutePath = path.resolve(this.rootDir, relativeFsPath);
    const rootWithSep = this.rootDir.endsWith(path.sep)
      ? this.rootDir
      : `${this.rootDir}${path.sep}`;

    if (!absolutePath.startsWith(rootWithSep)) {
      throw new Error('Resolved storage path escapes configured upload root');
    }

    return { key, absolutePath };
  }

  public async putObject(input: PutObjectInput): Promise<StoredObject> {
    const { key, absolutePath } = this.resolveSafePath(input.key);
    const dir = path.dirname(absolutePath);
    await fsp.mkdir(dir, { recursive: true });

    // Atomic write via sibling temp file to prevent partial files on disk
    const tempPath = path.join(dir, `.tmp-${crypto.randomUUID()}`);
    try {
      await fsp.writeFile(tempPath, input.body, { mode: 0o600 });
      await fsp.rename(tempPath, absolutePath);
    } catch (err) {
      await fsp.rm(tempPath, { force: true }).catch(() => undefined);
      throw err;
    }

    return {
      key,
      size: input.body.byteLength,
      contentType: input.contentType,
    };
  }

  public async deleteObject(rawKey: string): Promise<void> {
    const { absolutePath } = this.resolveSafePath(rawKey);
    try {
      await fsp.unlink(absolutePath);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'ENOENT') {
        return;
      }
      throw err;
    }
  }

  public async getObjectStream(rawKey: string): Promise<GetObjectStreamResult> {
    const { absolutePath } = this.resolveSafePath(rawKey);
    const stats = await fsp.stat(absolutePath);
    if (!stats.isFile()) {
      const err = new Error('Storage object is not a regular file') as NodeJS.ErrnoException;
      err.code = 'ENOENT';
      throw err;
    }
    const stream = fs.createReadStream(absolutePath);
    return {
      stream,
      contentLength: stats.size,
    };
  }

  public async exists(rawKey: string): Promise<boolean> {
    const { absolutePath } = this.resolveSafePath(rawKey);
    try {
      const stats = await fsp.stat(absolutePath);
      return stats.isFile();
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'ENOENT') {
        return false;
      }
      throw err;
    }
  }

  public getSignedDownloadUrl(_key: string, _options?: SignedUrlOptions): Promise<string | null> {
    // Local storage never generates public/static URLs; callers serve via authenticated endpoints.
    return Promise.resolve(null);
  }
}
