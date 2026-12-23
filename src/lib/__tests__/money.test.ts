import { describe, expect, it } from "vitest";

import {
  addMoney,
  formatInrAmountInWords,
  formatInrNumber,
  multiplyMoney,
  roundToNearestRupee,
  subtractMoney,
  toStorageScale,
} from "@/lib/money";

describe("money utilities (Decimal.js / NUMERIC(18,4))", () => {
  it("avoids binary floating-point drift on 0.1 + 0.2", () => {
    expect(addMoney("0.1", "0.2")).toBe("0.3000");
    expect(addMoney(0.1, 0.2)).toBe("0.3000");
  });

  it("maintains exact 4-decimal storage precision across arithmetic", () => {
    expect(toStorageScale("125.5")).toBe("125.5000");
    expect(subtractMoney("100.0000", "0.0001")).toBe("99.9999");
    expect(multiplyMoney("12.3456", "3")).toBe("37.0368");
  });

  it("rounds to nearest rupee with signed roundOff adjustment (positive, negative, halfway)", () => {
    expect(roundToNearestRupee("100.49")).toEqual({
      rounded: "100.0000",
      roundOff: "-0.4900",
    });
    expect(roundToNearestRupee("100.50")).toEqual({
      rounded: "101.0000",
      roundOff: "0.5000",
    });
    expect(roundToNearestRupee("100.75")).toEqual({
      rounded: "101.0000",
      roundOff: "0.2500",
    });
    expect(roundToNearestRupee("-100.50")).toEqual({
      rounded: "-101.0000",
      roundOff: "-0.5000",
    });
    expect(roundToNearestRupee("250.0000")).toEqual({
      rounded: "250.0000",
      roundOff: "0.0000",
    });
  });

  it("formats INR values using Indian digit grouping (en-IN)", () => {
    expect(formatInrNumber("1234567.50")).toBe("12,34,567.50");
    expect(formatInrNumber("999.00")).toBe("999.00");
    expect(formatInrNumber("1000.00")).toBe("1,000.00");
    expect(formatInrNumber("-12345678.90")).toBe("-1,23,45,678.90");
    expect(formatInrNumber("1234.5678", 4)).toBe("1,234.5678");
  });

  it("converts INR amounts to Indian words (Thousand, Lakh, Crore, Paise)", () => {
    expect(formatInrAmountInWords("0")).toBe("Rupees Zero Only");
    expect(formatInrAmountInWords("0.50")).toBe("Fifty Paise Only");
    expect(formatInrAmountInWords("1000.00")).toBe("Rupees One Thousand Only");
    expect(formatInrAmountInWords("123456.50")).toBe(
      "Rupees One Lakh Twenty Three Thousand Four Hundred Fifty Six and Fifty Paise Only",
    );
    expect(formatInrAmountInWords("25000000.00")).toBe("Rupees Two Crore Fifty Lakh Only");
  });
});
