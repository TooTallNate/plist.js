import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import * as node from '../src/index.js';
import * as browser from '../src/index.browser.js';
import { build, buildBinary, createJsonReplacer, jsonReplacer, parse } from '../src/index.js';

const hasRawJSON = typeof (JSON as { rawJSON?: unknown }).rawJSON === 'function';

describe('jsonReplacer', () => {
  it('is exported from both entry points', () => {
    expect(browser.jsonReplacer).toBe(node.jsonReplacer);
    expect(browser.createJsonReplacer).toBe(node.createJsonReplacer);
  });

  it('writes a parsed plist with wide integers, data and dates', () => {
    const value = {
      max: 2n ** 64n - 1n,
      min: -(2n ** 63n),
      safe: 42,
      data: new Uint8Array([0xde, 0xad, 0xbe, 0xef]),
      date: new Date('2026-12-20T08:00:00Z'),
      list: [9007199254740993n, new Uint8Array([1])],
      nested: { empty: new Uint8Array(0) },
    };
    const parsed = parse(build(value));
    expect(() => JSON.stringify(parsed)).toThrow(TypeError);
    expect(JSON.parse(JSON.stringify(parsed, jsonReplacer))).toEqual({
      max: '18446744073709551615',
      min: '-9223372036854775808',
      safe: 42,
      data: '3q2+7w==',
      date: '2026-12-20T08:00:00.000Z',
      list: ['9007199254740993', 'AQ=='],
      nested: { empty: '' },
    });
  });

  it('writes data as the same base64 as an XML plist', () => {
    const bytes = new Uint8Array(100_000).map((_, i) => (i * 7) & 0xff);
    const xml = build({ d: bytes });
    const base64 = xml.match(/<data>([^<]*)<\/data>/)![1].replace(/\s+/g, '');
    expect(JSON.parse(JSON.stringify({ d: bytes }, jsonReplacer)).d).toBe(base64);
  });

  it('writes a subarray as only its own bytes', () => {
    const bytes = new Uint8Array([0, 1, 2, 3, 4]).subarray(1, 3);
    expect(JSON.stringify(bytes, jsonReplacer)).toBe('"AQI="');
  });

  it('writes a top-level bigint or data value', () => {
    expect(JSON.stringify(2n ** 64n - 1n, jsonReplacer)).toBe('"18446744073709551615"');
    expect(JSON.stringify(new Uint8Array([255]), jsonReplacer)).toBe('"/w=="');
    expect(JSON.stringify(parse(buildBinary(2n ** 63n)), jsonReplacer)).toBe('"9223372036854775808"');
  });

  it('writes a Node.js Buffer as base64, not its toJSON() shape', () => {
    const value = { buf: Buffer.from([1, 2, 3]), list: [Buffer.from('hi')] };
    expect(JSON.parse(JSON.stringify(value, jsonReplacer))).toEqual({ buf: 'AQID', list: ['aGk='] });
  });

  it('writes a Uint8Array from another realm', () => {
    const bytes = runInNewContext('new Uint8Array([1, 2, 3])');
    expect(bytes instanceof Uint8Array).toBe(false);
    expect(JSON.stringify({ bytes }, jsonReplacer)).toBe('{"bytes":"AQID"}');
  });

  it('leaves other values, and other typed arrays, alone', () => {
    const value = { s: 'x', n: 1.5, b: true, z: null, a: [1, 'two'], u16: new Uint16Array([1]) };
    expect(JSON.stringify(value, jsonReplacer)).toBe(JSON.stringify(value));
  });

  it('keeps plain objects that look like a Buffer', () => {
    const value = { b: { type: 'Buffer', data: [1, 2] } };
    expect(JSON.stringify(value, jsonReplacer)).toBe(JSON.stringify(value));
  });
});

describe('createJsonReplacer', () => {
  it("defaults to { bigint: 'string' }", () => {
    expect(JSON.stringify({ n: 2n ** 64n }, createJsonReplacer())).toBe('{"n":"18446744073709551616"}');
    expect(JSON.stringify({ n: 1n }, createJsonReplacer({ bigint: 'string' }))).toBe('{"n":"1"}');
  });

  it.runIf(hasRawJSON)("writes an exact number with { bigint: 'number' }", () => {
    const replacer = createJsonReplacer({ bigint: 'number' });
    const parsed = parse(build({ max: 2n ** 64n - 1n, min: -(2n ** 63n), list: [9007199254740993n] }));
    expect(JSON.stringify(parsed, replacer)).toBe(
      '{"max":18446744073709551615,"min":-9223372036854775808,"list":[9007199254740993]}',
    );
    expect(JSON.stringify(1n, replacer)).toBe('1');
  });

  it.runIf(!hasRawJSON)("throws for { bigint: 'number' } without JSON.rawJSON()", () => {
    expect(() => createJsonReplacer({ bigint: 'number' })).toThrow(/JSON\.rawJSON/);
  });

  it('rejects an unknown bigint option', () => {
    expect(() => createJsonReplacer({ bigint: 'hex' as 'string' })).toThrow(/Invalid bigint option/);
  });
});
