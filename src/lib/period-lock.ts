/**
 * Pure date helpers for fiscal period lock and future-posting-date checks.
 * Operates strictly on `YYYY-MM-DD` strings via UTC calendar arithmetic.
 */
export function addCalendarDaysToIsoDate(isoDate: string, days: number): string {
  const [yearStr, monthStr, dayStr] = isoDate.split("-");
  const date = new Date(Date.UTC(Number(yearStr), Number(monthStr) - 1, Number(dayStr)));
  date.setUTCDate(date.getUTCDate() + days);
  const y = String(date.getUTCFullYear()).padStart(4, "0");
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export type PostingDateCheckResult =
  | { allowed: true; maxAllowedDate: string }
  | {
      allowed: false;
      code: "PERIOD_LOCKED";
      booksLockedThrough: string;
      message: string;
    }
  | {
      allowed: false;
      code: "FUTURE_DATE_NOT_ALLOWED";
      maxAllowedDate: string;
      message: string;
    };

export function evaluatePostingDate(params: {
  documentDate: string;
  booksLockedThrough: string | null;
  maxFuturePostingDays: number;
  todayIst: string;
}): PostingDateCheckResult {
  if (params.booksLockedThrough && params.documentDate <= params.booksLockedThrough) {
    return {
      allowed: false,
      code: "PERIOD_LOCKED",
      booksLockedThrough: params.booksLockedThrough,
      message: `PERIOD_LOCKED: Accounting period is locked through ${params.booksLockedThrough}. Choose a later date or unlock the period.`,
    };
  }

  const maxAllowedDate = addCalendarDaysToIsoDate(params.todayIst, params.maxFuturePostingDays);
  if (params.documentDate > maxAllowedDate) {
    return {
      allowed: false,
      code: "FUTURE_DATE_NOT_ALLOWED",
      maxAllowedDate,
      message: `FUTURE_DATE_NOT_ALLOWED: Document date ${params.documentDate} exceeds the company's future posting limit (${maxAllowedDate}).`,
    };
  }

  return { allowed: true, maxAllowedDate };
}
