import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { JSValueHandle, QuickJS as QuickJSType } from 'quickjs-wasi';
import { build, buildBinary, parse, parseBinary, parseOpenStep } from '../src/index.js';
import { build as buildBrowser } from '../src/index.browser.js';
import type { PlistValue } from '../src/index.js';
import { buildIn, createPlistOperations, parseInto, type PlistOperations } from './examples/quickjs-wasi.js';

// quickjs-wasi needs Node.js 20+
const supported = Number(process.versions.node.split('.')[0]) >= 20;

/** The same value, as guest source and as a host value */
const SOURCE = `({
  string: 'hello <&> wörld',
  empty: '',
  int: 42,
  negative: -7,
  real: 3.25,
  big: 2n ** 63n,
  max: 2n ** 64n - 1n,
  yes: true,
  no: false,
  date: new Date(Date.UTC(2020, 0, 2, 3, 4, 5, 678)),
  bytes: new Uint8Array([1, 2, 3]),
  buffer: new Uint8Array([4, 5]).buffer,
  words: new Uint16Array([0x0102, 0x0304, 0x0506]).subarray(1),
  view: new DataView(new Uint8Array([9, 8, 7, 6]).buffer, 1, 2),
  array: [1, 'two', [3], { four: 4 }, null],
  nested: { a: { b: { c: [] } }, skipped: null },
  uid: { CF$UID: 7 },
  nullProto: Object.assign(Object.create(null), { k: 'v' }),
})`;
const host = () =>
  new Function(`return ${SOURCE}`)() as PlistValue;

describe.skipIf(!supported)('quickjs-wasi: building and parsing guest values from the host', () => {
  let vm: QuickJSType;
  let ops: PlistOperations;

  beforeEach(async () => {
    const { QuickJS } = await import('quickjs-wasi');
    const require = createRequire(import.meta.url);
    vm = await QuickJS.create({ wasm: readFileSync(require.resolve('quickjs-wasi/quickjs.wasm')) });
    // captured before any guest code runs
    ops = createPlistOperations(vm);
  });

  afterEach(() => {
    ops.dispose();
    vm.dispose();
  });

  const builders = [
    ['build()', (v: unknown, operations?: PlistOperations['buildOperations']) => build(v as PlistValue, { operations: operations!, dateMilliseconds: true })],
    ['browser build()', (v: unknown, operations?: PlistOperations['buildOperations']) => buildBrowser(v as PlistValue, { operations: operations!, dateMilliseconds: true })],
    ['buildBinary()', (v: unknown, operations?: PlistOperations['buildOperations']) => buildBinary(v as PlistValue, { operations: operations! })],
  ] as const;

  /** Call a guest function with handles, and return the result as a host value */
  function guestCall(fnSource: string, ...args: JSValueHandle[]): unknown {
    return vm.withScope(() => vm.dump(vm.callFunction(vm.evalCode(fnSource), vm.undefined, ...args)));
  }

  /** Evaluate guest code that returns a value, as an owned handle */
  function guest(source: string): JSValueHandle {
    return vm.evalCode(source);
  }

  for (const [name, fn] of builders) {
    it(`${name} writes a guest value like the equivalent host value`, () => {
      const value = guest(SOURCE);
      try {
        expect(buildIn(vm, () => fn(value, ops.buildOperations))).toEqual(fn(host()));
      } finally {
        value.dispose();
      }
    });

    it(`${name} runs no guest code, even with patched built-ins`, () => {
      const value = guest(SOURCE);
      const patch = guest(`(() => {
        globalThis.calls = [];
        const spy = (name) => function () { calls.push(name); throw new Error(name); };
        const TypedArray = Object.getPrototypeOf(Uint8Array.prototype);
        Date.prototype.getTime = spy('getTime');
        Date.prototype.toISOString = spy('toISOString');
        Object.keys = spy('Object.keys');
        Array.prototype.map = spy('map');
        for (const [proto, key] of [[TypedArray, 'buffer'], [TypedArray, 'byteOffset'], [TypedArray, 'byteLength'],
            [DataView.prototype, 'buffer'], [DataView.prototype, 'byteOffset'], [ArrayBuffer.prototype, 'byteLength']]) {
          Object.defineProperty(proto, key, { get: spy(key), configurable: true });
        }
        Object.defineProperty(Object.prototype, Symbol.toStringTag, { get: spy('toStringTag'), configurable: true });
      })`);
      try {
        const expected = buildIn(vm, () => fn(value, ops.buildOperations));
        vm.callFunction(patch, vm.undefined).dispose();
        expect(buildIn(vm, () => fn(value, ops.buildOperations))).toEqual(expected);
        expect(vm.evalCode('calls').consume((h) => vm.dump(h))).toEqual([]);
      } finally {
        value.dispose();
        patch.dispose();
      }
    });

    it(`${name} is not fooled by Symbol.toStringTag or a borrowed prototype`, () => {
      const value = guest(`({
        date: Object.create(Date.prototype),
        buffer: Object.create(ArrayBuffer.prototype),
        tagged: { [Symbol.toStringTag]: 'Date' },
      })`);
      try {
        expect(buildIn(vm, () => fn(value, ops.buildOperations))).toEqual(fn({ date: {}, buffer: {}, tagged: {} }));
      } finally {
        value.dispose();
      }
    });

    it(`${name} refuses getters and proxies instead of running them`, () => {
      const getter = guest(`globalThis.ran = false; ({ a: 1, get b() { ran = true; return 2; } })`);
      const proxy = guest(`({ p: new Proxy({}, { ownKeys() { ran = true; return []; } }) })`);
      try {
        expect(() => buildIn(vm, () => fn(getter, ops.buildOperations))).toThrow('refusing to run the getter of "b"');
        expect(() => buildIn(vm, () => fn(proxy, ops.buildOperations))).toThrow('refusing to serialize a Proxy');
        expect(vm.evalCode('ran').consume((h) => h.toBoolean())).toBe(false);
      } finally {
        getter.dispose();
        proxy.dispose();
      }
    });
  }

  const formats = [
    ['XML', () => build(host(), { dateMilliseconds: true }), (input: string | Uint8Array, o?: object) => parse(input, o)],
    ['binary', () => buildBinary(host()), (input: string | Uint8Array, o?: object) => parseBinary(input as Uint8Array, o)],
  ] as const;

  for (const [format, write, read] of formats) {
    it(`parses a ${format} plist into the guest`, () => {
      const plist = write();
      const value = parseInto(vm, () => read(plist, { operations: ops.parseOperations }));
      try {
        // checked from inside the VM: real guest Dates and Uint8Arrays
        expect(
          guestCall(
            `(v) => [v.date instanceof Date, v.date.getTime(), v.bytes instanceof Uint8Array, [...v.bytes],
              Array.isArray(v.array), typeof v.big, String(v.max), Object.getPrototypeOf(v) === Object.prototype]`,
            value,
          ),
        ).toEqual([true, Date.UTC(2020, 0, 2, 3, 4, 5, 678), true, [1, 2, 3], true, 'bigint', String(2n ** 64n - 1n), true]);
        // and reading it back from the guest gives the same plist
        if (format === 'binary') {
          expect(buildIn(vm, () => buildBinary(value, { operations: ops.buildOperations }))).toEqual(
            buildBinary(parseBinary(plist as Uint8Array)),
          );
        } else {
          expect(buildIn(vm, () => build(value, { operations: ops.buildOperations, dateMilliseconds: true }))).toEqual(plist);
        }
      } finally {
        value.dispose();
      }
    });
  }

  /** Whether an exception is pending in the VM (quickjs-wasi < 3.10 leaked one from dump() and failed byte reads) */
  const pendingException = () => !vm.getException().consume((e) => e.isUndefined);

  it('copies only the bytes within a view, and leaves no exception pending', () => {
    const value = guest(`(() => {
      const big = new Uint8Array(1024 * 1024).fill(0xff);
      big.set([1, 2, 3, 4], 1000);
      return { view: new DataView(big.buffer, 1001, 2), sub: big.subarray(1000, 1004), plain: {} };
    })()`);
    try {
      buildIn(vm, () => {
        const view = ops.buildOperations.bytesOf(value.getProp('view'));
        const sub = ops.buildOperations.bytesOf(value.getProp('sub'));
        expect([...view]).toEqual([2, 3]);
        expect(view.buffer.byteLength).toBe(2);
        expect([...sub]).toEqual([1, 2, 3, 4]);
        expect(sub.buffer.byteLength).toBe(4);
      });
      buildIn(vm, () => buildBinary(value, { operations: ops.buildOperations }));
      buildIn(vm, () => build(value, { operations: ops.buildOperations }));
      expect(pendingException()).toBe(false);
      const plist = buildBinary({ a: [1, { b: new Uint8Array([1]) }] } as PlistValue);
      parseInto(vm, () => parseBinary(plist, { operations: ops.parseOperations })).dispose();
      expect(pendingException()).toBe(false);
    } finally {
      value.dispose();
    }
  });

  it('parses an OpenStep plist into the guest', () => {
    const value = parseInto(vm, () =>
      parseOpenStep('{ list = (a, "b c", <0102>); empty = {}; }', { operations: ops.parseOperations }),
    );
    try {
      expect(guestCall(`(v) => [v.list.slice(0, 2), v.list[2] instanceof Uint8Array, Object.keys(v.empty).length]`, value)).toEqual([
        ['a', 'b c'],
        true,
        0,
      ]);
    } finally {
      value.dispose();
    }
  });

  it('parses into the guest without running guest code, even with patched built-ins', () => {
    const plist = buildBinary({ polluted: 'a', list: ['b', 'c'], when: new Date(0) } as PlistValue);
    vm.evalCode(`
      globalThis.calls = [];
      const spy = (name) => ({ configurable: true, set() { calls.push(name); } });
      Object.defineProperty(Object.prototype, 'polluted', spy('Object.prototype.polluted'));
      Object.defineProperty(Array.prototype, '0', spy('Array.prototype[0]'));
      globalThis.Date = function () { calls.push('Date'); };
      Object.defineProperty = () => calls.push('defineProperty');
    `).dispose();
    const value = parseInto(vm, () => parseBinary(plist, { operations: ops.parseOperations }));
    try {
      expect(vm.evalCode('calls').consume((h) => vm.dump(h))).toEqual([]);
      expect(
        guestCall(
          `(v) => [Object.getOwnPropertyDescriptor(v, 'polluted').value, Object.getOwnPropertyDescriptor(v.list, 0).value,
            Object.prototype.toString.call(v.when)]`,
          value,
        ),
      ).toEqual(['a', 'b', '[object Date]']);
    } finally {
      value.dispose();
    }
  });

  it('round-trips guest → plist → guest without the value leaving the VM', () => {
    const original = guest(SOURCE);
    try {
      for (const [, write, read] of [
        ['binary', (v: JSValueHandle) => buildBinary(v, { operations: ops.buildOperations }), (p: Uint8Array | string) => parseBinary(p as Uint8Array, { operations: ops.parseOperations })],
        ['XML', (v: JSValueHandle) => build(v, { operations: ops.buildOperations, dateMilliseconds: true }), (p: Uint8Array | string) => parse(p, { operations: ops.parseOperations })],
      ] as const) {
        const plist = buildIn(vm, () => write(original));
        const copy = parseInto(vm, () => read(plist));
        try {
          // compared inside the VM (a nested structural equality check)
          expect(
            guestCall(
              `(a, b) => {
                const bytes = (v) => ArrayBuffer.isView(v) ? [...new Uint8Array(v.buffer, v.byteOffset, v.byteLength)] : [...new Uint8Array(v)];
                const eq = (x, y) => {
                  if (x === null || typeof x !== 'object') return x === y || (x == null && y === undefined);
                  if (x instanceof Date) return y instanceof Date && x.getTime() === y.getTime();
                  if (ArrayBuffer.isView(x) || x instanceof ArrayBuffer) return String(bytes(x)) === String(bytes(y));
                  if (Array.isArray(x)) return Array.isArray(y) && x.filter((e) => e !== null).every((e, i) => eq(e, y.filter((f) => f !== null)[i]));
                  return Object.keys(x).filter((k) => x[k] !== null).every((k) => eq(x[k], y[k]));
                };
                return eq(a, b);
              }`,
              original,
              copy,
            ),
          ).toBe(true);
        } finally {
          copy.dispose();
        }
      }
    } finally {
      original.dispose();
    }
  });
});
