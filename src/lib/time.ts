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

function assertValidFyStartMonth(fyStartMonth: number): number {
  if (!Number.isInteger(fyStartMonth) || fyStartMonth < 1 || fyStartMonth > 12) {
    throw new Error(`Invalid financialYearStartMonth: ${String(fyStartMonth)}`);
  }
  return fyStartMonth;
}

/**
 * Return the Financial Year start date (`YYYY-MM-DD`) and label evaluated in `Asia/Kolkata`.
 * - For `fyStartMonth === 4` (default): `2026-04-01` -> `{ fyStartDate: "2026-04-01", financialYear: "FY2026-27" }`.
 * - For `fyStartMonth === 1` (calendar year): `2026-06-15` -> `{ fyStartDate: "2026-01-01", financialYear: "FY2026" }`.
 */
export function getFinancialYearStartAndLabel(
  input: Date | string,
  fyStartMonth = 4,
): { fyStartDate: string; financialYear: string } {
  const startMonth = assertValidFyStartMonth(fyStartMonth);
  const ist = toIstDate(input);
  const year = ist.getFullYear();
  const month = ist.getMonth() + 1; // 1–12
  const startYear = month >= startMonth ? year : year - 1;
  const paddedMonth = String(startMonth).padStart(2, "0");
  const financialYear =
    startMonth === 1 ? `FY${startYear}` : `FY${startYear}-${String(startYear + 1).slice(-2)}`;
  return {
    fyStartDate: `${startYear}-${paddedMonth}-01`,
    financialYear,
  };
}

/**
 * Return the Financial Year label evaluated in `Asia/Kolkata`,
 * e.g. `2026-04-01` (month 4) -> `"FY2026-27"`, `2026-06-15` (month 1) -> `"FY2026"`.
 */
export function getIndianFinancialYearLabel(input: Date | string, fyStartMonth = 4): string {
  return getFinancialYearStartAndLabel(input, fyStartMonth).financialYear;
}

/** Format an instant as `YYYY-MM-DD` in `Asia/Kolkata`. */
export function formatIstDate(input: Date | string): string {
  return format(toIstDate(input), "yyyy-MM-dd");
}
