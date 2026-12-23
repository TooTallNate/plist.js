import { isArrayBuffer, isDate, isUint8Array } from './is.js';
import { defineValue } from './safe-key.js';

/**
 * The operations `build()`, the browser `build()` and `buildBinary()` use to
 * inspect the value being serialized. Every type check, property read and
 * conversion on the input goes through this interface, so the builders never
 * touch the value directly.
 *
 * Pass overrides as the `operations` option. Omitted members fall back to
 * `defaultBuildOperations`, the native behavior. Use cases:
 *
 * - **Side-effect-free serialization:** replace operations that can run user
 *   code (getters, Proxy traps, patched built-ins, own properties shadowing
 *   `getTime` or `byteLength`) with implementations built on captured
 *   intrinsics and property descriptors.
 * - **Foreign-runtime serialization:** build a plist from values that live in
 *   another JavaScript runtime (a `node:vm` context, a WASM-hosted engine, a
 *   remote process) by implementing the operations over handle objects. A
 *   "value" can be any opaque token, as long as the operations agree on what
 *   it means.
 *
 * Naming follows devalue: `xxxOf` returns host data about the value
 * (`typeOf`, `kindOf`, `timeOf`, `bytesOf`, `lengthOf`, `keysOf`), `toXxx`
 * converts the whole value to host data, and `get` returns a constituent,
 * which stays in value space.
 */
export interface BuildOperations {
  /**
   * Classifies a value. Same contract as the `typeof` operator, except
   * `null` must be reported as `'null'`.
   */
  typeOf(
    value: any,
  ):
    | 'undefined'
    | 'null'
    | 'boolean'
    | 'number'
    | 'bigint'
    | 'string'
    | 'symbol'
    | 'function'
    | 'object';
  /**
   * Returns the host primitive for a value whose `typeOf` is `'boolean'`,
   * `'number'`, `'bigint'` or `'string'`. Default: the value itself.
   */
  toPrimitive(value: any): boolean | number | bigint | string;
  /**
   * Classifies a value whose `typeOf` is `'object'`: an array, a `Date`, data
   * (an `ArrayBuffer`, typed array or `DataView`), or anything else, which is
   * written as a dict. Hardened implementations should use brand checks
   * (internal slots), not `instanceof` or `Symbol.toStringTag`.
   */
  kindOf(value: any): 'array' | 'date' | 'data' | 'dict';
  /** Returns the time value of a `Date`, in ms since the epoch. Equivalent to `date.getTime()`. */
  timeOf(date: any): number;
  /**
   * Returns the bytes of a data value as a host `Uint8Array`. It may share
   * memory with the value; the builders only read it.
   */
  bytesOf(data: any): Uint8Array;
  /** Returns the length of an array value. Called once per array. */
  lengthOf(array: any): number;
  /**
   * Returns the keys of a dict value that are written, in order. Default:
   * `Object.keys()`, the own enumerable string keys.
   */
  keysOf(dict: any): string[];
  /**
   * Reads an element of an array (`key` is an index) or a property of a dict
   * (`key` is one of its `keysOf`). Called once per element and property.
   * Equivalent to `value[key]`.
   */
  get(value: any, key: string | number): any;
}

/**
 * The native implementation of `BuildOperations`, used for every member that
 * isn't overridden. The object is frozen, since all builds share it.
 */
export const defaultBuildOperations: Readonly<BuildOperations> = Object.freeze({
  typeOf: (value: unknown) => (value === null ? 'null' : typeof value),
  toPrimitive: (value: boolean | number | bigint | string) => value,
  kindOf: (value: object) =>
    Array.isArray(value)
      ? 'array'
      : isDate(value)
        ? 'date'
        : ArrayBuffer.isView(value) || isArrayBuffer(value)
          ? 'data'
          : 'dict',
  timeOf: (date: Date) => date.getTime(),
  bytesOf: (data: ArrayBuffer | ArrayBufferView) =>
    !ArrayBuffer.isView(data)
      ? new Uint8Array(data)
      : isUint8Array(data)
        ? data
        : new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
  lengthOf: (array: unknown[]) => array.length,
  keysOf: (dict: object) => Object.keys(dict),
  get: (value: Record<string | number, unknown>, key: string | number) => value[key],
} satisfies BuildOperations);

/**
 * Whether a value of this `typeOf` has no plist equivalent. The builders
 * leave such a value out of an array, and leave it out of a dict with its
 * key, like `JSON.stringify()` does for dicts.
 */
export function isSkippedType(type: ReturnType<BuildOperations['typeOf']>): boolean {
  return type === 'undefined' || type === 'function' || type === 'symbol';
}

/**
 * Merges caller-provided overrides over the defaults. Iterating the default
 * keys (not the override's own keys) means a nullish member falls back to
 * the default, and inherited members (e.g. from a class instance) are used.
 */
export function mergeOperations<T extends object>(defaults: Readonly<T>, overrides: Partial<T> | undefined): Readonly<T> {
  if (!overrides) return defaults;
  const merged = {} as T;
  const keys = objectKeys(defaults) as (keyof T)[];
  for (let i = 0; i < keys.length; i++) {
    merged[keys[i]] = overrides[keys[i]] ?? defaults[keys[i]];
  }
  return merged;
}

// captured, so that operations passed in still apply if `Object.keys` is patched later
const objectKeys = Object.keys;

/**
 * The operations `parse()`, `parseBinary()` and `parseOpenStep()` use to
 * create the values they return. Every value a parser creates goes through
 * this interface, and parsers never inspect the values they create; they
 * only pass them back into other operations. All validation happens on the
 * input, before an operation is called.
 *
 * Pass overrides as the `operations` option. Omitted members fall back to
 * `defaultParseOperations`, the native behavior. Use cases:
 *
 * - **Cross-realm parsing:** create values with the intrinsics of another
 *   realm (a `node:vm` context), so `instanceof` works inside it.
 * - **Foreign-runtime parsing:** create values inside another JavaScript
 *   runtime (a WASM-hosted engine, a remote process) and return opaque
 *   handles to them.
 *
 * Containers are created empty and then populated, in document order.
 */
export interface ParseOperations {
  /** Creates a string, number, bigint, boolean or `null` value. Default: the primitive itself. */
  fromPrimitive(value: string | number | bigint | boolean | null): any;
  /** Creates a `Date` from a time value in ms since the epoch. Default: `new Date(time)`. */
  createDate(time: number): any;
  /**
   * Creates a data value from bytes. Default: `bytes` itself. For a binary
   * plist, `bytes` is a view onto the input, not a copy.
   */
  createData(bytes: Uint8Array): any;
  /** Creates an empty array. Default: `[]`. */
  createArray(): any;
  /** Creates an empty dict. Default: `{}`. */
  createDict(): any;
  /**
   * Adds an element to an array (`key` is the next index, starting at 0) or
   * a property to a dict (`key` is a string, never `__proto__`). A dict key
   * may repeat when an XML or OpenStep plist has duplicate keys, and the
   * last value wins. In a binary plist the first value wins, like
   * CoreFoundation, and `set` is only called for the first one.
   * The default creates own data properties, so a setter on a polluted
   * `Object.prototype` never runs.
   */
  set(target: any, key: string | number, value: any): void;
}

/**
 * The native implementation of `ParseOperations`, used for every member that
 * isn't overridden. The object is frozen, since all parses share it.
 */
export const defaultParseOperations: Readonly<ParseOperations> = Object.freeze({
  fromPrimitive: (value: string | number | bigint | boolean | null) => value,
  createDate: (time: number) => new Date(time),
  createData: (bytes: Uint8Array) => bytes,
  createArray: (): unknown[] => [],
  createDict: (): Record<string, unknown> => ({}),
  set: (target: Record<string, unknown> & unknown[], key: string | number, value: unknown) => {
    if (typeof key === 'number') target[key] = value;
    else defineValue(target, key, value);
  },
} satisfies ParseOperations);
