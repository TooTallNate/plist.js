// CoreFoundation and the binary format only hold 64-bit integers: signed
// from -2^63, plus unsigned values up to 2^64 - 1.
const MIN_INTEGER = -(2n ** 63n);
const MAX_INTEGER = 2n ** 64n - 1n;

// 2^64 - 1 has 20 digits, so a longer value (after leading zeros) can never
// be in range. Checking the length first keeps attacker-sized input away from
// BigInt(), which is superlinear in the number of digits.
const MAX_DIGITS = 20;

/**
 * Parse the text of an XML `<integer>`.
 *
 * With `bigint` (the default), this reads the leading decimal number like
 * `parseInt()`, but returns integers outside the safe integer range as an
 * exact `bigint` and throws for values outside the 64-bit range, like
 * CoreFoundation does. Without `bigint`, it is `parseInt(text, 10)`, as in v5.
 */
export function parseXmlInteger(text: string, bigint: boolean): number | bigint {
  if (!bigint) return parseInt(text, 10);

  const match = /^\s*([+-]?)0*(\d+)/.exec(text);
  if (!match) return NaN;

  const [, sign, digits] = match;
  if (digits.length > MAX_DIGITS) {
    throw new Error('Integer overflow: <integer> is outside the 64-bit range');
  }
  const value = BigInt(sign + digits);
  if (value < MIN_INTEGER || value > MAX_INTEGER) {
    throw new Error('Integer overflow: <integer> is outside the 64-bit range');
  }
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : value;
}
