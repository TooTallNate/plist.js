/**
 * Type checks that work across realms (iframes, `vm` contexts, workers).
 *
 * `instanceof` compares against this realm's constructor, so a `Date` or
 * `ArrayBuffer` created in another realm fails it. These checks use the
 * built-in brand checks instead: each one calls an intrinsic method that
 * only works on a real object of that type, from any realm. Unlike
 * `Object.prototype.toString` alone, they can't be fooled by `Symbol.toStringTag`.
 * The tag is only used as a cheap pre-filter, so ordinary objects never reach
 * the throwing brand check.
 */

const toString = Object.prototype.toString;

const getTime = Date.prototype.getTime;
const byteLengthGetter = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'byteLength')!.get!;
const typedArrayTagGetter = Object.getOwnPropertyDescriptor(
  Object.getPrototypeOf(Uint8Array.prototype),
  Symbol.toStringTag,
)!.get!;

/** Whether `value` is a `Date`, from any realm. */
export function isDate(value: unknown): value is Date {
  if (typeof value !== 'object' || value === null || toString.call(value) !== '[object Date]') return false;
  try {
    getTime.call(value);
    return true;
  } catch {
    return false;
  }
}

/** Whether `value` is an `ArrayBuffer` (not a `SharedArrayBuffer`), from any realm. */
export function isArrayBuffer(value: unknown): value is ArrayBuffer {
  if (typeof value !== 'object' || value === null || toString.call(value) !== '[object ArrayBuffer]') return false;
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
