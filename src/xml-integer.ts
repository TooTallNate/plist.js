// CoreFoundation and the binary format only hold 64-bit integers: signed
// from -2^63, plus unsigned values up to 2^64 - 1.
const MIN_INTEGER = -(2n ** 63n);
const MAX_INTEGER = 2n ** 64n - 1n;

// 2^64 - 1 has 20 digits, so a longer value (after leading zeros) can never
// be in range. Checking the length first keeps attacker-sized input away from
// BigInt(), which is superlinear in the number of digits.
const MAX_DIGITS = 20;
const MAX_HEX_DIGITS = 16;

// The whitespace CoreFoundation skips in an <integer> (`isWhitespace()` in
// CFPropertyList.c): ASCII controls, space and DEL, and the Unicode spaces
// U+2000-U+200B, U+202F, U+205F and U+3000.
const WS = '[\\x00-\\x20\\x7f\\u2000-\\u200b\\u202f\\u205f\\u3000]';

// CoreFoundation's `parseIntegerTag()` grammar, with nothing allowed after
// the digits:
//   decimal  S*(-|+)?S*[0-9]+
//   hex      S*(-|+)?S*0[xX][0-9a-fA-F]+
// The whitespace after the sign is only tried when there is a sign, and
// leading zeros are stripped in code, so matching stays linear.
const XML_INTEGER = new RegExp(`^${WS}*(?:([+-])${WS}*)?(?:0[xX]([\\da-fA-F]+)|(\\d+))$`);

/**
 * Parse the text of an XML `<integer>` like CoreFoundation: an optionally
 * signed decimal or `0x` hexadecimal integer in the 64-bit range
 * (`-2^63`..`2^64 - 1`), and nothing else. Anything else throws.
 *
 * With `bigint` (the default), integers outside the safe integer range are
 * returned as an exact `bigint`. Without it, every integer is a `number`,
 * rounded when it is outside the safe integer range.
 */
export function parseXmlInteger(text: string, bigint: boolean): number | bigint {
  const match = XML_INTEGER.exec(text);
  if (!match) {
    throw new Error(
      `Invalid <integer> ${JSON.stringify(text.length > 40 ? `${text.slice(0, 40)}…` : text)}: ` +
        'expected an optionally signed decimal or 0x-prefixed hexadecimal integer',
    );
  }
  const [, sign, hex, decimal] = match;
  const raw = hex ?? decimal;
  const firstNonZero = raw.search(/[^0]/);
  const digits = firstNonZero === -1 ? '0' : raw.slice(firstNonZero);
  if (digits.length > (hex ? MAX_HEX_DIGITS : MAX_DIGITS)) {
    throw new Error('Integer overflow: <integer> is outside the 64-bit range');
  }
  const magnitude = BigInt(hex ? `0x${digits}` : digits);
  const value = sign === '-' ? -magnitude : magnitude;
  if (value < MIN_INTEGER || value > MAX_INTEGER) {
    throw new Error('Integer overflow: <integer> is outside the 64-bit range');
  }
  const number = Number(value);
  return !bigint || Number.isSafeInteger(number) ? number : value;
}

/**
 * Format a `bigint` as the text of an XML `<integer>`. CoreFoundation only
 * reads an `<integer>` from -2^63 up to 2^64 - 1, so anything outside that
 * range throws, like `buildBinary()`. A `bigint` can't become a `<real>`
 * without losing digits.
 */
export function formatXmlInteger(value: bigint): string {
  if (value < MIN_INTEGER || value > MAX_INTEGER) {
    throw new RangeError(`Integer ${value} does not fit in a plist <integer>`);
  }
  return value.toString();
}
