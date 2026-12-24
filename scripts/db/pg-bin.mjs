import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

const WINDOWS_PG16_BIN_DIRS = [
  "C:\\Program Files\\PostgreSQL\\16\\bin",
  "C:\\Program Files\\PostgreSQL\\17\\bin",
];

/**
 * Resolve PostgreSQL CLI binary (`pg_dump`, `pg_restore`, `psql`) cross-platform:
 * 1. Explicit `PG_BIN_DIR` env var (e.g., `/usr/lib/postgresql/16/bin` on Linux CI)
 * 2. `PATH`
 * 3. Standard Windows PostgreSQL install directories
 */
export function resolvePgBinary(name) {
  const exeName = process.platform === "win32" ? `${name}.exe` : name;

  const pgBinDir = process.env.PG_BIN_DIR?.trim();
  if (pgBinDir) {
    const candidate = path.join(pgBinDir, exeName);
    if (!existsSync(candidate)) {
      throw new Error(`PG_BIN_DIR is set to "${pgBinDir}", but "${candidate}" does not exist.`);
    }
    return candidate;
  }

  const probe = spawnSync(exeName, ["--version"], {
    stdio: "ignore",
    shell: false,
  });
  if (probe.status === 0) {
    return exeName;
  }

  if (process.platform === "win32") {
    for (const dir of WINDOWS_PG16_BIN_DIRS) {
      const candidate = path.join(dir, exeName);
      if (existsSync(candidate)) {
        return candidate;
      }
    }
  }

  throw new Error(
    `Could not locate PostgreSQL binary "${exeName}". Set PG_BIN_DIR or ensure PostgreSQL 16 client tools are on PATH.`,
  );
}
