import { describe, expect, it } from "vitest";

import {
  formatIstDate,
  getFinancialYearStartAndLabel,
  getIndianFinancialYearLabel,
} from "@/lib/time";

describe("Indian time and Financial Year utilities (Asia/Kolkata)", () => {
  it("computes Indian FY boundaries for calendar dates", () => {
    expect(getIndianFinancialYearLabel("2026-03-31")).toBe("FY2025-26");
    expect(getIndianFinancialYearLabel("2026-04-01")).toBe("FY2026-27");
    expect(getIndianFinancialYearLabel("2026-12-23")).toBe("FY2026-27");
    expect(getIndianFinancialYearLabel("2027-01-15")).toBe("FY2026-27");
  });

  it("handles IST midnight boundary crossing from UTC instants", () => {
    // 2026-03-31 18:29:59 UTC == 2026-03-31 23:59:59 IST -> FY2025-26
    expect(formatIstDate("2026-03-31T18:29:59Z")).toBe("2026-03-31");
    expect(getIndianFinancialYearLabel("2026-03-31T18:29:59Z")).toBe("FY2025-26");

    // 2026-03-31 18:30:00 UTC == 2026-04-01 00:00:00 IST -> FY2026-27
    expect(formatIstDate("2026-03-31T18:30:00Z")).toBe("2026-04-01");
    expect(getIndianFinancialYearLabel("2026-03-31T18:30:00Z")).toBe("FY2026-27");
  });

  it("throws on invalid date strings", () => {
    expect(() => getIndianFinancialYearLabel("not-a-date")).toThrow("Invalid date input");
  });

  it("supports custom financialYearStartMonth (April, July, January)", () => {
    expect(getFinancialYearStartAndLabel("2026-07-15", 7)).toEqual({
      fyStartDate: "2026-07-01",
      financialYear: "FY2026-27",
    });
    expect(getFinancialYearStartAndLabel("2026-06-15", 7)).toEqual({
      fyStartDate: "2025-07-01",
      financialYear: "FY2025-26",
    });
    expect(getFinancialYearStartAndLabel("2026-06-15", 1)).toEqual({
      fyStartDate: "2026-01-01",
      financialYear: "FY2026",
    });
    expect(getIndianFinancialYearLabel("2026-01-01", 1)).toBe("FY2026");
    expect(getIndianFinancialYearLabel("2025-12-31", 1)).toBe("FY2025");
    expect(() => getIndianFinancialYearLabel("2026-04-01", 13)).toThrow(
      "Invalid financialYearStartMonth",
    );
  });
});
