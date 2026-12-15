import { describe, it, expect } from 'vitest';
import { build, buildBinary, defaultBuildOperations, parse, parseBinary } from '../src/index.js';
import { build as buildBrowser } from '../src/index.browser.js';
import type { BuildOperations, PlistValue } from '../src/index.js';
import { Heap } from './handles.js';

const sample = {
  string: 'hello <&> wörld',
  empty: '',
  int: 42,
  negative: -7,
  real: 3.25,
  nan: NaN,
  big: 2n ** 63n,
  yes: true,
  no: false,
  date: new Date(Date.UTC(2020, 0, 2, 3, 4, 5, 678)),
  bytes: new Uint8Array([1, 2, 3]),
  buffer: new Uint8Array([4, 5]).buffer,
  words: new Uint16Array([0x0102, 0x0304]).subarray(1),
  view: new DataView(new Uint8Array([9, 8, 7, 6]).buffer, 1, 2),
  array: [1, 'two', [3], { four: 4 }, null],
  // (buildBinary() throws for undefined, so it isn't in here)
  nested: { a: { b: { c: [] } }, skippedNull: null },
  uid: { CF$UID: 7 },
  notUid: { CF$UID: 'x' },
  nullProto: Object.assign(Object.create(null), { k: 'v' }),
} as unknown as PlistValue;

const builders = [
  ['build()', (v: unknown, operations?: Partial<BuildOperations>) => build(v as PlistValue, { operations, dateMilliseconds: true })],
  ['browser build()', (v: unknown, operations?: Partial<BuildOperations>) => buildBrowser(v as PlistValue, { operations, dateMilliseconds: true })],
  ['buildBinary()', (v: unknown, operations?: Partial<BuildOperations>) => buildBinary(v as PlistValue, { operations })],
] as const;

describe('build operations', () => {
  it('defaultBuildOperations is frozen', () => {
    expect(Object.isFrozen(defaultBuildOperations)).toBe(true);
  });

  for (const [name, fn] of builders) {
    describe(name, () => {
      it('gives the same output with no, empty or default operations', () => {
        const expected = fn(sample);
        expect(fn(sample, {})).toEqual(expected);
        expect(fn(sample, defaultBuildOperations)).toEqual(expected);
        expect(fn(sample, { ...defaultBuildOperations })).toEqual(expected);
      });

      it('merges partial overrides over the defaults', () => {
        const shifted = fn({ d: new Date(0) }, { timeOf: () => Date.UTC(2001, 0, 1), typeOf: undefined });
        expect(shifted).toEqual(fn({ d: new Date(Date.UTC(2001, 0, 1)) }));
      });

      it('uses inherited members of an operations object', () => {
        class Upper {
          toPrimitive(value: unknown) {
            return typeof value === 'string' ? value.toUpperCase() : (value as number);
          }
        }
        expect(fn(['a', 1], new Upper() as Partial<BuildOperations>)).toEqual(fn(['A', 1]));
      });

      it('only inspects the value through the operations (handle model)', () => {
        const heap = new Heap();
        const ops = heap.buildOperations();
        expect(fn(heap.handle(sample), ops)).toEqual(fn(sample));
        // the root, and one handle per element and dict property read
        expect(heap.size).toBeGreaterThan(30);
      });

      it('can refuse to run getters', () => {
        let ran = false;
        const value = {
          a: 1,
          get b() {
            ran = true;
            return 2;
          },
        };
        const get: BuildOperations['get'] = (target, key) => {
          const desc = Object.getOwnPropertyDescriptor(target, key);
          if (!desc || !('value' in desc)) throw new TypeError(`Refusing to run the getter for ${String(key)}`);
          return desc.value;
        };
        expect(() => fn(value, { get })).toThrow('Refusing to run the getter for b');
        expect(ran).toBe(false);
      });
    });
  }

  it('round-trips the handle model through parse()', () => {
    const heap = new Heap();
    const value = { a: [1, 'x', { b: new Date(0) }], c: new Uint8Array([1]) };
    expect(parse(build(heap.handle(value), { operations: heap.buildOperations() }))).toEqual(value);
    expect(parseBinary(buildBinary(heap.handle(value), { operations: heap.buildOperations() }))).toEqual(value);
  });
});
