import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { config as loadEnv } from "dotenv";

import { encryptBufferAes256Gcm, parseEncryptionKey, sha256Hex } from "./backup-crypto.mjs";
import { resolvePgBinary } from "./pg-bin.mjs";

loadEnv({ path: ".env.local", override: false, quiet: true });

function parseArgs(argv) {
  let outDir = process.env.BACKUP_DIR || ".quados-backups";
  let requireEncryption = process.env.NODE_ENV === "production";
  let uploadS3 = process.env.BACKUP_S3_UPLOAD === "true";
  let retentionDays = Number(process.env.BACKUP_RETENTION_DAYS ?? 30);

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--out-dir" && argv[i + 1]) {
      outDir = argv[i + 1];
      i += 1;
    } else if (arg === "--require-encryption") {
      requireEncryption = true;
    } else if (arg === "--upload-s3") {
      uploadS3 = true;
    } else if (arg === "--retention-days" && argv[i + 1]) {
      retentionDays = Number(argv[i + 1]);
      i += 1;
    }
  }
  return {
    outDir,
    requireEncryption,
    uploadS3,
    retentionDays: Number.isFinite(retentionDays) && retentionDays >= 0 ? retentionDays : 30,
  };
}

async function notifyBackupFailure(message) {
  const webhookUrl = process.env.ALERT_WEBHOOK_URL?.trim();
  if (!webhookUrl) return;
  try {
    await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: `[QuadOS][ERROR] backup.failed: ${message}`,
        quados: {
          severity: "error",
          category: "backup_failed",
          event: "backup.failed",
          message,
          timestamp: new Date().toISOString(),
        },
      }),
    });
  } catch {
    // Best-effort only
  }
}

function pruneOldLocalBackups(dirPath, retentionDays) {
  if (retentionDays <= 0) return 0;
  const cutoffMs = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  let removed = 0;
  for (const name of readdirSync(dirPath)) {
    if (!name.startsWith("quados-") || !name.includes(".dump")) continue;
    const full = path.join(dirPath, name);
    try {
      if (statSync(full).mtimeMs < cutoffMs) {
        rmSync(full, { force: true });
        removed += 1;
      }
    } catch {
      // Ignore individual unlink failures
    }
  }
  return removed;
}

async function uploadBackupToS3({ outputPath, shaPath, safeDbName, finalBytes, shaText }) {
  const bucket = (process.env.BACKUP_S3_BUCKET || process.env.S3_BUCKET || "").trim();
  if (!bucket) {
    throw new Error("S3 upload requested but BACKUP_S3_BUCKET / S3_BUCKET is not set.");
  }
  const region = (process.env.S3_REGION || "auto").trim();
  const endpoint = process.env.S3_ENDPOINT?.trim() || undefined;
  const accessKeyId = process.env.S3_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY?.trim();
  if (!accessKeyId || !secretAccessKey) {
    throw new Error("S3 upload requested but S3_ACCESS_KEY_ID / S3_SECRET_ACCESS_KEY are unset.");
  }
  const forcePathStyle = process.env.S3_FORCE_PATH_STYLE === "true";
  const prefix = (process.env.BACKUP_S3_PREFIX || "backups").replace(/^\/+|\/+$/g, "");
  const baseKey = `${prefix}/${safeDbName}`;

  const { PutObjectCommand, S3Client } = await import("@aws-sdk/client-s3");
  const client = new S3Client({
    region,
    endpoint,
    forcePathStyle,
    credentials: { accessKeyId, secretAccessKey },
  });

  const dumpKey = `${baseKey}/${path.basename(outputPath)}`;
  const shaKey = `${baseKey}/${path.basename(shaPath)}`;

  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: dumpKey,
      Body: finalBytes,
      ContentType: "application/octet-stream",
    }),
  );
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: shaKey,
      Body: Buffer.from(shaText, "utf-8"),
      ContentType: "text/plain; charset=utf-8",
    }),
  );
  return { bucket, dumpKey, shaKey };
}

async function main() {
  const { outDir, requireEncryption, uploadS3, retentionDays } = parseArgs(process.argv.slice(2));
  const connectionUrl = process.env.BACKUP_DATABASE_URL || process.env.DATABASE_MIGRATION_URL;
  if (!connectionUrl) {
    throw new Error("Missing BACKUP_DATABASE_URL or DATABASE_MIGRATION_URL.");
  }

  const encryptionKeyRaw = process.env.BACKUP_ENCRYPTION_KEY?.trim();
  if (requireEncryption && !encryptionKeyRaw) {
    throw new Error(
      "BACKUP_ENCRYPTION_KEY is required in production (or when --require-encryption is passed). Refusing to write an unencrypted dump.",
    );
  }

  const parsedUrl = new URL(connectionUrl);
  const dbName = parsedUrl.pathname.replace(/^\//, "") || "quados";
  const safeDbName = dbName.replace(/[^A-Za-z0-9_-]/g, "_");
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");

  const resolvedOutDir = path.resolve(outDir);
  mkdirSync(resolvedOutDir, { recursive: true });

  const plainDumpPath = path.join(resolvedOutDir, `quados-${safeDbName}-${timestamp}.dump`);
  const pgDumpBin = resolvePgBinary("pg_dump");

  const dumpResult = spawnSync(
    pgDumpBin,
    [
      "--format=custom",
      "--no-owner",
      "--enable-row-security",
      "--file",
      plainDumpPath,
      connectionUrl,
    ],
    {
      stdio: ["ignore", "pipe", "pipe"],
      encoding: "utf-8",
    },
  );

  if (dumpResult.status !== 0) {
    rmSync(plainDumpPath, { force: true });
    const safeStderr = (dumpResult.stderr || "").replace(/:\/\/[^@]+@/g, "://***@").trim();
    throw new Error(`pg_dump failed (exit ${dumpResult.status}): ${safeStderr}`);
  }

  let outputPath = plainDumpPath;
  let encrypted = false;
  let finalBytes;

  if (encryptionKeyRaw) {
    const key = parseEncryptionKey(encryptionKeyRaw);
    const plainBytes = readFileSync(plainDumpPath);
    const encryptedBytes = encryptBufferAes256Gcm(plainBytes, key);
    const encPath = `${plainDumpPath}.enc`;
    writeFileSync(encPath, encryptedBytes);
    rmSync(plainDumpPath, { force: true });
    outputPath = encPath;
    encrypted = true;
    finalBytes = encryptedBytes;
  } else {
    finalBytes = readFileSync(plainDumpPath);
  }

  const digest = sha256Hex(finalBytes);
  const shaPath = `${outputPath}.sha256`;
  const shaText = `${digest}  ${path.basename(outputPath)}\n`;
  writeFileSync(shaPath, shaText, "utf-8");

  let s3Upload = null;
  if (uploadS3) {
    s3Upload = await uploadBackupToS3({ outputPath, shaPath, safeDbName, finalBytes, shaText });
  }

  const prunedFiles = pruneOldLocalBackups(resolvedOutDir, retentionDays);

  console.log(
    JSON.stringify({
      outputPath,
      checksumPath: shaPath,
      database: dbName,
      encrypted,
      bytes: finalBytes.byteLength,
      sha256: digest,
      s3Upload,
      prunedFiles,
    }),
  );
}

main().catch(async (err) => {
  const msg = err instanceof Error ? err.message : String(err);
  console.error(msg);
  await notifyBackupFailure(msg);
  process.exit(1);
});
