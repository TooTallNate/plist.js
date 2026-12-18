// CoreFoundation and the binary format only hold 64-bit integers: signed
// from -2^63, plus unsigned values up to 2^64 - 1.
const MIN_INTEGER = -(2n ** 63n);
const MAX_INTEGER = 2n ** 64n - 1n;

// 2^64 - 1 has 20 digits, so a longer value (after leading zeros) can never
// be in range. Checking the length first keeps attacker-sized input away from
// BigInt(), which is superlinear in the number of digits.
const MAX_DIGITS = 20;
const MAX_HEX_DIGITS = 16;

// CoreFoundation also reads hexadecimal integers, e.g. `0x1F` or `-0x1F`.
const HEX_INTEGER = /^\s*([+-]?)0x0*([\da-f]+)/i;

/**
 * Parse the text of an XML `<integer>`.
 *
 * With `bigint` (the default), this reads the leading decimal or hexadecimal
 * number like `parseInt()`, but returns integers outside the safe integer range
 * as an exact `bigint` and throws for values outside the 64-bit range, like
 * CoreFoundation does. Without `bigint`, it is `parseInt()`, as in v5.
 */
export function parseXmlInteger(text: string, bigint: boolean): number | bigint {
  if (text.includes('_')) throw new Error('Invalid XML integer: underscores are not supported');
  const hexMatch = HEX_INTEGER.exec(text);
  if (!bigint) return parseInt(text, hexMatch ? 16 : 10);

  const match = hexMatch ?? /^\s*([+-]?)0*(\d+)/.exec(text);
  if (!match) return NaN;

  const [, sign, digits] = match;
  if (digits.length > (hexMatch ? MAX_HEX_DIGITS : MAX_DIGITS)) {
    throw new Error('Integer overflow: <integer> is outside the 64-bit range');
  }
  const magnitude = BigInt(hexMatch ? `0x${digits}` : digits);
  const value = sign === '-' ? -magnitude : magnitude;
  if (value < MIN_INTEGER || value > MAX_INTEGER) {
    throw new Error('Integer overflow: <integer> is outside the 64-bit range');
  }
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : value;
}
