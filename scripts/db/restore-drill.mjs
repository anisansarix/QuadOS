import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { config as loadEnv } from "dotenv";
import { Pool } from "pg";

import { decryptBufferAes256Gcm, parseEncryptionKey, verifySha256Hex } from "./backup-crypto.mjs";
import { resolvePgBinary } from "./pg-bin.mjs";

loadEnv({ path: ".env.local", override: false, quiet: true });

const REQUIRED_CORE_TABLES = [
  "organizations",
  "companies",
  "sales_invoices",
  "journal_entries",
  "stock_ledger_entries",
  "audit_logs",
  "gst_einvoice_records",
  "document_dispatches",
];

function parseMinRowsSpec(raw) {
  const pairs = [];
  if (!raw) return pairs;
  for (const part of raw.split(",")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const [table, countStr] = trimmed.split("=");
    const safeTable = (table ?? "").trim();
    const minCount = Number((countStr ?? "").trim());
    if (!/^[a-z_][a-z0-9_]*$/i.test(safeTable) || !Number.isFinite(minCount) || minCount < 0) {
      throw new Error(`Invalid --expect-min-rows entry: "${trimmed}"`);
    }
    pairs.push({ table: safeTable, minCount: Math.floor(minCount) });
  }
  return pairs;
}

function parseArgs(argv) {
  let file = "";
  let dir = process.env.BACKUP_DIR || ".quados-backups";
  let expectMinRowsRaw = process.env.RESTORE_EXPECT_MIN_ROWS || "";
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--file" && argv[i + 1]) {
      file = argv[i + 1];
      i += 1;
    } else if (argv[i] === "--dir" && argv[i + 1]) {
      dir = argv[i + 1];
      i += 1;
    } else if (argv[i] === "--expect-min-rows" && argv[i + 1]) {
      expectMinRowsRaw = argv[i + 1];
      i += 1;
    }
  }
  return { file, dir, expectMinRows: parseMinRowsSpec(expectMinRowsRaw) };
}

function findLatestBackup(dirPath) {
  const abs = path.resolve(dirPath);
  if (!existsSync(abs)) {
    throw new Error(`Backup directory does not exist: ${abs}`);
  }
  const candidates = readdirSync(abs)
    .filter((f) => f.endsWith(".dump") || f.endsWith(".dump.enc"))
    .sort()
    .reverse();
  if (candidates.length === 0) {
    throw new Error(`No .dump or .dump.enc backup files found in ${abs}`);
  }
  return path.join(abs, candidates[0]);
}

const { file, dir, expectMinRows } = parseArgs(process.argv.slice(2));
const backupPath = file ? path.resolve(file) : findLatestBackup(dir);
const shaPath = `${backupPath}.sha256`;

if (!existsSync(backupPath)) {
  console.error(`Backup file not found: ${backupPath}`);
  process.exit(1);
}
if (!existsSync(shaPath)) {
  console.error(`Missing SHA-256 manifest: ${shaPath}`);
  process.exit(1);
}

const rawBackup = readFileSync(backupPath);
const expectedHex = readFileSync(shaPath, "utf-8").trim().split(/\s+/)[0] ?? "";
if (!verifySha256Hex(rawBackup, expectedHex)) {
  console.error("SHA-256 checksum mismatch! Backup integrity check failed.");
  process.exit(1);
}

let tempDir = "";
let dumpPathForRestore = backupPath;

try {
  if (backupPath.endsWith(".enc")) {
    const keyRaw = process.env.BACKUP_ENCRYPTION_KEY?.trim();
    if (!keyRaw) {
      throw new Error("BACKUP_ENCRYPTION_KEY is required to decrypt .dump.enc backup");
    }
    const key = parseEncryptionKey(keyRaw);
    const decrypted = decryptBufferAes256Gcm(rawBackup, key);
    tempDir = mkdtempSync(path.join(os.tmpdir(), "quados-restore-drill-"));
    dumpPathForRestore = path.join(tempDir, "decrypted.dump");
    writeFileSync(dumpPathForRestore, decrypted);
  }

  const pgRestoreBin = resolvePgBinary("pg_restore");
  const listRes = spawnSync(pgRestoreBin, ["--list", dumpPathForRestore], {
    stdio: ["ignore", "pipe", "pipe"],
    encoding: "utf-8",
  });
  if (listRes.status !== 0) {
    throw new Error(`pg_restore --list failed (exit ${listRes.status})`);
  }

  const toc = listRes.stdout || "";
  const missingTables = REQUIRED_CORE_TABLES.filter(
    (tbl) => !new RegExp(`TABLE\\s+public\\s+${tbl}\\b`).test(toc),
  );
  if (missingTables.length > 0) {
    throw new Error(`Backup TOC missing core tables: ${missingTables.join(", ")}`);
  }

  const hasRowSecurity = /ROW SECURITY/i.test(toc);
  const hasPolicies = /POLICY/i.test(toc);
  if (!hasRowSecurity || !hasPolicies) {
    throw new Error(
      `Backup TOC missing RLS metadata (rowSecurity=${hasRowSecurity}, policies=${hasPolicies})`,
    );
  }

  let liveRestoreResult = null;
  const drillUrl = process.env.RESTORE_DRILL_DATABASE_URL?.trim();
  if (drillUrl) {
    const parsedDrill = new URL(drillUrl);
    const drillDbName = parsedDrill.pathname.replace(/^\//, "");
    if (!drillDbName.endsWith("_drill") && !drillDbName.endsWith("_restore")) {
      throw new Error(
        `Refusing live restore drill against "${drillDbName}". Target DB name must end with _drill or _restore.`,
      );
    }

    const restoreRes = spawnSync(
      pgRestoreBin,
      ["--clean", "--if-exists", "--no-owner", "--dbname", drillUrl, dumpPathForRestore],
      { stdio: ["ignore", "pipe", "pipe"], encoding: "utf-8" },
    );
    if (restoreRes.status !== 0) {
      throw new Error(
        `Live pg_restore failed (exit ${restoreRes.status}): ${(restoreRes.stderr || "").replace(/:\/\/[^@]+@/g, "://***@").trim()}`,
      );
    }

    const pool = new Pool({ connectionString: drillUrl, max: 1 });
    try {
      const tableCountRes = await pool.query(
        "SELECT COUNT(*)::int AS cnt FROM information_schema.tables WHERE table_schema = 'public'",
      );
      const tableCount = Number(tableCountRes.rows[0]?.cnt ?? 0);
      if (tableCount < 38) {
        throw new Error(`Expected >= 38 public tables after restore, found ${tableCount}`);
      }

      const rlsRes = await pool.query(`
        SELECT relname, relrowsecurity, relforcerowsecurity
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND c.relname IN ('organizations','companies','sales_invoices','journal_entries','stock_ledger_entries','audit_logs','document_dispatches')
      `);
      for (const row of rlsRes.rows) {
        if (!row.relrowsecurity || !row.relforcerowsecurity) {
          throw new Error(`RLS/FORCE RLS missing on restored table: ${row.relname}`);
        }
      }

      const pgbossRes = await pool.query(
        "SELECT 1 FROM information_schema.schemata WHERE schema_name = 'pgboss'",
      );
      if (pgbossRes.rowCount !== 1) {
        throw new Error("pgboss schema missing after restore");
      }

      const verifiedRowCounts = {};
      for (const spec of expectMinRows) {
        const cntRes = await pool.query(`SELECT COUNT(*)::int AS cnt FROM public."${spec.table}"`);
        const actual = Number(cntRes.rows[0]?.cnt ?? 0);
        verifiedRowCounts[spec.table] = actual;
        if (actual < spec.minCount) {
          throw new Error(
            `Restore row-count check failed for ${spec.table}: expected >= ${spec.minCount}, found ${actual}`,
          );
        }
      }

      liveRestoreResult = {
        database: drillDbName,
        publicTableCount: tableCount,
        rlsVerifiedTables: rlsRes.rowCount,
        pgbossSchemaPresent: true,
        verifiedRowCounts,
      };
    } finally {
      await pool.end();
    }
  }

  console.log(
    JSON.stringify({
      status: "ok",
      backupFile: path.basename(backupPath),
      checksumVerified: true,
      decrypted: backupPath.endsWith(".enc"),
      tocCoreTablesVerified: REQUIRED_CORE_TABLES.length,
      tocHasRowSecurity: hasRowSecurity,
      tocHasPolicies: hasPolicies,
      liveRestore: liveRestoreResult,
    }),
  );
} finally {
  if (tempDir) {
    rmSync(tempDir, { recursive: true, force: true });
  }
}
