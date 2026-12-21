import { DOMParser } from '@xmldom/xmldom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parse as parseNode } from '../src/parse.js';
import { parse as parseBrowser } from '../src/parse.browser.js';

describe.each([
  ['Node', parseNode],
  ['browser', parseBrowser],
] as const)('%s XML validation', (_, parse) => {
  beforeEach(() => vi.stubGlobal('DOMParser', DOMParser));
  afterEach(() => vi.unstubAllGlobals());

  it.each(['not a date', '', '2004Z', '2004-11Z'])(
    'rejects the invalid date %j',
    text => {
      expect(() => parse(`<plist><date>${text}</date></plist>`)).toThrow();
    },
  );

  it.each([
    ['2023-02-29T00:00:00Z', '2023-03-01T00:00:00Z'],
    ['2100-02-29T00:00:00Z', '2100-03-01T00:00:00Z'],
    ['2024-04-31T00:00:00Z', '2024-05-01T00:00:00Z'],
    ['2024-11-31T08:00:00Z', '2024-12-01T08:00:00Z'],
    ['2024-01-01T24:00:00Z', '2024-01-02T00:00:00Z'],
    // like CoreFoundation, which reads month 13 as January of the next year
    ['2024-13-01T00:00:00Z', '2025-01-01T00:00:00Z'],
  ])('normalizes the date %j to %j', (text, expected) => {
    expect(parse(`<plist><date>${text}</date></plist>`)).toEqual(new Date(expected));
  });

  it('accepts year zero and fractional seconds in dates', () => {
    expect(parse('<plist><date>0000-12-30T00:00:00.123Z</date></plist>'))
      .toEqual(new Date('0000-12-30T00:00:00.123Z'));
  });
});
