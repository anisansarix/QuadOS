import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { NotFoundError, ValidationError } from "@/server/http/errors";
import type { StorageObjectInput, StorageObjectRef, StorageProvider } from "@/server/storage";
import { buildTenantStorageKey } from "@/server/storage/keys";

export class LocalStorageProvider implements StorageProvider {
  readonly providerName = "local" as const;
  private readonly baseDir: string;

  constructor(baseDir: string) {
    this.baseDir = path.resolve(baseDir);
  }

  private resolveSafePath(tenantKey: string): string {
    const resolved = path.resolve(this.baseDir, ...tenantKey.split("/"));
    const normalizedBase = this.baseDir.endsWith(path.sep)
      ? this.baseDir
      : `${this.baseDir}${path.sep}`;
    if (!resolved.startsWith(normalizedBase)) {
      throw new ValidationError("Resolved storage path escapes configured root directory");
    }
    return resolved;
  }

  async putObject(input: StorageObjectInput): Promise<{ storageKey: string; provider: string }> {
    const storageKey = buildTenantStorageKey(input.organizationId, input.relativeKey);
    const fullPath = this.resolveSafePath(storageKey);
    await mkdir(path.dirname(fullPath), { recursive: true });
    await writeFile(fullPath, input.body);
    return { storageKey, provider: this.providerName };
  }

  async getObject(ref: StorageObjectRef): Promise<Buffer> {
    const storageKey = buildTenantStorageKey(ref.organizationId, ref.relativeKey);
    const fullPath = this.resolveSafePath(storageKey);
    try {
      return await readFile(fullPath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === "ENOENT") {
        throw new NotFoundError("Stored object not found");
      }
      throw err;
    }
  }

  async deleteObject(ref: StorageObjectRef): Promise<void> {
    const storageKey = buildTenantStorageKey(ref.organizationId, ref.relativeKey);
    const fullPath = this.resolveSafePath(storageKey);
    await rm(fullPath, { force: true });
  }
}
