import { DOMParser } from '@xmldom/xmldom';
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import * as node from '../src/index.js';
import * as browser from '../src/index.browser.js';
import type { PlistValue, PlistValueWithBigInt, PlistValueWithoutBigInt } from '../src/index.js';

// CoreFoundation's parseIntegerTag() rejects anything after the digits
const malformed = [
  '1_0', '0x1_0', '1.5', '1e3', '1abc', '0x1g', '0xg', '5-', '0x', '-0x', '+', '-', '+-1', '--1',
  '1 2', '12 ', '12\n', '0x 1', '0b101', '0o17', 'NaN', 'Infinity', '\u0661\u0662', '\u00a012',
];
// Whitespace before the sign and between the sign and the digits is skipped
const wellFormed: [string, number][] = [
  ['\n\t 42', 42],
  ['+ 5', 5],
  ['- \t0x1F', -31],
  ['\u300012', 12],
  ['\u2003-\u200b7', -7],
  ['-0', 0],
  ['0x000', 0],
  ['000', 0],
];

const wide = [
  Number.MIN_SAFE_INTEGER,
  Number.MAX_SAFE_INTEGER,
  -9007199254740993n,
  9007199254740993n,
  -(2n ** 63n),
  12345678901234567890n,
  2n ** 64n - 1n,
];

describe.each([
  ['Node', node],
  ['browser', browser],
] as const)('%s plist integer precision', (_, { build, buildBinary, parse, parseBinary }) => {
  beforeEach(() => vi.stubGlobal('DOMParser', DOMParser));
  afterEach(() => vi.unstubAllGlobals());

  describe.each([
    ['by default', undefined],
    ['with { bigint: true }', { bigint: true }],
  ] as const)('%s', (_, opts) => {
    it('preserves signed and unsigned integers across binary and XML round trips', () => {
      const binary = buildBinary(wide);
      const decoded = parseBinary(binary, opts);
      expect(decoded).toEqual(wide);
      expect(parse(binary, opts)).toEqual(wide);
      expect(parse(binary.buffer as ArrayBuffer, opts)).toEqual(wide);

      const xml = build(decoded);
      expect(xml).toContain('<integer>12345678901234567890</integer>');
      expect(parse(xml, opts)).toEqual(wide);
      expect(buildBinary(parse(xml, opts))).toEqual(binary);
    });

    it('keeps safe integers as numbers', () => {
      expect(parse('<plist><integer>42</integer></plist>', opts)).toBe(42);
      expect(parse('<plist><integer>-9007199254740991</integer></plist>', opts)).toBe(
        -9007199254740991,
      );
      expect(parseBinary(buildBinary(2 ** 40), opts)).toBe(2 ** 40);
    });

    it('accepts a signed wide decimal with leading zeros', () => {
      expect(parse('<plist><integer>  +0009007199254740993</integer></plist>', opts)).toBe(
        9007199254740993n,
      );
      expect(parse(`<plist><integer>${'0'.repeat(1000)}18446744073709551615</integer></plist>`, opts))
        .toBe(2n ** 64n - 1n);
    });

    it('parses hexadecimal XML integers like CoreFoundation', () => {
      expect(parse('<plist><integer>0x1F</integer></plist>', opts)).toBe(31);
      expect(parse('<plist><integer>0X0000001f</integer></plist>', opts)).toBe(31);
      expect(parse('<plist><integer>-0x10</integer></plist>', opts)).toBe(-16);
      expect(parse('<plist><integer>0xFFFFFFFFFFFFFFFF</integer></plist>', opts)).toBe(
        2n ** 64n - 1n,
      );
      expect(() => parse('<plist><integer>0x10000000000000000</integer></plist>', opts))
        .toThrow(/outside the 64-bit range/);
      expect(() => parse('<plist><integer>-0x8000000000000001</integer></plist>', opts))
        .toThrow(/outside the 64-bit range/);
    });

    it.each(malformed)('rejects a malformed XML integer like CoreFoundation: %j', text => {
      expect(() => parse(`<plist><integer>${text}</integer></plist>`, opts)).toThrow(/Invalid <integer>/);
    });

    it.each(wellFormed)('accepts CoreFoundation whitespace and signs: %j', (text, expected) => {
      expect(parse(`<plist><integer>${text}</integer></plist>`, opts)).toBe(expected);
    });

    it('rejects XML integers outside the 64-bit range like CoreFoundation', () => {
      expect(() => parse('<plist><integer>18446744073709551616</integer></plist>', opts))
        .toThrow(/outside the 64-bit range/);
      expect(() => parse('<plist><integer>-9223372036854775809</integer></plist>', opts))
        .toThrow(/outside the 64-bit range/);
      expect(() => parse('<plist><integer>99999999999999999999</integer></plist>', opts))
        .toThrow(/outside the 64-bit range/);
    });

    // BigInt() parsing is superlinear in the digit count, so a huge
    // <integer> must be rejected before it reaches BigInt()
    it('rejects huge XML integers quickly', () => {
      const xml = `<plist><integer>${'9'.repeat(4_000_000)}</integer></plist>`;
      const start = performance.now();
      expect(() => parse(xml, opts)).toThrow(/outside the 64-bit range/);
      expect(performance.now() - start).toBeLessThan(1000);
    });
  });

  describe('with { bigint: false }', () => {
    const opts = { bigint: false } as const;

    it('rejects XML integers outside the 64-bit range like CoreFoundation', () => {
      expect(() => parse(`<plist><integer>${'9'.repeat(400)}</integer></plist>`, opts))
        .toThrow(/outside the 64-bit range/);
      expect(() => parse('<plist><integer>18446744073709551616</integer></plist>', opts))
        .toThrow(/outside the 64-bit range/);
      expect(() => parse('<plist><integer>-0x8000000000000001</integer></plist>', opts))
        .toThrow(/outside the 64-bit range/);
    });

    it('returns numbers', () => {
      const binary = buildBinary(wide);
      const decoded = parseBinary(binary, opts) as unknown[];
      for (const v of decoded) expect(typeof v).toBe('number');
      expect(decoded[6]).toBe(2 ** 64);
      expect(parse(binary, opts)).toEqual(decoded);
      expect(parse('<plist><integer>12345678901234567890</integer></plist>', opts)).toBe(
        12345678901234567890,
      );
      expect(parse('<plist><integer>18446744073709551615</integer></plist>', opts)).toBe(2 ** 64);
      expect(parse('<plist><integer>-0x1F</integer></plist>', opts)).toBe(-31);
    });

    it.each(malformed)('rejects a malformed XML integer like CoreFoundation: %j', text => {
      expect(() => parse(`<plist><integer>${text}</integer></plist>`, opts)).toThrow(/Invalid <integer>/);
    });

    it.each(wellFormed)('accepts CoreFoundation whitespace and signs: %j', (text, expected) => {
      expect(parse(`<plist><integer>${text}</integer></plist>`, opts)).toBe(expected);
    });
  });

  // Compile-time checks: the arrow functions never run
  it('types the result by the bigint option', () => {
    expectTypeOf(() => parse('')).returns.toEqualTypeOf<PlistValue>();
    expectTypeOf(() => parse('', { bigint: true })).returns.toEqualTypeOf<PlistValue>();
    expectTypeOf(() => parse('', { bigint: false })).returns.toEqualTypeOf<PlistValueWithoutBigInt>();
    expectTypeOf(() => parseBinary(new Uint8Array())).returns.toEqualTypeOf<PlistValue>();
    expectTypeOf(() => parseBinary(new Uint8Array(), { bigint: false })).returns.toEqualTypeOf<PlistValueWithoutBigInt>();
    expectTypeOf<PlistValueWithBigInt>().toEqualTypeOf<PlistValue>();
    expectTypeOf<bigint>().toMatchTypeOf<PlistValue>();
  });
});
