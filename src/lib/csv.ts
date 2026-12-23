export interface CsvCellOptions {
  /** Mark pure signed numeric values (e.g. "-150.0000") so negative numbers are not prefixed with `'`. */
  numeric?: boolean;
}

export type CsvCellValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | { value: string | number | null | undefined; numeric?: boolean };

const FORMULA_LEADING_CHARS = new Set(["=", "+", "-", "@", "\t", "\r"]);
const SIGNED_DECIMAL_RE = /^-?\d+(?:\.\d+)?$/;

/**
 * Neutralize spreadsheet formula injection (OWASP CSV Injection):
 * prefixes strings starting with =, +, -, @, tab, or CR with a single quote `'`.
 * Pure signed numeric values passed with `numeric: true` are preserved unchanged.
 */
export function sanitizeCsvCell(raw: CsvCellValue): string {
  if (raw === null || raw === undefined) return "";

  let value: string;
  let isNumeric = false;

  if (typeof raw === "object") {
    if (raw.value === null || raw.value === undefined) return "";
    value = String(raw.value);
    isNumeric = Boolean(raw.numeric);
  } else if (typeof raw === "number") {
    value = String(raw);
    isNumeric = true;
  } else {
    value = String(raw);
  }

  if (value.length === 0) return "";

  if (isNumeric && SIGNED_DECIMAL_RE.test(value.trim())) {
    return value.trim();
  }

  const firstRaw = value[0] ?? "";
  const firstTrimmed = value.trimStart()[0] ?? "";
  if (FORMULA_LEADING_CHARS.has(firstRaw) || FORMULA_LEADING_CHARS.has(firstTrimmed)) {
    return `'${value}`;
  }

  return value;
}

function escapeRfc4180(cell: string): string {
  if (cell.includes('"') || cell.includes(",") || cell.includes("\n") || cell.includes("\r")) {
    return `"${cell.replaceAll('"', '""')}"`;
  }
  return cell;
}

/**
 * Serialize tabular rows to RFC-4180 CSV with formula-injection neutralization
 * and optional UTF-8 BOM for clean Excel opening on Windows.
 */
export function serializeCsv(
  headers: readonly string[],
  rows: ReadonlyArray<ReadonlyArray<CsvCellValue>>,
  options?: { includeBom?: boolean },
): string {
  const headerLine = headers.map((h) => escapeRfc4180(sanitizeCsvCell(h))).join(",");
  const dataLines = rows.map((row) =>
    row.map((cell) => escapeRfc4180(sanitizeCsvCell(cell))).join(","),
  );
  const csv = [headerLine, ...dataLines].join("\r\n") + "\r\n";
  return options?.includeBom ? `\uFEFF${csv}` : csv;
}
