// CoreFoundation and the binary format only hold 64-bit integers: signed
// from -2^63, plus unsigned values up to 2^64 - 1. Every reader and writer
// uses these bounds, so XML and binary always agree.
export const MIN_INTEGER = -(2n ** 63n);
export const MAX_INTEGER = 2n ** 64n - 1n;

/** Whether a `bigint` fits a plist integer (`-2^63`..`2^64 - 1`) */
export function isIntegerInRange(value: bigint): boolean {
  return value >= MIN_INTEGER && value <= MAX_INTEGER;
}

/**
 * Whether a `number` is written as a plist integer: a whole number in the
 * 64-bit range. Anything else (fractions, NaN, Infinity and integers beyond
 * 64 bits, which CoreFoundation rejects) is written as a real.
 */
export function isIntegerNumber(value: number): boolean {
  return Number.isInteger(value) && value >= -(2 ** 63) && value < 2 ** 64;
}

/**
 * The value returned for a parsed integer. With `bigint` (the default),
 * integers outside the safe integer range stay an exact `bigint`; otherwise
 * every integer is a (possibly rounded) `number`.
 */
export function toIntegerResult(value: bigint, bigint: boolean): number | bigint {
  const number = Number(value);
  return bigint && !Number.isSafeInteger(number) ? value : number;
}
