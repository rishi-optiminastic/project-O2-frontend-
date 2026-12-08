/** Exact decimal helpers for money that must never pass through a float. */

const MICRO_DIGITS = 6;
const DECIMAL_PATTERN = new RegExp(String.raw`^\d+(\.\d{1,${MICRO_DIGITS}})?$`);

/** A non-negative decimal string as an integer count of millionths, or null when it is not one (or has over 6 decimals). */
export function toMicro(value: string): bigint | null {
  const text = value.trim();
  if (!DECIMAL_PATTERN.test(text)) return null;
  const [whole, frac = ""] = text.split(".");
  return BigInt(whole + frac.padEnd(MICRO_DIGITS, "0"));
}

/** Millionths back to a plain decimal string without trailing zeros ("113.00578"). */
export function fromMicro(micro: bigint): string {
  const digits = micro.toString().padStart(MICRO_DIGITS + 1, "0");
  const whole = digits.slice(0, -MICRO_DIGITS);
  const frac = digits.slice(-MICRO_DIGITS).replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole;
}
