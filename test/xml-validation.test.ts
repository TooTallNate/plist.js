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

  it.each(['not a date', '', '2004Z', '2004-11Z', '2023-02-29T00:00:00Z'])(
    'rejects the invalid date %j',
    text => {
      expect(() => parse(`<plist><date>${text}</date></plist>`)).toThrow();
    },
  );

  it('accepts year zero and fractional seconds in dates', () => {
    expect(parse('<plist><date>0000-12-30T00:00:00.123Z</date></plist>'))
      .toEqual(new Date('0000-12-30T00:00:00.123Z'));
  });
});
