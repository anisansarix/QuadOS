import { describe, expect, it } from "vitest";

import { addCalendarDaysToIsoDate, evaluatePostingDate } from "@/lib/period-lock";

describe("period-lock date helpers", () => {
  it("adds calendar days cleanly across month and leap-year boundaries", () => {
    expect(addCalendarDaysToIsoDate("2026-04-01", 30)).toBe("2026-05-01");
    expect(addCalendarDaysToIsoDate("2024-02-28", 1)).toBe("2024-02-29");
    expect(addCalendarDaysToIsoDate("2026-12-25", 10)).toBe("2027-01-04");
  });

  it("blocks dates <= booksLockedThrough and allows dates strictly after", () => {
    const blockedEqual = evaluatePostingDate({
      documentDate: "2026-04-30",
      booksLockedThrough: "2026-04-30",
      maxFuturePostingDays: 30,
      todayIst: "2026-12-25",
    });
    expect(blockedEqual.allowed).toBe(false);
    if (!blockedEqual.allowed) expect(blockedEqual.code).toBe("PERIOD_LOCKED");

    const blockedEarlier = evaluatePostingDate({
      documentDate: "2026-03-31",
      booksLockedThrough: "2026-04-30",
      maxFuturePostingDays: 30,
      todayIst: "2026-12-25",
    });
    expect(blockedEarlier.allowed).toBe(false);

    const allowed = evaluatePostingDate({
      documentDate: "2026-05-01",
      booksLockedThrough: "2026-04-30",
      maxFuturePostingDays: 30,
      todayIst: "2026-12-25",
    });
    expect(allowed.allowed).toBe(true);
  });

  it("blocks far-future posting dates beyond maxFuturePostingDays", () => {
    const futureBlocked = evaluatePostingDate({
      documentDate: "2031-01-01",
      booksLockedThrough: null,
      maxFuturePostingDays: 30,
      todayIst: "2026-12-25",
    });
    expect(futureBlocked.allowed).toBe(false);
    if (!futureBlocked.allowed) expect(futureBlocked.code).toBe("FUTURE_DATE_NOT_ALLOWED");

    const exactLimit = evaluatePostingDate({
      documentDate: "2027-01-24",
      booksLockedThrough: null,
      maxFuturePostingDays: 30,
      todayIst: "2026-12-25",
    });
    expect(exactLimit.allowed).toBe(true);
  });
});
