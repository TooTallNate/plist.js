import type { BuildOperations, ParseOperations } from '../../src/index.js';

/*
 * Example: operations that observe and create values without running user
 * code. Not part of the public API; it lives in the test suite as a worked
 * example of the `operations` option (see "Operations that don't run user
 * code" in the README), and test/hardened-operations.test.ts keeps the
 * operations interface honest for this use case. Copy it into your project
 * and adapt it as needed.
 *
 * Every built-in they apply to a value is captured here, when the module
 * loads, and called on the value directly. So own properties that shadow
 * built-in members (`date.getTime`, `bytes.byteLength`, `Symbol.toStringTag`,
 * `Symbol.species`, ...) and built-ins patched later have no effect. Type
 * checks use internal slots (brand checks), which also work across realms.
 *
 * Limits: a Proxy runs its traps (`getPrototypeOf`, `ownKeys`,
 * `getOwnPropertyDescriptor`) whatever the operations do; there is no way
 * to detect a Proxy from JavaScript. These operations cover how the library
 * touches *values*; its own internals (and xmlbuilder, in the Node `build()`)
 * still use the built-ins of the moment, like any library.
 */

const { bind, call } = Function.prototype;
/** `uncurryThis(fn)(thisArg, ...args)` is `fn.call(thisArg, ...args)`, immune to later patching */
const uncurryThis: <T, A extends unknown[], R>(fn: (this: T, ...args: A) => R) => (thisArg: T, ...args: A) => R =
  bind.bind(call) as never;

const {
  getPrototypeOf,
  getOwnPropertyDescriptor,
  defineProperty,
  keys: objectKeys,
  hasOwn,
  freeze,
} = Object;
const getter = (proto: object, key: PropertyKey) =>
  uncurryThis(getOwnPropertyDescriptor(proto, key)!.get as (this: unknown) => unknown);

const ObjectPrototype = Object.prototype;
const ArrayPrototype = Array.prototype;
const DatePrototype = Date.prototype;
const ArrayBufferPrototype = ArrayBuffer.prototype;
const DateConstructor = Date;
const Uint8ArrayConstructor = Uint8Array;
const TypeErrorConstructor = TypeError;
const StringConstructor = String;
const isArray = Array.isArray;
const isView = ArrayBuffer.isView;
const TypedArrayPrototype = getPrototypeOf(Uint8Array.prototype) as object;

const dateGetTime = uncurryThis(DatePrototype.getTime) as (date: unknown) => number;
const arrayBufferByteLength = getter(ArrayBufferPrototype, 'byteLength') as (value: unknown) => number;
const typedArrayTag = getter(TypedArrayPrototype, Symbol.toStringTag) as (value: unknown) => string | undefined;
const typedArrayBuffer = getter(TypedArrayPrototype, 'buffer') as (value: unknown) => ArrayBuffer;
const typedArrayByteOffset = getter(TypedArrayPrototype, 'byteOffset') as (value: unknown) => number;
const typedArrayByteLength = getter(TypedArrayPrototype, 'byteLength') as (value: unknown) => number;
const dataViewBuffer = getter(DataView.prototype, 'buffer') as (value: unknown) => ArrayBuffer;
const dataViewByteOffset = getter(DataView.prototype, 'byteOffset') as (value: unknown) => number;
const dataViewByteLength = getter(DataView.prototype, 'byteLength') as (value: unknown) => number;

/**
 * Whether `value` (an object) might be a `Date` or `ArrayBuffer`. A typed
 * array, `DataView`, plain object, array or null-prototype object can't be
 * one, so the brand checks (slow when they throw) are skipped for them, and
 * for an object with the prototype of the other type (`skip`).
 */
function mayBeBranded(value: object, skip: object): boolean {
  if (isView(value)) return false;
  const proto = getPrototypeOf(value);
  return proto !== ObjectPrototype && proto !== null && proto !== ArrayPrototype && proto !== skip;
}

function isDate(value: object): boolean {
  if (!mayBeBranded(value, ArrayBufferPrototype)) return false;
  try {
    dateGetTime(value);
    return true;
  } catch {
    return false;
  }
}

function isArrayBuffer(value: object): boolean {
  if (!mayBeBranded(value, DatePrototype)) return false;
  try {
    arrayBufferByteLength(value);
    return true;
  } catch {
    return false;
  }
}

/**
 * `BuildOperations` that never run user code, apart from Proxy traps:
 *
 * - types are checked with brand checks (internal slots), never `instanceof`
 *   or `Symbol.toStringTag`
 * - dates and data are read through captured built-in getters
 * - properties are read through their descriptors, and a getter is
 *   **refused** with a `TypeError` instead of being run
 * - an array hole is `undefined`, never a value inherited from
 *   `Array.prototype`
 *
 * Pass them as `operations`, or spread them and override members.
 */
export const hardenedBuildOperations: Readonly<BuildOperations> = freeze({
  typeOf: (value: unknown) => (value === null ? 'null' : typeof value),
  toPrimitive: (value: boolean | number | bigint | string) => value,
  kindOf: (value: object) =>
    isArray(value)
      ? 'array'
      : isDate(value)
        ? 'date'
        : isView(value) || isArrayBuffer(value)
          ? 'data'
          : 'dict',
  timeOf: (date: Date) => dateGetTime(date),
  bytesOf: (data: ArrayBuffer | ArrayBufferView) => {
    if (!isView(data)) return new Uint8ArrayConstructor(data as ArrayBuffer);
    if (typedArrayTag(data) !== undefined) {
      return new Uint8ArrayConstructor(typedArrayBuffer(data), typedArrayByteOffset(data), typedArrayByteLength(data));
    }
    return new Uint8ArrayConstructor(dataViewBuffer(data), dataViewByteOffset(data), dataViewByteLength(data));
  },
  // `length` of an array is an own data property, never a getter
  lengthOf: (array: unknown[]) => getOwnPropertyDescriptor(array, 'length')!.value as number,
  keysOf: (dict: object) => objectKeys(dict),
  get: (value: object, key: string | number) => {
    const desc = getOwnPropertyDescriptor(value, key);
    if (desc === undefined) return undefined;
    // Own checks only: `desc.get` on a data descriptor would read a
    // (possibly polluted) `Object.prototype.get`
    if (!hasOwn(desc, 'value')) {
      throw new TypeErrorConstructor(`Refusing to run the getter of property ${StringConstructor(key)}`);
    }
    return desc.value;
  },
} satisfies BuildOperations);

/**
 * `ParseOperations` that are immune to built-ins patched after load: dates
 * are created with the captured `Date`, and every dict property and array
 * element is created with the captured `Object.defineProperty`, so no
 * setter on `Object.prototype` or `Array.prototype` can run.
 */
export const hardenedParseOperations: Readonly<ParseOperations> = freeze({
  fromPrimitive: (value: string | number | bigint | boolean | null) => value,
  createDate: (time: number) => new DateConstructor(time),
  createData: (bytes: Uint8Array) => bytes,
  createArray: (): unknown[] => [],
  createDict: (): Record<string, unknown> => ({}),
  set: (target: Record<string | number, unknown>, key: string | number, value: unknown) => {
    // Fast path: plain assignment to a fresh `{}` or `[]` creates an own
    // data property unless the prototype chain has `key`. Object.prototype
    // can't be a Proxy and its prototype is always null, so `in` on it has
    // no side effects; Array.prototype's own properties are checked
    // directly, in case its prototype was replaced.
    if (
      typeof key === 'number'
        ? !hasOwn(ArrayPrototype, key) && !hasOwn(ObjectPrototype, key) && getPrototypeOf(ArrayPrototype) === ObjectPrototype
        : !(key in ObjectPrototype)
    ) {
      target[key] = value;
      return;
    }
    defineProperty(target, key, {
      __proto__: null,
      value,
      writable: true,
      enumerable: true,
      configurable: true,
    } as PropertyDescriptor);
  },
} satisfies ParseOperations);
