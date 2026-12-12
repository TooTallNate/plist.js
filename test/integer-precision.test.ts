import { DOMParser } from '@xmldom/xmldom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as node from '../src/index.js';
import * as browser from '../src/index.browser.js';

describe.each([
  ['Node', node],
  ['browser', browser],
] as const)('%s plist integer precision', (_, { build, buildBinary, parse, parseBinary }) => {
  beforeEach(() => vi.stubGlobal('DOMParser', DOMParser));
  afterEach(() => vi.unstubAllGlobals());

  it('preserves signed and unsigned integers across binary and XML round trips', () => {
    const values = [
      Number.MIN_SAFE_INTEGER,
      Number.MAX_SAFE_INTEGER,
      -9007199254740993n,
      9007199254740993n,
      -(2n ** 63n),
      12345678901234567890n,
      2n ** 64n - 1n,
    ];
    const binary = buildBinary(values);
    const decoded = parseBinary(binary);
    expect(decoded).toEqual(values);
    expect(parse(binary)).toEqual(values);

    const xml = build(decoded);
    expect(xml).toContain('<integer>12345678901234567890</integer>');
    expect(parse(xml)).toEqual(values);
    expect(buildBinary(parse(xml))).toEqual(binary);
  });

  it('accepts a signed wide decimal with leading zeros', () => {
    expect(parse('<plist><integer>  +0009007199254740993 </integer></plist>'))
      .toBe(9007199254740993n);
  });
});
