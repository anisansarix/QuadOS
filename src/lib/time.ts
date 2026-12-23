import { TZDate } from "@date-fns/tz";
import { format } from "date-fns";

export const INDIA_TIMEZONE = "Asia/Kolkata";

/**
 * Parse a calendar date string (`YYYY-MM-DD`) or `Date` into an IST `TZDate`
 * so Indian Financial Year boundaries are evaluated in `Asia/Kolkata`.
 */
export function toIstDate(input: Date | string): TZDate {
  if (typeof input === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input)) {
    const parts = input.split("-");
    const year = Number(parts[0]);
    const month = Number(parts[1]);
    const day = Number(parts[2]);
    return new TZDate(year, month - 1, day, 12, 0, 0, INDIA_TIMEZONE);
  }
  const date = typeof input === "string" ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid date input: ${String(input)}`);
  }
  return new TZDate(date.getTime(), INDIA_TIMEZONE);
}

/**
 * Return the Indian Financial Year (April 1 – March 31) label,
 * e.g. `2026-04-01` -> `"FY2026-27"`, `2026-03-31` -> `"FY2025-26"`.
 */
export function getIndianFinancialYearLabel(input: Date | string): string {
  const ist = toIstDate(input);
  const year = ist.getFullYear();
  const month = ist.getMonth() + 1; // 1–12
  const startYear = month >= 4 ? year : year - 1;
  const endYearShort = String(startYear + 1).slice(-2);
  return `FY${startYear}-${endYearShort}`;
}

/** Format an instant as `YYYY-MM-DD` in `Asia/Kolkata`. */
export function formatIstDate(input: Date | string): string {
  return format(toIstDate(input), "yyyy-MM-dd");
}
