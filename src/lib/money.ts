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
