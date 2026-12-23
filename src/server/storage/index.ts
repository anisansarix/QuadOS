import { parseEnv } from "@/lib/env";
import { ValidationError } from "@/server/http/errors";
import { LocalStorageProvider } from "@/server/storage/local";
import { S3StorageProvider } from "@/server/storage/s3";

export interface StorageObjectRef {
  organizationId: string;
  relativeKey: string;
}

export interface StorageObjectInput extends StorageObjectRef {
  body: Buffer;
  contentType: string;
}

export interface StorageProvider {
  readonly providerName: string;
  putObject(input: StorageObjectInput): Promise<{ storageKey: string; provider: string }>;
  getObject(ref: StorageObjectRef): Promise<Buffer>;
  deleteObject(ref: StorageObjectRef): Promise<void>;
}

export function getStorageProvider(): StorageProvider {
  const env = parseEnv(process.env);
  if (env.STORAGE_PROVIDER === "s3") {
    if (!env.S3_BUCKET || !env.S3_ACCESS_KEY_ID || !env.S3_SECRET_ACCESS_KEY) {
      throw new ValidationError(
        "STORAGE_PROVIDER=s3 requires S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY",
      );
    }
    return new S3StorageProvider({
      bucket: env.S3_BUCKET,
      region: env.S3_REGION,
      endpoint: env.S3_ENDPOINT,
      accessKeyId: env.S3_ACCESS_KEY_ID,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY,
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
    });
  }

  return new LocalStorageProvider(env.STORAGE_LOCAL_DIR);
}

export { buildTenantStorageKey } from "@/server/storage/keys";
export { LocalStorageProvider } from "@/server/storage/local";
export { S3StorageProvider } from "@/server/storage/s3";
