import { DOMParser } from '@xmldom/xmldom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildBinary, parseBinary, parseOpenStep } from '../src/index.js';
import { parse as parseNode } from '../src/parse.js';
import { parse as parseBrowser } from '../src/parse.browser.js';

// Like CoreFoundation on macOS, a value may be inside at most 512 arrays and
// dictionaries. Deeper input throws an Error instead of overflowing the stack.
const TOO_DEEP = /Too many nested arrays or dictionaries/;

/** `true`, inside `depth` arrays */
function nestedArrays(depth: number): unknown {
  let value: unknown = true;
  for (let i = 0; i < depth; i++) value = [value];
  return value;
}

/** A binary plist of `depth` 1-element arrays around `true`, with 4-byte refs */
function binaryChain(depth: number): Uint8Array {
  const objects: number[][] = [];
  for (let i = 0; i < depth; i++) {
    const ref = i + 1;
    objects.push([0xa1, ref >>> 24, (ref >>> 16) & 0xff, (ref >>> 8) & 0xff, ref & 0xff]);
  }
  objects.push([0x09]);
  const body = objects.flat();
  const offsetTableOffset = 8 + body.length;
  const bytes = new Uint8Array(offsetTableOffset + objects.length * 4 + 32);
  bytes.set([...'bplist00'].map((c) => c.charCodeAt(0)));
  bytes.set(body, 8);
  const view = new DataView(bytes.buffer);
  let offset = 8;
  objects.forEach((obj, i) => {
    view.setUint32(offsetTableOffset + i * 4, offset);
    offset += obj.length;
  });
  const trailer = offsetTableOffset + objects.length * 4;
  view.setUint8(trailer + 6, 4); // offset size
  view.setUint8(trailer + 7, 4); // ref size
  view.setBigUint64(trailer + 8, BigInt(objects.length));
  view.setBigUint64(trailer + 16, 0n);
  view.setBigUint64(trailer + 24, BigInt(offsetTableOffset));
  return bytes;
}

describe.each([
  ['Node', parseNode],
  ['browser', parseBrowser],
] as const)('%s parse() nesting depth', (_, parse) => {
  beforeEach(() => vi.stubGlobal('DOMParser', DOMParser));
  afterEach(() => vi.unstubAllGlobals());

  const arrays = (depth: number) =>
    `<plist>${'<array>'.repeat(depth)}<true/>${'</array>'.repeat(depth)}</plist>`;
  const dicts = (depth: number) =>
    `<plist>${'<dict><key>a</key>'.repeat(depth)}<true/>${'</dict>'.repeat(depth)}</plist>`;

  it('reads values inside 512 arrays or dictionaries', () => {
    expect(parse(arrays(512))).toEqual(nestedArrays(512));
    let dict = parse(dicts(512)) as Record<string, unknown>;
    for (let i = 0; i < 511; i++) dict = dict.a as Record<string, unknown>;
    expect(dict).toEqual({ a: true });
  });

  it('throws for deeper XML instead of overflowing the stack', () => {
    expect(() => parse(arrays(513))).toThrow(TOO_DEEP);
    expect(() => parse(dicts(513))).toThrow(TOO_DEEP);
    expect(() => parse(arrays(100_000))).toThrow(TOO_DEEP);
    expect(() => parse(dicts(100_000))).toThrow(TOO_DEEP);
    // A nested <plist> is an array too
    expect(() => parse('<plist>'.repeat(100_000) + '</plist>'.repeat(100_000))).toThrow(TOO_DEEP);
  });

  it('counts the array of several root <plist> children', () => {
    const inner = `${'<array>'.repeat(511)}<true/>${'</array>'.repeat(511)}`;
    expect(parse(`<plist><true/>${inner}</plist>`)).toEqual([true, nestedArrays(511)]);
    expect(() => parse(`<plist><true/><array>${inner}</array></plist>`)).toThrow(TOO_DEEP);
  });

  it('throws for deep OpenStep input instead of overflowing the stack', () => {
    expect(() => parse('('.repeat(100_000) + ')'.repeat(100_000))).toThrow(TOO_DEEP);
  });
});

describe('parseOpenStep() nesting depth', () => {
  const arrays = (depth: number) => `${'('.repeat(depth)}1${')'.repeat(depth)}`;
  const dicts = (depth: number) => `${'{a='.repeat(depth)}1${';}'.repeat(depth)}`;

  it('reads values inside 512 arrays or dictionaries', () => {
    let value = parseOpenStep(arrays(512));
    for (let i = 0; i < 512; i++) value = (value as unknown[])[0];
    expect(value).toBe('1');
    expect(parseOpenStep(dicts(512))).toBeTypeOf('object');
    // An empty array inside 512 others has no value inside it
    expect(parseOpenStep('('.repeat(513) + ')'.repeat(513))).toBeInstanceOf(Array);
  });

  it('throws for deeper input instead of overflowing the stack', () => {
    expect(() => parseOpenStep(arrays(513))).toThrow(TOO_DEEP);
    expect(() => parseOpenStep(dicts(513))).toThrow(TOO_DEEP);
    expect(() => parseOpenStep('('.repeat(100_000) + ')'.repeat(100_000))).toThrow(TOO_DEEP);
    expect(() => parseOpenStep('{a='.repeat(100_000) + '1' + ';}'.repeat(100_000))).toThrow(TOO_DEEP);
  });

  it('counts the dictionary of a .strings file', () => {
    expect(() => parseOpenStep(`a = ${arrays(512)};`)).toThrow(TOO_DEEP);
    expect(parseOpenStep(`a = ${arrays(511)};`)).toEqual({ a: expect.any(Array) });
  });
});

describe('parseBinary() nesting depth', () => {
  it('reads values inside 512 arrays', () => {
    expect(parseBinary(binaryChain(512))).toEqual(nestedArrays(512));
    expect(parseBinary(buildBinary(nestedArrays(512)))).toEqual(nestedArrays(512));
  });

  it('throws for deeper input instead of overflowing the stack', () => {
    expect(() => parseBinary(binaryChain(513))).toThrow(TOO_DEEP);
    expect(() => parseBinary(buildBinary(nestedArrays(513)))).toThrow(TOO_DEEP);
    expect(() => parseBinary(binaryChain(100_000))).toThrow(TOO_DEEP);
  });

  it('still reads wide input', () => {
    const wide = Array.from({ length: 10_000 }, (_, i) => [i, { a: [i] }]);
    expect(parseBinary(buildBinary(wide))).toEqual(wide);
  });
});
