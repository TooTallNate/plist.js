import { DOMParser } from '@xmldom/xmldom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parse as parseNode } from '../src/parse.js';
import { parse as parseBrowser } from '../src/parse.browser.js';

describe.each([
  ['Node', parseNode],
  ['browser', parseBrowser],
] as const)('%s XML real parsing', (_, parse) => {
  beforeEach(() => vi.stubGlobal('DOMParser', DOMParser));
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['nan', NaN],
    ['inf', Infinity],
    ['+inf', Infinity],
    ['-inf', -Infinity],
    ['infinity', Infinity],
    ['-infinity', -Infinity],
    ['<![CDATA[+InFiNiTy]]>', Infinity],
  ] as const)('accepts %s', (text, expected) => {
    expect(parse(`<plist><real>${text}</real></plist>`)).toBe(expected);
  });

  it.each(['+nan', '-nan', 'nan(1)', 'inf junk', '1.5junk', ' '])('rejects %j', text => {
    expect(() => parse(`<plist><real>${text}</real></plist>`)).toThrow(/Invalid plist real/);
  });

  it('accepts signed decimals with exponents', () => {
    expect(parse('<plist><real> -.25E+2 </real></plist>')).toBe(-25);
    expect(parse('<plist><real>-0.0</real></plist>')).toBe(-0);
  });
});
