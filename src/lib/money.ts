import Decimal from "decimal.js";

/** Fixed-point decimal scale matching PostgreSQL NUMERIC(18,4). */
export const MONEY_SCALE = 4;
export const DISPLAY_MONEY_SCALE = 2;

const MoneyDecimal = Decimal.clone({
  precision: 28,
  rounding: Decimal.ROUND_HALF_UP,
});

export type MoneyInput = Decimal.Value;

export function toDecimal(value: MoneyInput): Decimal {
  return new MoneyDecimal(value);
}

/** Add exact decimal values and return a NUMERIC(18,4)-scaled string. */
export function addMoney(...values: MoneyInput[]): string {
  const total = values.reduce<Decimal>((acc, value) => acc.plus(toDecimal(value)), toDecimal(0));
  return total.toFixed(MONEY_SCALE);
}

/** Subtract `right` from `left` and return a NUMERIC(18,4)-scaled string. */
export function subtractMoney(left: MoneyInput, right: MoneyInput): string {
  return toDecimal(left).minus(toDecimal(right)).toFixed(MONEY_SCALE);
}

/** Multiply exact decimal values and return a NUMERIC(18,4)-scaled string. */
export function multiplyMoney(left: MoneyInput, right: MoneyInput): string {
  return toDecimal(left).times(toDecimal(right)).toFixed(MONEY_SCALE);
}

/** Format an exact value to 4 decimal places matching DB storage scale. */
export function toStorageScale(value: MoneyInput): string {
  return toDecimal(value).toFixed(MONEY_SCALE);
}

/**
 * Round an invoice grand total to the nearest whole rupee (ROUND_HALF_UP)
 * and return both the rounded total and the signed round-off adjustment.
 */
export function roundToNearestRupee(value: MoneyInput): {
  rounded: string;
  roundOff: string;
} {
  const exact = toDecimal(value);
  const rounded = exact.toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  const roundOff = rounded.minus(exact);

  return {
    rounded: rounded.toFixed(MONEY_SCALE),
    roundOff: roundOff.toFixed(MONEY_SCALE),
  };
}

/**
 * Format an INR decimal value using Indian digit grouping (en-IN),
 * e.g. "1234567.50" -> "12,34,567.50".
 * Formats integer and fractional parts strictly as strings to avoid float drift.
 */
export function formatInrNumber(value: MoneyInput, fractionDigits = DISPLAY_MONEY_SCALE): string {
  const fixed = toDecimal(value).toFixed(fractionDigits);
  const isNegative = fixed.startsWith("-");
  const unsigned = isNegative ? fixed.slice(1) : fixed;
  const parts = unsigned.split(".");
  const integerPart = parts[0] ?? "0";
  const fractionalPart = parts[1];

  const grouped = groupIndianDigits(integerPart);
  const sign = isNegative ? "-" : "";
  return fractionalPart !== undefined ? `${sign}${grouped}.${fractionalPart}` : `${sign}${grouped}`;
}

function groupIndianDigits(digits: string): string {
  if (digits.length <= 3) {
    return digits;
  }
  const lastThree = digits.slice(-3);
  const leading = digits.slice(0, -3);
  const groupedLeading = leading.replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return `${groupedLeading},${lastThree}`;
}

const ONES = [
  "",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen",
] as const;

const TENS = [
  "",
  "",
  "Twenty",
  "Thirty",
  "Forty",
  "Fifty",
  "Sixty",
  "Seventy",
  "Eighty",
  "Ninety",
] as const;

function twoDigitsToWords(n: number): string {
  if (n < 20) return ONES[n] ?? "";
  const ten = Math.floor(n / 10);
  const one = n % 10;
  return one > 0 ? `${TENS[ten] ?? ""} ${ONES[one] ?? ""}` : (TENS[ten] ?? "");
}

function threeDigitsToWords(n: number): string {
  const hundred = Math.floor(n / 100);
  const rest = n % 100;
  if (hundred > 0 && rest > 0) return `${ONES[hundred]} Hundred ${twoDigitsToWords(rest)}`;
  if (hundred > 0) return `${ONES[hundred]} Hundred`;
  return twoDigitsToWords(rest);
}

function integerToIndianWords(numStr: string): string {
  const n = BigInt(numStr);
  if (n === 0n) return "Zero";

  const crore = n / 10_000_000n;
  const lakh = (n % 10_000_000n) / 100_000n;
  const thousand = (n % 100_000n) / 1_000n;
  const rest = Number(n % 1_000n);

  const parts: string[] = [];
  if (crore > 0n) {
    parts.push(`${integerToIndianWords(crore.toString())} Crore`);
  }
  if (lakh > 0n) {
    parts.push(`${twoDigitsToWords(Number(lakh))} Lakh`);
  }
  if (thousand > 0n) {
    parts.push(`${twoDigitsToWords(Number(thousand))} Thousand`);
  }
  if (rest > 0) {
    parts.push(threeDigitsToWords(rest));
  }

  return parts.join(" ");
}

/**
 * Convert an INR amount into Indian numbering words (Thousand, Lakh, Crore)
 * using exact Decimal.js rounding to 2 decimal places (paise).
 */
export function formatInrAmountInWords(value: MoneyInput): string {
  const rounded = toDecimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const isNegative = rounded.isNegative();
  const absFixed = rounded.abs().toFixed(2);
  const parts = absFixed.split(".");
  const rupeesStr = parts[0] ?? "0";
  const paiseNum = Number(parts[1] ?? "0");

  const rupeesWords = integerToIndianWords(rupeesStr);
  const paiseWords = paiseNum > 0 ? twoDigitsToWords(paiseNum) : "";
  const prefix = isNegative ? "Minus " : "";

  if (rupeesStr === "0" && paiseNum === 0) {
    return "Rupees Zero Only";
  }
  if (rupeesStr === "0" && paiseNum > 0) {
    return `${prefix}${paiseWords} Paise Only`;
  }
  if (paiseNum > 0) {
    return `${prefix}Rupees ${rupeesWords} and ${paiseWords} Paise Only`;
  }
  return `${prefix}Rupees ${rupeesWords} Only`;
}
