import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { runInNewContext, createContext } from 'node:vm';
import { DOMParser } from '@xmldom/xmldom';
import {
  build,
  buildBinary,
  defaultParseOperations,
  parse,
  parseBinary,
  parseOpenStep,
} from '../src/index.js';
import { parse as parseBrowser } from '../src/index.browser.js';
import type { ParseOperations, PlistValue } from '../src/index.js';
import { Heap } from './handles.js';

const date = new Date(Date.UTC(2020, 0, 2, 3, 4, 5));
const sample = {
  string: 'hello <&> wörld',
  empty: '',
  int: 42,
  negative: -7,
  real: 3.25,
  big: 2n ** 63n,
  yes: true,
  no: false,
  date,
  bytes: new Uint8Array([1, 2, 3]),
  array: [1, 'two', [3], { four: 4 }],
  nested: { a: { b: { c: [] } } },
  uid: { CF$UID: 7 },
} as PlistValue;

const xml = build(sample);
const binary = buildBinary(sample);
const openStep = '{ string = "hello"; array = (1, "two", <0102>, { k = v; }); empty = {}; list = (); }';

const parsers = [
  ['parse() XML', (ops?: Partial<ParseOperations>) => parse(xml, { operations: ops! })],
  ['browser parse() XML', (ops?: Partial<ParseOperations>) => parseBrowser(xml, { operations: ops! })],
  ['parse() binary', (ops?: Partial<ParseOperations>) => parse(binary, { operations: ops! })],
  ['parseBinary()', (ops?: Partial<ParseOperations>) => parseBinary(binary, { operations: ops! })],
  ['parse() OpenStep', (ops?: Partial<ParseOperations>) => parse(openStep, { operations: ops! })],
  ['parseOpenStep()', (ops?: Partial<ParseOperations>) => parseOpenStep(openStep, { operations: ops! })],
] as const;

describe('parse operations', () => {
  beforeAll(() => vi.stubGlobal('DOMParser', DOMParser));
  afterAll(() => vi.unstubAllGlobals());

  it('defaultParseOperations is frozen', () => {
    expect(Object.isFrozen(defaultParseOperations)).toBe(true);
  });

  for (const [name, fn] of parsers) {
    describe(name, () => {
      it('gives the same result with no, empty or default operations', () => {
        const expected = fn(undefined);
        expect(fn({})).toEqual(expected);
        expect(fn(defaultParseOperations)).toEqual(expected);
        expect(fn({ ...defaultParseOperations })).toEqual(expected);
      });

      it('creates every value through the operations (handle model)', () => {
        const heap = new Heap();
        expect(heap.materialize(fn(heap.parseOperations()))).toEqual(fn(undefined));
      });

      it('creates values with the intrinsics of another realm', () => {
        const context = createContext({});
        const ops: ParseOperations = {
          fromPrimitive: (value) => value,
          createDate: runInNewContext('(time) => new Date(time)', context),
          createData: runInNewContext('(bytes) => Uint8Array.from(bytes)', context),
          createArray: runInNewContext('() => []', context),
          createDict: runInNewContext('() => ({})', context),
          set: (target, key, value) => {
            target[key] = value;
          },
        };
        const value = fn(ops);
        // checked from inside the realm
        const check = runInNewContext(`(function check(v) {
          if (v instanceof Date || v instanceof Uint8Array) return true;
          if (Array.isArray(v)) return v instanceof Array && v.every(check);
          if (typeof v === 'object' && v !== null) return v instanceof Object && Object.values(v).every(check);
          return true;
        })`, context);
        expect(check(value)).toBe(true);
        expect(value instanceof Object).toBe(false);
      });
    });
  }

  it('merges partial overrides over the defaults', () => {
    const iso = (time: number) => new Date(time).toISOString();
    expect(parse(xml, { operations: { createDate: iso, set: undefined } })).toEqual({
      ...(parse(xml) as object),
      date: '2020-01-02T03:04:05.000Z',
    });
  });

  it('creates a new Date and data value for every reference in a binary plist', () => {
    // buildBinary() doesn't share them, so build a file that does:
    // [date, date, data, data] with objects 1 and 2 referenced twice
    const objects = [
      [0xa4, 1, 1, 2, 2],
      [0x33, ...new Uint8Array(new Float64Array([0]).buffer).reverse()],
      [0x42, 9, 9],
    ];
    const created: string[] = [];
    const heap = new Heap();
    const ops = heap.parseOperations();
    const result = parseBinary(rawBplist(objects), {
      operations: {
        ...ops,
        createDate: (time) => (created.push('date'), ops.createDate(time)),
        createData: (bytes) => (created.push('data'), ops.createData(bytes)),
      },
    });
    expect(created).toEqual(['date', 'date', 'data', 'data']);
    expect(heap.materialize(result)).toEqual([
      new Date(Date.UTC(2001, 0, 1)),
      new Date(Date.UTC(2001, 0, 1)),
      new Uint8Array([9, 9]),
      new Uint8Array([9, 9]),
    ]);
  });

  it('round-trips through build and parse operations without leaving the heap', () => {
    const heap = new Heap();
    const value = { a: [1, 'x', { b: date }], c: new Uint8Array([1]), n: 2n ** 64n - 1n };
    const root = heap.handle(value);
    const fromBinary = parseBinary(buildBinary(root, { operations: heap.buildOperations() }), {
      operations: heap.parseOperations(),
    });
    expect(heap.materialize(fromBinary)).toEqual(value);
    const fromXml = parse(build(root, { operations: heap.buildOperations() }), { operations: heap.parseOperations() });
    expect(heap.materialize(fromXml)).toEqual(value);
  });
});

/** A binary plist with the given objects (marker + payload bytes), 1-byte refs and offsets */
function rawBplist(objects: number[][]): Uint8Array {
  const header = [...'bplist00'].map((c) => c.charCodeAt(0));
  const body: number[] = [];
  const offsets: number[] = [];
  for (const o of objects) {
    offsets.push(header.length + body.length);
    body.push(...o);
  }
  const offsetTable = header.length + body.length;
  const trailer = new Uint8Array(32);
  const view = new DataView(trailer.buffer);
  view.setUint8(6, 1);
  view.setUint8(7, 1);
  view.setBigUint64(8, BigInt(objects.length));
  view.setBigUint64(16, 0n);
  view.setBigUint64(24, BigInt(offsetTable));
  return new Uint8Array([...header, ...body, ...offsets, ...trailer]);
}
