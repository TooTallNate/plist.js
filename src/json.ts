import { isUint8Array } from './is.js';

export interface JsonReplacerOptions {
  /**
   * How to write a `bigint`:
   *
   * - `'string'` (default): as a decimal string, e.g. `"18446744073709551615"`.
   *   This works everywhere, and `JSON.parse()` reads it back without losing
   *   precision (`BigInt(str)` turns it back into a `bigint`).
   * - `'number'`: as an exact JSON number, e.g. `18446744073709551615`, using
   *   `JSON.rawJSON()`. Throws if the runtime doesn't have `JSON.rawJSON()`.
   *   Note that `JSON.parse()` reads a number this large back as a rounded
   *   `number`, so this is for consumers that read 64-bit integers exactly.
   */
  bigint?: 'string' | 'number';
}

type JsonReplacer = (this: unknown, key: string, value: unknown) => unknown;

const rawJSON = (JSON as { rawJSON?: (text: string) => unknown }).rawJSON;

/**
 * Encode bytes as base64 in chunks, so large data doesn't build the binary
 * string one character at a time or overflow the argument limit.
 */
function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000) as unknown as number[]);
  }
  return btoa(binary);
}

/**
 * Creates a replacer for `JSON.stringify()` that can write any plist value:
 *
 * - a `bigint` becomes a string, or an exact number with `{ bigint: 'number' }`;
 * - `<data>` (a `Uint8Array`, including a Node.js `Buffer`) becomes a base64
 *   string, like `<data>` in an XML plist;
 * - everything else is left alone (a `Date` is already an ISO 8601 string,
 *   from `Date.prototype.toJSON()`).
 *
 * ```ts
 * JSON.stringify(parse(xml), createJsonReplacer({ bigint: 'number' }));
 * ```
 */
export function createJsonReplacer(opts: JsonReplacerOptions = {}): JsonReplacer {
  const bigint = opts.bigint ?? 'string';
  if (bigint !== 'string' && bigint !== 'number') {
    throw new TypeError(`Invalid bigint option: ${String(bigint)}`);
  }
  if (bigint === 'number' && typeof rawJSON !== 'function') {
    throw new TypeError("{ bigint: 'number' } needs JSON.rawJSON(), which this runtime doesn't have");
  }
  return function (this: unknown, key: string, value: unknown): unknown {
    if (typeof value === 'bigint') {
      return bigint === 'number' ? rawJSON!(String(value)) : String(value);
    }
    if (typeof value === 'object' && value !== null) {
      if (isUint8Array(value)) return toBase64(value);
      // JSON.stringify() calls toJSON() before the replacer, and a Node.js
      // Buffer's toJSON() returns { type: 'Buffer', data: [...] }. Look at the
      // original value on the holder to catch that.
      if (!Array.isArray(value) && typeof this === 'object' && this !== null) {
        const original = (this as Record<string, unknown>)[key];
        if (original !== value && isUint8Array(original)) return toBase64(original);
      }
    }
    return value;
  };
}

/**
 * A replacer for `JSON.stringify()` that writes a `bigint` as a decimal
 * string and `<data>` as base64. Same as `createJsonReplacer()`.
 *
 * ```ts
 * JSON.stringify(parse(xml), jsonReplacer);
 * ```
 */
export const jsonReplacer: JsonReplacer = createJsonReplacer();
