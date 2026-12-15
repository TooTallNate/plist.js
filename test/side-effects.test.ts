import { describe, it, expect, afterEach, beforeAll, afterAll, vi } from 'vitest';
import { DOMParser } from '@xmldom/xmldom';
import { build, buildBinary, parse, parseBinary } from '../src/index.js';
import { build as buildBrowser, parse as parseBrowser } from '../src/index.browser.js';
import { parseOpenStep } from '../src/index.js';
import type { PlistValue } from '../src/index.js';

// The library must observe its input without running user code (getters,
// Symbol.toStringTag/species/iterator hooks, own properties shadowing
// built-in methods) and keep working when built-ins are patched after load.
// The only user code it may run is reading own enumerable values of dicts and
// elements of arrays, like JSON.stringify() does.

const builders = [
  ['build()', (v: PlistValue) => build(v, { pretty: false })],
  ['browser build()', (v: PlistValue) => buildBrowser(v, { pretty: false })],
  ['buildBinary()', (v: PlistValue) => buildBinary(v)],
] as const;

/** Define throwing own properties (non-enumerable) on `target` */
function booby<T extends object>(target: T, keys: PropertyKey[]): T {
  for (const key of keys) {
    Object.defineProperty(target, key, {
      configurable: true,
      enumerable: false,
      get() {
        throw new Error(`side effect: read ${String(key)}`);
      },
    });
  }
  return target;
}

const OBJECT_HOOKS = ['toJSON', 'toString', 'valueOf', 'constructor', Symbol.toPrimitive, Symbol.toStringTag, Symbol.iterator];

function trapped() {
  const date = booby(new Date(Date.UTC(2020, 0, 2, 3, 4, 5)), [
    ...OBJECT_HOOKS, 'getTime', 'toISOString', 'getUTCFullYear',
  ]);
  const VIEW_HOOKS = [...OBJECT_HOOKS, 'buffer', 'byteOffset', 'byteLength', 'length', 'subarray', 'slice', Symbol.species];
  const bytes = booby(new Uint8Array([1, 2, 3]), VIEW_HOOKS);
  const words = booby(new Uint16Array([0x0102]), VIEW_HOOKS);
  const view = booby(new DataView(new Uint8Array([4, 5]).buffer), VIEW_HOOKS);
  const buffer = booby(new Uint8Array([6]).buffer, [...OBJECT_HOOKS, 'byteLength', 'slice']);
  const array = booby([1, 'two'], [...OBJECT_HOOKS, 'map', 'forEach', 'slice', Symbol.species]);
  class Thing {
    a = 1;
    get inherited(): number {
      throw new Error('side effect: read inherited getter');
    }
  }
  const dict = booby(new Thing(), OBJECT_HOOKS);
  return { date, bytes, words, view, buffer, array, dict } as unknown as PlistValue;
}

function clean() {
  return {
    date: new Date(Date.UTC(2020, 0, 2, 3, 4, 5)),
    bytes: new Uint8Array([1, 2, 3]),
    words: new Uint8Array(new Uint16Array([0x0102]).buffer),
    view: new Uint8Array([4, 5]),
    buffer: new Uint8Array([6]),
    array: [1, 'two'],
    dict: { a: 1 },
  } as PlistValue;
}

/** A Proxy that records every trap */
function spy<T extends object>(target: T, log: string[]): T {
  return new Proxy(target, {
    get(t, k, r) { log.push(`get ${String(k)}`); return Reflect.get(t, k, r); },
    has(t, k) { log.push(`has ${String(k)}`); return Reflect.has(t, k); },
    ownKeys(t) { log.push('ownKeys'); return Reflect.ownKeys(t); },
    getOwnPropertyDescriptor(t, k) { log.push(`gopd ${String(k)}`); return Reflect.getOwnPropertyDescriptor(t, k); },
    getPrototypeOf(t) { log.push('getPrototypeOf'); return Reflect.getPrototypeOf(t); },
    set() { throw new Error('side effect: set'); },
    defineProperty() { throw new Error('side effect: defineProperty'); },
    deleteProperty() { throw new Error('side effect: deleteProperty'); },
    setPrototypeOf() { throw new Error('side effect: setPrototypeOf'); },
    preventExtensions() { throw new Error('side effect: preventExtensions'); },
  });
}

describe('builders run no user code beyond reading values', () => {
  for (const [name, fn] of builders) {
    it(`${name} ignores shadowing own properties and hooks`, () => {
      expect(fn(trapped())).toEqual(fn(clean()));
    });

    it(`${name} only reads own enumerable values of a dict, once each`, () => {
      const log: string[] = [];
      fn({ d: spy({ a: 1, b: 'x' }, log) });
      expect(new Set(log)).toEqual(new Set(['getPrototypeOf', 'ownKeys', 'gopd a', 'gopd b', 'get a', 'get b']));
      expect(log.filter((l) => l.startsWith('get ')).sort()).toEqual(['get a', 'get b']);
    });

    it(`${name} only reads the length and elements of an array`, () => {
      const log: string[] = [];
      fn({ a: spy([1, 'x'], log) });
      expect(log.sort()).toEqual(['get 0', 'get 1', 'get length']);
    });
  }
});

describe('patching built-ins after load has no effect', () => {
  // These are the built-ins that used to be dispatched on user values. (The
  // library still uses e.g. the typed array getters on its own buffers; own
  // properties shadowing them on input are covered above.)
  // The Node build() is left out: it hands only strings to xmlbuilder, but
  // xmlbuilder itself calls Array.isArray, Object.prototype.toString etc. on
  // its own internal values
  const ownBuilders = builders.filter(([name]) => name !== 'build()');

  it('browser build(), buildBinary() and the parsers use captured intrinsics', () => {
    const input = clean();
    const expected = ownBuilders.map(([, fn]) => fn(input));
    const binary = buildBinary(input);
    const TypedArrayPrototype = Object.getPrototypeOf(Uint8Array.prototype);
    const patches: [object, PropertyKey][] = [
      [Date.prototype, 'getTime'],
      [Object, 'keys'],
      [Array, 'isArray'],
      [ArrayBuffer, 'isView'],
      [Object.prototype, 'toString'],
      [Array.prototype, 'map'],
      [TypedArrayPrototype, 'subarray'],
      [ArrayBuffer.prototype, 'byteLength'],
    ];
    // Patch, run and restore synchronously: the test runner itself needs
    // these built-ins, so nothing async may happen in between
    const saved = patches.map(([target, key]) => Object.getOwnPropertyDescriptor(target, key)!);
    let results: unknown[];
    try {
      patches.forEach(([target, key], i) => {
        const desc = saved[i];
        const boom = () => {
          throw new Error(`patched ${String(key)} was used`);
        };
        Object.defineProperty(target, key, 'get' in desc ? { ...desc, get: boom } : { ...desc, value: boom });
      });
      results = [];
      for (let i = 0; i < ownBuilders.length; i++) results.push(ownBuilders[i][1](input));
      results.push(
        parseBinary(binary),
        parse(binary),
        parseBrowser(binary),
      );
    } catch (err) {
      results = [String(err)];
    } finally {
      patches.forEach(([target, key], i) => Object.defineProperty(target, key, saved[i]));
    }
    expect(results).toEqual([...expected, input, input, input]);
  });
});

describe('parsers', () => {
  beforeAll(() => vi.stubGlobal('DOMParser', DOMParser));
  afterAll(() => vi.unstubAllGlobals());

  it('read binary input only through its internal slots', () => {
    const local = buildBinary({ a: 1, s: 'x' });
    const input = booby(new Uint8Array(local), [
      ...OBJECT_HOOKS, 'buffer', 'byteOffset', 'byteLength', 'length', 'subarray', 'slice', Symbol.species,
    ]);
    expect(parseBinary(input)).toEqual({ a: 1, s: 'x' });
    expect(parse(input)).toEqual({ a: 1, s: 'x' });
    expect(parseBrowser(input)).toEqual({ a: 1, s: 'x' });
  });

  describe('create dict keys without touching Object.prototype', () => {
    const restore: (() => void)[] = [];
    afterEach(() => {
      while (restore.length) restore.pop()!();
    });

    const xml = '<plist><dict><key>polluted</key><integer>1</integer><key>hasOwnProperty</key><integer>2</integer></dict></plist>';
    const parsers = [
      ['parse() XML', () => parse(xml)],
      ['browser parse() XML', () => parseBrowser(xml)],
      ['parse() OpenStep', () => parseOpenStep('{ polluted = 1; hasOwnProperty = 2; }')],
      ['parseBinary()', () => parseBinary(BINARY)],
    ] as const;
    // built before Object.prototype is modified
    const BINARY = buildBinary({ polluted: 1, hasOwnProperty: 2 } as PlistValue);

    for (const [name, fn] of parsers) {
      it(`${name}: no inherited setter runs, frozen built-ins can be shadowed`, () => {
        let called = false;
        Object.defineProperty(Object.prototype, 'polluted', {
          configurable: true,
          set() {
            called = true;
          },
        });
        restore.push(() => delete (Object.prototype as Record<string, unknown>).polluted);
        const desc = Object.getOwnPropertyDescriptor(Object.prototype, 'hasOwnProperty')!;
        Object.defineProperty(Object.prototype, 'hasOwnProperty', { ...desc, writable: false });
        restore.push(() => Object.defineProperty(Object.prototype, 'hasOwnProperty', desc));

        const result = fn() as Record<string, unknown>;
        expect(called).toBe(false);
        // (OpenStep has no integers, so its values are strings)
        expect(String(Object.getOwnPropertyDescriptor(result, 'polluted')?.value)).toBe('1');
        expect(String(Object.getOwnPropertyDescriptor(result, 'hasOwnProperty')?.value)).toBe('2');
      });
    }
  });
});
