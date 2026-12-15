import { describe, it, expect } from 'vitest';
import { runInNewContext } from 'node:vm';
import { build, buildBinary, parseBinary, parseOpenStep } from '../src/index.js';
import { hardenedBuildOperations, hardenedParseOperations } from './examples/hardened-operations.js';
import { build as buildBrowser } from '../src/index.browser.js';
import type { PlistValue } from '../src/index.js';

const operations = hardenedBuildOperations;
const builders = [
  ['build()', (v: unknown) => build(v, { pretty: false, operations })],
  ['browser build()', (v: unknown) => buildBrowser(v, { pretty: false, operations })],
  ['buildBinary()', (v: unknown) => buildBinary(v, { operations })],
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
const VIEW_HOOKS = [...OBJECT_HOOKS, 'buffer', 'byteOffset', 'byteLength', 'length', 'subarray', 'slice', Symbol.species];

function trapped() {
  const date = booby(new Date(Date.UTC(2020, 0, 2, 3, 4, 5)), [...OBJECT_HOOKS, 'getTime', 'toISOString']);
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
  return { date, bytes, words, view, buffer, array, dict };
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
    get(t, k, r) {
      log.push(`get ${String(k)}`);
      return Reflect.get(t, k, r);
    },
    has(t, k) {
      log.push(`has ${String(k)}`);
      return Reflect.has(t, k);
    },
    ownKeys(t) {
      log.push('ownKeys');
      return Reflect.ownKeys(t);
    },
    getOwnPropertyDescriptor(t, k) {
      log.push(`getOwnPropertyDescriptor ${String(k)}`);
      return Reflect.getOwnPropertyDescriptor(t, k);
    },
    getPrototypeOf(t) {
      log.push('getPrototypeOf');
      return Reflect.getPrototypeOf(t);
    },
  });
}

/**
 * Patch built-ins with throwing versions, run `fn`, and restore them, all
 * synchronously (the test runner needs these built-ins too). Returns the
 * result or the error message.
 */
const { defineProperty } = Object;
function withPatched(patches: [object, PropertyKey][], fn: () => unknown): unknown {
  const saved = patches.map(([target, key]) => Object.getOwnPropertyDescriptor(target, key)!);
  try {
    for (let i = 0; i < patches.length; i++) {
      const [target, key] = patches[i];
      const boom = () => {
        throw new Error(`patched ${String(key)} was used`);
      };
      defineProperty(target, key, 'get' in saved[i] ? { ...saved[i], get: boom } : { ...saved[i], value: boom });
    }
    return fn();
  } catch (err) {
    return String(err);
  } finally {
    for (let i = 0; i < patches.length; i++) defineProperty(patches[i][0], patches[i][1], saved[i]);
  }
}

describe('hardenedBuildOperations', () => {
  it('is frozen', () => {
    expect(Object.isFrozen(hardenedBuildOperations)).toBe(true);
    expect(Object.isFrozen(hardenedParseOperations)).toBe(true);
  });

  for (const [name, fn] of builders) {
    describe(name, () => {
      it('gives the same output as the defaults for ordinary values', () => {
        const value = { ...clean(), n: [1.5, -2, 2n ** 64n - 1n, true, null, 'x'], uid: { CF$UID: 1 } } as PlistValue;
        const plain = name === 'buildBinary()' ? buildBinary(value) : name === 'build()' ? build(value, { pretty: false }) : buildBrowser(value, { pretty: false });
        expect(fn(value)).toEqual(plain);
      });

      it('ignores own properties shadowing built-ins, and Symbol hooks', () => {
        expect(fn(trapped())).toEqual(fn(clean()));
      });

      it('refuses to run getters', () => {
        let ran = false;
        const value = {
          a: 1,
          get b() {
            ran = true;
            return 2;
          },
        };
        expect(() => fn(value)).toThrow('Refusing to run the getter of property b');
        expect(ran).toBe(false);
      });

      it('reads a dict through descriptors only', () => {
        const log: string[] = [];
        fn({ d: spy({ a: 1, b: 'x' }, log) });
        expect(new Set(log)).toEqual(
          new Set(['getPrototypeOf', 'ownKeys', 'getOwnPropertyDescriptor a', 'getOwnPropertyDescriptor b']),
        );
      });

      it('reads an array through descriptors only, and ignores inherited elements', () => {
        const log: string[] = [];
        if (name !== 'buildBinary()') {
          // a hole is undefined, which the XML builders skip (and
          // buildBinary() throws for)
          // eslint-disable-next-line no-sparse-arrays
          const sparse = [1, , 3];
          Object.defineProperty(Array.prototype, 1, { configurable: true, writable: true, value: 'inherited' });
          try {
            expect(fn({ a: sparse })).toEqual(fn({ a: [1, 3] }));
          } finally {
            delete (Array.prototype as unknown as Record<number, unknown>)[1];
          }
        }
        fn({ a: spy([1, 'x'], log) });
        expect(log.sort()).toEqual([
          'getOwnPropertyDescriptor 0',
          'getOwnPropertyDescriptor 1',
          'getOwnPropertyDescriptor length',
        ]);
      });

      it('writes values from another realm', () => {
        const foreign = runInNewContext(`({
          date: new Date(Date.UTC(2020, 0, 2, 3, 4, 5)),
          bytes: new Uint8Array([1, 2, 3]),
          words: new Uint8Array(new Uint16Array([0x0102]).buffer),
          view: new Uint8Array([4, 5]),
          buffer: new Uint8Array([6]).buffer,
          array: [1, 'two'],
          dict: { a: 1 },
        })`);
        expect(fn(foreign)).toEqual(fn(clean()));
      });

      it('is not fooled by Symbol.toStringTag or a borrowed prototype', () => {
        const fakes = {
          date: Object.create(Date.prototype),
          buffer: Object.create(ArrayBuffer.prototype),
          tagged: { [Symbol.toStringTag]: 'Date' },
        };
        expect(fn(fakes)).toEqual(fn({ date: {}, buffer: {}, tagged: {} }));
      });
    });
  }

  // The Node build() is left out: xmlbuilder uses globals like Array.isArray
  // and Object.prototype.toString on its own internal values
  it('is immune to built-ins patched after load (browser build(), buildBinary())', () => {
    const value = clean();
    const expected = [buildBrowser(value, { operations }), buildBinary(value, { operations })];
    const TypedArrayPrototype = Object.getPrototypeOf(Uint8Array.prototype);
    const result = withPatched(
      [
        [Date.prototype, 'getTime'],
        [Object, 'keys'],
        [Object, 'getOwnPropertyDescriptor'],
        [Object, 'getPrototypeOf'],
        [Array, 'isArray'],
        [ArrayBuffer, 'isView'],
        [Object.prototype, 'toString'],
        [Array.prototype, 'map'],
        // (the typed array getters are used internally on the library's own
        // buffers; own properties shadowing them on input are tested above)
        [TypedArrayPrototype, 'subarray'],
        [DataView.prototype, 'buffer'],
        [ArrayBuffer.prototype, 'byteLength'],
        [Function.prototype, 'call'],
      ],
      () => [buildBrowser(value, { operations }), buildBinary(value, { operations })],
    );
    expect(result).toEqual(expected);
  });
});

describe('hardenedParseOperations', () => {
  const binary = buildBinary({ polluted: 'a', list: ['b', 'c'], when: new Date(0) } as PlistValue);
  const openStep = '{ polluted = a; list = (b, c); }';

  /** Run `fn` with a setter for `key` on `target` that records when it runs */
  function withSetter(target: object, key: PropertyKey, fn: () => unknown): [unknown, boolean] {
    let called = false;
    Object.defineProperty(target, key, {
      configurable: true,
      set() {
        called = true;
      },
    });
    try {
      return [fn(), called];
    } catch (err) {
      return [String(err), called];
    } finally {
      delete (target as Record<PropertyKey, unknown>)[key];
    }
  }

  it('creates dict properties without running a setter on Object.prototype', () => {
    for (const parse of [
      () => parseBinary(binary, { operations: hardenedParseOperations }),
      () => parseOpenStep(openStep, { operations: hardenedParseOperations }),
    ]) {
      const [value, called] = withSetter(Object.prototype, 'polluted', parse);
      expect(called).toBe(false);
      expect(Object.getOwnPropertyDescriptor(value, 'polluted')?.value).toBe('a');
    }
  });

  // Only OpenStep: an index setter on Array.prototype also breaks the
  // binary parser's internal arrays (and most other code)
  it('creates array elements without running a setter on Array.prototype', () => {
    const [value, called] = withSetter(Array.prototype, 0, () =>
      parseOpenStep(openStep, { operations: hardenedParseOperations }),
    );
    expect(called).toBe(false);
    expect((value as { list: string[] }).list).toEqual(['b', 'c']);
    // and the default operations do run it
    expect(withSetter(Array.prototype, 0, () => parseOpenStep(openStep))[1]).toBe(true);
  });

  it('is immune to built-ins patched after load', () => {
    const expected = parseBinary(binary);
    const result = withPatched(
      [
        [Object, 'defineProperty'],
        [globalThis, 'Date'],
      ],
      () => parseBinary(binary, { operations: hardenedParseOperations }),
    );
    expect(result).toEqual(expected);
  });
});
