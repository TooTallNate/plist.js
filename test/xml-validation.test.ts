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

describe('browser parse() of broken XML', () => {
  // A browser's DOMParser returns a document with a <parsererror> instead of
  // throwing. These are the documents that Chrome returns.
  const stubDOMParser = (result: string) =>
    vi.stubGlobal('DOMParser', class {
      parseFromString = () => new DOMParser().parseFromString(result, 'text/xml');
    });
  afterEach(() => vi.unstubAllGlobals());

  it('throws the error instead of reading the part before it', () => {
    stubDOMParser(
      '<string><parsererror xmlns="http://www.w3.org/1999/xhtml"><h3>This page contains the following errors:</h3>' +
      '<div>error on line 1 at column 12: Unexpected end of stream: still inside the root element</div>' +
      '<h3>Below is a rendering of the page up to the first error.</h3></parsererror></string>',
    );
    expect(() => parseBrowser('<string>abc')).toThrow(/Invalid XML: .*line 1 at column 12/);
  });

  it('falls back to OpenStep, like the Node build', () => {
    stubDOMParser(
      '<html xmlns="http://www.w3.org/1999/xhtml"><body><parsererror><h3>This page contains the following errors:</h3>' +
      '<div>error on line 1 at column 3: Unexpected token inside qualified name: 0</div>' +
      '<h3>Below is a rendering of the page up to the first error.</h3></parsererror></body></html>',
    );
    expect(parseBrowser('<0fbd77>')).toEqual(new Uint8Array([0x0f, 0xbd, 0x77]));
  });
});
