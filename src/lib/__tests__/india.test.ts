import { describe, expect, it } from "vitest";

import {
  computeGstinCheckDigit,
  getIndianStateName,
  isValidIndianPincode,
  isValidIndianStateCode,
  isValidPan,
  normalizeGstin,
  normalizePan,
  validateGstin,
} from "@/lib/india";

function buildValidGstin(prefix14: string): string {
  const check = computeGstinCheckDigit(prefix14);
  if (!check) {
    throw new Error(`Could not compute GSTIN check digit for ${prefix14}`);
  }
  return `${prefix14}${check}`;
}

describe("Indian statutory validation utilities (src/lib/india.ts)", () => {
  it("validates official Indian GST state & UT codes", () => {
    expect(isValidIndianStateCode("24")).toBe(true);
    expect(getIndianStateName("24")).toBe("Gujarat");
    expect(isValidIndianStateCode("27")).toBe(true);
    expect(getIndianStateName("27")).toBe("Maharashtra");
    expect(isValidIndianStateCode("38")).toBe(true);
    expect(getIndianStateName("38")).toBe("Ladakh");
    expect(isValidIndianStateCode("97")).toBe(true);
    expect(getIndianStateName("97")).toBe("Other Territory");

    expect(isValidIndianStateCode("00")).toBe(false);
    expect(isValidIndianStateCode("99")).toBe(false);
    expect(getIndianStateName("99")).toBeNull();
  });

  it("validates and normalizes PAN numbers", () => {
    expect(normalizePan("  abcde1234f ")).toBe("ABCDE1234F");
    expect(isValidPan("ABCDE1234F")).toBe(true);
    expect(isValidPan("abcde1234f")).toBe(true);
    expect(isValidPan("ABCD12345F")).toBe(false);
    expect(isValidPan("ABCDE1234")).toBe(false);
  });

  it("validates GSTIN format, state code match, embedded PAN, and Luhn mod-36 check digit", () => {
    const mhGstin = buildValidGstin("27ABCDE1234F1Z");
    const gjGstin = buildValidGstin("24AAPFU0939F1Z");

    expect(normalizeGstin(` ${mhGstin.toLowerCase()} `)).toBe(mhGstin);
    expect(validateGstin(mhGstin, "27")).toEqual({
      valid: true,
      gstin: mhGstin,
      stateCode: "27",
      pan: "ABCDE1234F",
    });
    expect(validateGstin(gjGstin, "24")).toEqual({
      valid: true,
      gstin: gjGstin,
      stateCode: "24",
      pan: "AAPFU0939F",
    });

    // Well-known official GSTIN format example (verify checksum matches algorithm)
    expect(computeGstinCheckDigit("27AAPFU0939F1Z")).toBe("V");
    expect(validateGstin("27AAPFU0939F1ZV", "27").valid).toBe(true);

    // State code mismatch
    const mismatch = validateGstin(mhGstin, "24");
    expect(mismatch.valid).toBe(false);

    // Single-character tamper fails Luhn mod-36 checksum
    const badCheckChar = mhGstin.endsWith("0") ? "1" : "0";
    const tampered = `${mhGstin.slice(0, 14)}${badCheckChar}`;
    expect(validateGstin(tampered)).toEqual({
      valid: false,
      reason: "GSTIN check digit (Luhn mod-36) is invalid",
    });

    // Malformed length
    expect(validateGstin("27ABCDE1234F").valid).toBe(false);
    // Unknown state code
    expect(validateGstin(buildValidGstin("99ABCDE1234F1Z")).valid).toBe(false);
  });

  it("validates Indian 6-digit pincodes", () => {
    expect(isValidIndianPincode("400001")).toBe(true);
    expect(isValidIndianPincode("560001")).toBe(true);
    expect(isValidIndianPincode("012345")).toBe(false);
    expect(isValidIndianPincode("40001")).toBe(false);
    expect(isValidIndianPincode("4000011")).toBe(false);
  });
});
