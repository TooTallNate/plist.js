import { runInNewContext } from 'node:vm';
import { describe, it, expect } from 'vitest';
import { build, buildBinary, parse, parseBinary } from '../src/index.js';
import { build as buildBrowser, parse as parseBrowser } from '../src/index.browser.js';
import type { PlistValue } from '../src/index.js';

// Values from another realm (vm context, iframe, worker) fail `instanceof`
// checks against this realm's constructors, but must be handled the same as
// local ones.
const foreign = () =>
  runInNewContext(`({
    date: new Date(Date.UTC(2020, 0, 2, 3, 4, 5)),
    buffer: new Uint8Array([1, 2, 3]).buffer,
    bytes: new Uint8Array([4, 5]),
  })`) as { date: Date; buffer: ArrayBuffer; bytes: Uint8Array };

// Objects that claim to be a Date or ArrayBuffer through Symbol.toStringTag,
// but aren't, are plain dicts.
const impostors = {
  date: { [Symbol.toStringTag]: 'Date' },
  buffer: { [Symbol.toStringTag]: 'ArrayBuffer' },
} as unknown as PlistValue;

// Same for objects that only inherit from Date.prototype / ArrayBuffer.prototype
// (they pass `instanceof` but have no date or bytes, so getTime() would throw).
const fakes = () =>
  ({ date: Object.create(Date.prototype), buffer: Object.create(ArrayBuffer.prototype) }) as unknown as PlistValue;

describe('cross-realm values', () => {
  it('the test values really are from another realm', () => {
    const v = foreign();
    expect(v.date instanceof Date).toBe(false);
    expect(v.buffer instanceof ArrayBuffer).toBe(false);
    expect(v.bytes instanceof Uint8Array).toBe(false);
  });

  for (const [name, fn] of [
    ['build()', build],
    ['browser build()', buildBrowser],
  ] as const) {
    it(`${name} writes a foreign Date, ArrayBuffer and Uint8Array`, () => {
      expect(fn(foreign(), { pretty: false, headless: true })).toBe(
        '<plist version="1.0"><dict>' +
          '<key>date</key><date>2020-01-02T03:04:05Z</date>' +
          '<key>buffer</key><data>AQID</data>' +
          '<key>bytes</key><data>BAU=</data>' +
          '</dict></plist>',
      );
    });

    it(`${name} is not fooled by Symbol.toStringTag or a borrowed prototype`, () => {
      const xml = fn(impostors, { pretty: false, headless: true });
      expect(xml).not.toContain('<date>');
      expect(xml).not.toContain('<data>');
      expect(parse(xml)).toEqual({ date: {}, buffer: {} });
      expect(parse(fn(fakes(), { pretty: false }))).toEqual({ date: {}, buffer: {} });
    });
  }

  it('buildBinary() writes a foreign Date, ArrayBuffer and Uint8Array', () => {
    const v = foreign();
    expect(buildBinary(v)).toEqual(
      buildBinary({ date: new Date(v.date.getTime()), buffer: new Uint8Array([1, 2, 3]), bytes: new Uint8Array([4, 5]) }),
    );
    expect(parseBinary(buildBinary(v))).toEqual({
      date: new Date(Date.UTC(2020, 0, 2, 3, 4, 5)),
      buffer: new Uint8Array([1, 2, 3]),
      bytes: new Uint8Array([4, 5]),
    });
  });

  it('buildBinary() is not fooled by Symbol.toStringTag or a borrowed prototype', () => {
    expect(parseBinary(buildBinary(impostors))).toEqual({ date: {}, buffer: {} });
    expect(parseBinary(buildBinary(fakes()))).toEqual({ date: {}, buffer: {} });
  });

  for (const [name, fn] of [
    ['parse()', parse],
    ['browser parse()', parseBrowser],
  ] as const) {
    it(`${name} reads a binary plist from a foreign Uint8Array or ArrayBuffer`, () => {
      const local = buildBinary({ a: 1, s: 'x' });
      const bytes = runInNewContext('new Uint8Array(n)', { n: local.length }) as Uint8Array;
      bytes.set(local);
      expect(fn(bytes)).toEqual({ a: 1, s: 'x' });
      expect(fn(bytes.buffer as ArrayBuffer)).toEqual({ a: 1, s: 'x' });
    });
  }
});
