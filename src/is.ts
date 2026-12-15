/**
 * Type checks that work across realms (iframes, `vm` contexts, workers).
 *
 * `instanceof` compares against this realm's constructor, so a `Date` or
 * `ArrayBuffer` created in another realm fails it. These checks fall back to
 * the built-in brand checks: each one calls an intrinsic method that only
 * works on a real object of that type, from any realm. They never read
 * `Symbol.toStringTag`, which can be a user getter and can lie.
 */

const ObjectPrototype = Object.prototype;
const ArrayPrototype = Array.prototype;
const getPrototypeOf = Object.getPrototypeOf;
const getTime = Date.prototype.getTime;
const byteLengthGetter = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'byteLength')!.get!;
const typedArrayTagGetter = Object.getOwnPropertyDescriptor(
  getPrototypeOf(Uint8Array.prototype),
  Symbol.toStringTag,
)!.get!;

/**
 * Whether `value` might be a `Date` or `ArrayBuffer`. A typed array,
 * `DataView`, plain object, array or null-prototype object can't be one, so
 * the brand checks (slow when they throw) are skipped for them, as well as
 * for an object with the prototype of the other type (`skip`). A borrowed
 * prototype (`Object.create(Date.prototype)`) still reaches the brand check,
 * so `instanceof` alone is never trusted.
 */
function mayBeBranded(value: unknown, skip: object): value is object {
  if (typeof value !== 'object' || value === null || ArrayBuffer.isView(value)) return false;
  const proto = getPrototypeOf(value);
  return proto !== ObjectPrototype && proto !== null && proto !== ArrayPrototype && proto !== skip;
}

/** Whether `value` is a `Date`, from any realm. */
export function isDate(value: unknown): value is Date {
  if (!mayBeBranded(value, ArrayBuffer.prototype)) return false;
  try {
    getTime.call(value);
    return true;
  } catch {
    return false;
  }
}

/** Whether `value` is an `ArrayBuffer` (not a `SharedArrayBuffer`), from any realm. */
export function isArrayBuffer(value: unknown): value is ArrayBuffer {
  if (!mayBeBranded(value, Date.prototype)) return false;
  try {
    byteLengthGetter.call(value);
    return true;
  } catch {
    return false;
  }
}

/** Whether `value` is a `Uint8Array` (including a Node.js `Buffer`), from any realm. */
export function isUint8Array(value: unknown): value is Uint8Array {
  return ArrayBuffer.isView(value) && typedArrayTagGetter.call(value) === 'Uint8Array';
}
