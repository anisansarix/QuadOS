import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

import { NotFoundError, ValidationError } from "@/server/http/errors";
import type { StorageObjectInput, StorageObjectRef, StorageProvider } from "@/server/storage";
import { buildTenantStorageKey } from "@/server/storage/keys";

export interface S3StorageConfig {
  bucket: string;
  region: string;
  endpoint?: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle?: boolean;
}

export class S3StorageProvider implements StorageProvider {
  readonly providerName = "s3" as const;
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(config: S3StorageConfig) {
    if (!config.bucket || !config.accessKeyId || !config.secretAccessKey) {
      throw new ValidationError(
        "S3 storage requires S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY",
      );
    }
    this.bucket = config.bucket;
    this.client = new S3Client({
      region: config.region || "auto",
      endpoint: config.endpoint,
      forcePathStyle: config.forcePathStyle ?? false,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
    });
  }

  async putObject(input: StorageObjectInput): Promise<{ storageKey: string; provider: string }> {
    const storageKey = buildTenantStorageKey(input.organizationId, input.relativeKey);
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: storageKey,
        Body: input.body,
        ContentType: input.contentType,
      }),
    );
    return { storageKey, provider: this.providerName };
  }

  async getObject(ref: StorageObjectRef): Promise<Buffer> {
    const storageKey = buildTenantStorageKey(ref.organizationId, ref.relativeKey);
    let response;
    try {
      response = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: storageKey,
        }),
      );
    } catch (err) {
      const e = err as { name?: string; $metadata?: { httpStatusCode?: number } };
      if (e?.name === "NoSuchKey" || e?.$metadata?.httpStatusCode === 404) {
        throw new NotFoundError("Stored object not found");
      }
      throw err;
    }
    if (!response.Body) {
      throw new NotFoundError("Stored object body missing");
    }
    const bytes = await response.Body.transformToByteArray();
    return Buffer.from(bytes);
  }

  async deleteObject(ref: StorageObjectRef): Promise<void> {
    const storageKey = buildTenantStorageKey(ref.organizationId, ref.relativeKey);
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: storageKey,
      }),
    );
  }
}
