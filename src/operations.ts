import { isArrayBuffer, isDate, isUint8Array } from './is.js';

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
 * Merges caller-provided overrides over the defaults. Iterating the default
 * keys (not the override's own keys) means a nullish member falls back to
 * the default, and inherited members (e.g. from a class instance) are used.
 */
export function mergeOperations<T extends object>(defaults: Readonly<T>, overrides: Partial<T> | undefined): Readonly<T> {
  if (!overrides) return defaults;
  const merged = {} as T;
  for (const key of Object.keys(defaults) as (keyof T)[]) {
    merged[key] = overrides[key] ?? defaults[key];
  }
  return merged;
}
