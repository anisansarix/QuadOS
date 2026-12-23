import { z } from "zod";

export const INDIAN_STATE_CODES = {
  "01": "Jammu and Kashmir",
  "02": "Himachal Pradesh",
  "03": "Punjab",
  "04": "Chandigarh",
  "05": "Uttarakhand",
  "06": "Haryana",
  "07": "Delhi",
  "08": "Rajasthan",
  "09": "Uttar Pradesh",
  "10": "Bihar",
  "11": "Sikkim",
  "12": "Arunachal Pradesh",
  "13": "Nagaland",
  "14": "Manipur",
  "15": "Mizoram",
  "16": "Tripura",
  "17": "Meghalaya",
  "18": "Assam",
  "19": "West Bengal",
  "20": "Jharkhand",
  "21": "Odisha",
  "22": "Chhattisgarh",
  "23": "Madhya Pradesh",
  "24": "Gujarat",
  "25": "Daman and Diu",
  "26": "Dadra and Nagar Haveli and Daman and Diu",
  "27": "Maharashtra",
  "28": "Andhra Pradesh (Old)",
  "29": "Karnataka",
  "30": "Goa",
  "31": "Lakshadweep",
  "32": "Kerala",
  "33": "Tamil Nadu",
  "34": "Puducherry",
  "35": "Andaman and Nicobar Islands",
  "36": "Telangana",
  "37": "Andhra Pradesh",
  "38": "Ladakh",
  "97": "Other Territory",
} as const;

export type IndianStateCode = keyof typeof INDIAN_STATE_CODES;

const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const GSTIN_FORMAT_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const PINCODE_REGEX = /^[1-9][0-9]{5}$/;
const GSTIN_CHARSET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

export function isValidIndianStateCode(code: string): code is IndianStateCode {
  return Object.prototype.hasOwnProperty.call(INDIAN_STATE_CODES, code);
}

export function getIndianStateName(code: string): string | null {
  return isValidIndianStateCode(code) ? INDIAN_STATE_CODES[code] : null;
}

export function normalizePan(pan: string): string {
  return pan.trim().toUpperCase();
}

export function isValidPan(pan: string): boolean {
  return PAN_REGEX.test(normalizePan(pan));
}

export function normalizeGstin(gstin: string): string {
  return gstin.trim().toUpperCase();
}

/**
 * Compute the official GSTIN Luhn mod-36 check digit over the first 14 characters.
 */
export function computeGstinCheckDigit(prefix14: string): string | null {
  const normalized = normalizeGstin(prefix14);
  if (normalized.length !== 14) {
    return null;
  }

  const modulus = GSTIN_CHARSET.length; // 36
  let sum = 0;

  for (let i = 0; i < 14; i++) {
    const ch = normalized[i];
    const codePoint = ch ? GSTIN_CHARSET.indexOf(ch) : -1;
    if (codePoint === -1) {
      return null;
    }

    const factor = i % 2 === 0 ? 1 : 2;
    const product = codePoint * factor;
    sum += Math.floor(product / modulus) + (product % modulus);
  }

  const remainder = sum % modulus;
  const checkCodePoint = (modulus - remainder) % modulus;
  return GSTIN_CHARSET[checkCodePoint] ?? null;
}

export type GstinValidationResult =
  | { valid: true; gstin: string; stateCode: IndianStateCode; pan: string }
  | { valid: false; reason: string };

export function validateGstin(gstin: string, expectedStateCode?: string): GstinValidationResult {
  const normalized = normalizeGstin(gstin);
  if (!GSTIN_FORMAT_REGEX.test(normalized)) {
    return { valid: false, reason: "GSTIN must match the 15-character Indian GSTIN format" };
  }

  const stateCode = normalized.slice(0, 2);
  if (!isValidIndianStateCode(stateCode)) {
    return { valid: false, reason: `Unknown Indian GST state code: ${stateCode}` };
  }

  if (expectedStateCode !== undefined && stateCode !== expectedStateCode) {
    return {
      valid: false,
      reason: `GSTIN state code (${stateCode}) does not match branch state code (${expectedStateCode})`,
    };
  }

  const pan = normalized.slice(2, 12);
  if (!isValidPan(pan)) {
    return { valid: false, reason: "Embedded PAN segment inside GSTIN is invalid" };
  }

  const expectedCheckDigit = computeGstinCheckDigit(normalized.slice(0, 14));
  const actualCheckDigit = normalized[14];
  if (!expectedCheckDigit || actualCheckDigit !== expectedCheckDigit) {
    return { valid: false, reason: "GSTIN check digit (Luhn mod-36) is invalid" };
  }

  return { valid: true, gstin: normalized, stateCode, pan };
}

export function isValidIndianPincode(pincode: string): boolean {
  return PINCODE_REGEX.test(pincode.trim());
}

export const indianStateCodeSchema = z
  .string()
  .trim()
  .refine(isValidIndianStateCode, "Invalid Indian GST state code");

export const panSchema = z
  .string()
  .transform(normalizePan)
  .refine(isValidPan, "Invalid PAN format (expected AAAAA9999A)");

export const gstinSchema = z
  .string()
  .transform(normalizeGstin)
  .superRefine((val, ctx) => {
    const result = validateGstin(val);
    if (!result.valid) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: result.reason });
    }
  });

export const indianPincodeSchema = z
  .string()
  .trim()
  .refine(isValidIndianPincode, "Invalid Indian 6-digit pincode");
