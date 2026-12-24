import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { config as loadEnv } from "dotenv";

import { encryptBufferAes256Gcm, parseEncryptionKey, sha256Hex } from "./backup-crypto.mjs";
import { resolvePgBinary } from "./pg-bin.mjs";

loadEnv({ path: ".env.local", override: false, quiet: true });

function parseArgs(argv) {
  let outDir = process.env.BACKUP_DIR || ".quados-backups";
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--out-dir" && argv[i + 1]) {
      outDir = argv[i + 1];
      i += 1;
    }
  }
  return { outDir };
}

const { outDir } = parseArgs(process.argv.slice(2));
const connectionUrl = process.env.BACKUP_DATABASE_URL || process.env.DATABASE_MIGRATION_URL;
if (!connectionUrl) {
  console.error("Missing BACKUP_DATABASE_URL or DATABASE_MIGRATION_URL.");
  process.exit(1);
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
  console.error(`pg_dump failed (exit ${dumpResult.status}).`);
  if (dumpResult.stderr) {
    console.error(dumpResult.stderr.replace(/:\/\/[^@]+@/g, "://***@").trim());
  }
  process.exit(dumpResult.status ?? 1);
}

const encryptionKeyRaw = process.env.BACKUP_ENCRYPTION_KEY?.trim();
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
writeFileSync(shaPath, `${digest}  ${path.basename(outputPath)}\n`, "utf-8");

console.log(
  JSON.stringify({
    outputPath,
    checksumPath: shaPath,
    database: dbName,
    encrypted,
    bytes: finalBytes.byteLength,
    sha256: digest,
  }),
);
