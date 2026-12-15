/**
 * Side-effect-free access to built-in behavior.
 *
 * The library must observe user input without running user code. That
 * includes getters, `Symbol.toStringTag`/`Symbol.species`/`Symbol.iterator`
 * hooks, and own properties that shadow built-in methods (`date.getTime`,
 * `bytes.byteLength`, `array.map`, ...). It must also keep working if those
 * built-ins are patched after this module loads. So every built-in
 * method or getter applied to user input is captured here once, at load
 * time, and called on the value directly. These checks also work across realms
 * (iframes, `vm` contexts, workers), unlike `instanceof`.
 *
 * Reading the own enumerable string-keyed properties of a dict (and the
 * elements of an array) is the one place user code may run, through getters
 * and Proxy traps. That is inherent to serializing the value, and matches
 * `JSON.stringify()`. Each property is read exactly once.
 */

const { bind, call } = Function.prototype;
/** `uncurryThis(fn)(thisArg, ...args)` is `fn.call(thisArg, ...args)`, immune to later patching */
const uncurryThis: <T, A extends unknown[], R>(fn: (this: T, ...args: A) => R) => (thisArg: T, ...args: A) => R =
  bind.bind(call) as never;

const getter = (proto: object, key: PropertyKey) =>
  uncurryThis(Object.getOwnPropertyDescriptor(proto, key)!.get as (this: unknown) => unknown);

const ObjectPrototype = Object.prototype;
const ArrayPrototype = Array.prototype;
const { getPrototypeOf, keys: objectKeysIntrinsic, defineProperty } = Object;
const isArrayIntrinsic = Array.isArray;
const isViewIntrinsic = ArrayBuffer.isView;
const TypedArrayPrototype = getPrototypeOf(Uint8Array.prototype) as object;

const dateGetTime = uncurryThis(Date.prototype.getTime) as (date: unknown) => number;
const arrayBufferByteLength = getter(ArrayBuffer.prototype, 'byteLength') as (value: unknown) => number;
const typedArrayTag = getter(TypedArrayPrototype, Symbol.toStringTag) as (value: unknown) => string | undefined;
const typedArrayBuffer = getter(TypedArrayPrototype, 'buffer') as (value: unknown) => ArrayBufferLike;
const typedArrayByteOffset = getter(TypedArrayPrototype, 'byteOffset') as (value: unknown) => number;
const typedArrayByteLength = getter(TypedArrayPrototype, 'byteLength') as (value: unknown) => number;
const dataViewBuffer = getter(DataView.prototype, 'buffer') as (value: unknown) => ArrayBufferLike;
const dataViewByteOffset = getter(DataView.prototype, 'byteOffset') as (value: unknown) => number;
const dataViewByteLength = getter(DataView.prototype, 'byteLength') as (value: unknown) => number;

/** `Object.keys()`: own enumerable string keys */
export const objectKeys: (value: object) => string[] = objectKeysIntrinsic;

/** `Array.isArray()`, which works across realms */
export const isArray: (value: unknown) => value is unknown[] = isArrayIntrinsic;

/** `ArrayBuffer.isView()`: a typed array or `DataView`, from any realm */
export const isArrayBufferView: (value: unknown) => value is ArrayBufferView = isViewIntrinsic;

/**
 * Whether `value` might be a `Date` or `ArrayBuffer`. A typed array, `DataView`,
 * plain object, array or null-prototype object can't be one, so the (slower,
 * throwing) brand checks are skipped for them. `getPrototypeOf` has no side
 * effects except on a Proxy, which runs user code anyway when its properties
 * are read.
 */
function mayBeExotic(value: unknown): value is object {
  if (typeof value !== 'object' || value === null) return false;
  if (isViewIntrinsic(value)) return false;
  const proto = getPrototypeOf(value);
  return proto !== ObjectPrototype && proto !== null && proto !== ArrayPrototype;
}

/** Whether `value` is a `Date`, from any realm. Uses the internal slot, not `instanceof`/`Symbol.toStringTag`. */
export function isDate(value: unknown): value is Date {
  if (!mayBeExotic(value)) return false;
  try {
    dateGetTime(value);
    return true;
  } catch {
    return false;
  }
}

/** Whether `value` is an `ArrayBuffer` (not a `SharedArrayBuffer`), from any realm */
export function isArrayBuffer(value: unknown): value is ArrayBuffer {
  if (!mayBeExotic(value)) return false;
  try {
    arrayBufferByteLength(value);
    return true;
  } catch {
    return false;
  }
}

/** Whether `value` is a `Uint8Array` (including a Node.js `Buffer`), from any realm */
export function isUint8Array(value: unknown): value is Uint8Array {
  return isViewIntrinsic(value) && typedArrayTag(value) === 'Uint8Array';
}

/** The time value of a `Date`, without calling a (possibly shadowed) `getTime` */
export function getTime(date: Date): number {
  return dateGetTime(date);
}

/**
 * A local `Uint8Array` over the same memory as an `ArrayBuffer` or any
 * `ArrayBuffer` view (typed array or `DataView`), read through the internal
 * slots, so own `buffer`/`byteOffset`/`byteLength` properties, `Symbol.species`
 * and iterators are never consulted.
 */
export function toBytes(value: ArrayBuffer | ArrayBufferView): Uint8Array {
  if (!isViewIntrinsic(value)) {
    // Checked first: `new Uint8Array()` would iterate any other object
    if (!isArrayBuffer(value)) throw new TypeError('Expected an ArrayBuffer or ArrayBuffer view');
    return new Uint8Array(value);
  }
  if (typedArrayTag(value) !== undefined) {
    return new Uint8Array(typedArrayBuffer(value), typedArrayByteOffset(value), typedArrayByteLength(value));
  }
  return new Uint8Array(dataViewBuffer(value), dataViewByteOffset(value), dataViewByteLength(value));
}

/**
 * Create an own enumerable data property on a fresh `{}`, like an object
 * literal does. Unlike `obj[key] = value`, this never runs a setter inherited
 * from a (possibly polluted) `Object.prototype`, and works when
 * `Object.prototype` is frozen (`obj.toString = ...` would fail there).
 */
export function defineValue(obj: { [key: string]: unknown }, key: string, value: unknown): void {
  // Fast path: `obj` is a fresh `{}`, so plain assignment only differs when
  // `Object.prototype` has `key` (a polluted setter, or a non-writable
  // built-in on a frozen prototype). The `in` check has no side effects.
  if (!(key in ObjectPrototype)) {
    obj[key] = value;
    return;
  }
  defineProperty(obj, key, { __proto__: null, value, writable: true, enumerable: true, configurable: true } as PropertyDescriptor);
}
