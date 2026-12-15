import type { ParseOptions, PlistValue, PlistValueWithoutBigInt } from './parse-xml.js';
import { type ParseOperations, defaultParseOperations, mergeOperations } from './operations.js';

// With `bigint` (the default), integers that don't fit a safe `number` stay exact
function asSafeNumber(value: bigint, bigint: boolean): number | bigint {
  const number = Number(value);
  return bigint && !Number.isSafeInteger(number) ? value : number;
}

const EPOCH_2001 = 978307200000; // ms between 1970-01-01 and 2001-01-01

function readSizedInt(view: DataView, offset: number, size: number): number {
  switch (size) {
    case 1: return view.getUint8(offset);
    case 2: return view.getUint16(offset);
    case 4: return view.getUint32(offset);
    case 8: {
      const hi = view.getUint32(offset);
      const lo = view.getUint32(offset + 4);
      // For values that fit in safe integer range
      return hi * 0x100000000 + lo;
    }
    default:
      throw new Error(`Unsupported int size: ${size}`);
  }
}

/**
 * Parse a binary plist (bplist00 format) into a PlistValue.
 *
 * Integers outside the safe integer range are returned as an exact `bigint`.
 * Pass `{ bigint: false }` to get every integer as a (possibly rounded)
 * `number`, as in v5.
 */
export function parseBinary(
  data: Uint8Array,
  opts: ParseOptions & { operations: Partial<ParseOperations> },
): unknown;
export function parseBinary(
  data: Uint8Array,
  opts: ParseOptions & { bigint: false },
): PlistValueWithoutBigInt;
export function parseBinary(data: Uint8Array, opts?: ParseOptions): PlistValue;
export function parseBinary(data: Uint8Array, opts?: ParseOptions): unknown {
  const bigint = opts?.bigint !== false;
  const ops = mergeOperations(defaultParseOperations, opts?.operations);
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const len = data.byteLength;

  // Validate header
  const header = String.fromCharCode(...data.subarray(0, 8));
  if (header !== 'bplist00') {
    throw new Error('Invalid binary plist: bad magic');
  }

  if (len < 8 + 32) {
    throw new Error('Invalid binary plist: file too short');
  }

  // Read trailer (last 32 bytes)
  const trailerOffset = len - 32;
  const offsetTableOffsetSize = view.getUint8(trailerOffset + 6);
  const objectRefSize = view.getUint8(trailerOffset + 7);
  const numObjects = readSizedInt(view, trailerOffset + 8, 8);
  const topObject = readSizedInt(view, trailerOffset + 16, 8);
  const offsetTableOffset = readSizedInt(view, trailerOffset + 24, 8);

  if (![1, 2, 4, 8].includes(offsetTableOffsetSize) || ![1, 2, 4, 8].includes(objectRefSize)) {
    throw new Error('Invalid binary plist: bad trailer int size');
  }
  if (
    numObjects < 1 ||
    topObject >= numObjects ||
    offsetTableOffset < 8 ||
    offsetTableOffset + numObjects * offsetTableOffsetSize > trailerOffset
  ) {
    throw new Error('Invalid binary plist: bad trailer');
  }

  // Read offset table
  const offsets: number[] = [];
  for (let i = 0; i < numObjects; i++) {
    const objOffset = readSizedInt(view, offsetTableOffset + i * offsetTableOffsetSize, offsetTableOffsetSize);
    if (objOffset < 8 || objOffset >= offsetTableOffset) {
      throw new Error(`Invalid binary plist: bad offset for object ${i}`);
    }
    offsets.push(objOffset);
  }

  // Each object is parsed at most once. Without this, objects referenced
  // from multiple places would be re-parsed every time, allowing a small
  // input to expand exponentially. The cache is keyed by byte offset rather
  // than object index, since several offset table entries may point at the
  // same offset. `inProgress` detects reference cycles. Values come from
  // `ops` and are never inspected. Strings are decoded host-side, with their
  // own cache, since they are used as dict keys too.
  const cache = new Map<number, unknown>();
  const stringCache = new Map<number, string>();
  const inProgress = new Set<number>();

  // Objects at distinct offsets can still overlap one another's bytes, so a
  // crafted file could describe many large strings or collections that share
  // the same payload and expand quadratically. Every object (collection refs,
  // string characters) must lie within the object area, and a well-formed
  // file never materializes more payload bytes than that area holds, so
  // anything beyond it is rejected.
  const objectAreaEnd = offsetTableOffset;
  let budget = objectAreaEnd - 8;

  function claim(offset: number, byteLength: number): void {
    if (!Number.isSafeInteger(byteLength) || byteLength > objectAreaEnd - offset) {
      throw new Error('Invalid binary plist: object extends past object area');
    }
    budget -= byteLength;
    if (budget < 0) {
      throw new Error('Invalid binary plist: overlapping objects');
    }
  }

  function readRef(offset: number): number {
    const ref = readSizedInt(view, offset, objectRefSize);
    if (ref >= numObjects) {
      throw new Error(`Invalid binary plist: object ref ${ref} out of range`);
    }
    return ref;
  }

  /**
   * Read the (extended) size of the object at `objOffset`, whose marker is
   * `marker`, into `headerSize`, and the offset of its payload into
   * `headerEnd` (no object is allocated on this hot path)
   */
  let headerSize = 0;
  let headerEnd = 0;
  function readHeader(objOffset: number, marker: number): void {
    let offset = objOffset + 1;
    const type = marker >> 4;
    let size = marker & 0x0f;

    // Read extended size
    if (type !== 0 && type !== 8 && size === 0x0f) {
      const extMarker = view.getUint8(offset);
      offset++;
      const extSize = 1 << (extMarker & 0x0f);
      size = readSizedInt(view, offset, extSize);
      offset += extSize;
    }
    headerSize = size;
    headerEnd = offset;
  }

  /** Decode the ASCII (0x5) or UTF-16BE (0x6) string object at `objOffset` */
  function readString(objOffset: number, type: number, offset: number, size: number): string {
    const cached = stringCache.get(objOffset);
    if (cached !== undefined) return cached;
    let s = '';
    if (type === 0x5) {
      claim(offset, size);
      for (let i = 0; i < size; i++) {
        s += String.fromCharCode(view.getUint8(offset + i));
      }
    } else {
      claim(offset, size * 2);
      for (let i = 0; i < size; i++) {
        s += String.fromCharCode(view.getUint16(offset + i * 2));
      }
    }
    stringCache.set(objOffset, s);
    return s;
  }

  /**
   * Decode a dict key, which must be a string object. A key that isn't a
   * string (e.g. a ref to a container) is rejected, so the `__proto__` check
   * can't be bypassed by a value that merely coerces to that string.
   */
  function parseKey(index: number): string {
    const objOffset = offsets[index];
    const cached = stringCache.get(objOffset);
    if (cached !== undefined) return cached;
    const marker = view.getUint8(objOffset);
    const type = marker >> 4;
    if (type !== 0x5 && type !== 0x6) {
      // the `typeof` the value would have had
      const kind =
        type === 0x0 ? (marker === 0x00 ? 'object' : 'boolean')
          : type === 0x1 || type === 0x2 ? 'number'
          : 'object';
      throw new Error(`Invalid plist dictionary key of type ${kind}`);
    }
    readHeader(objOffset, marker);
    const key = readString(objOffset, type, headerEnd, headerSize);
    if (key === '__proto__') {
      throw new Error(
        '__proto__ keys can lead to prototype pollution. More details on CVE-2022-22912'
      );
    }
    return key;
  }

  function parseObject(index: number): unknown {
    const objOffset = offsets[index];
    const cached = cache.get(objOffset);
    if (cached !== undefined || cache.has(objOffset)) return cached;
    if (inProgress.has(objOffset)) {
      throw new Error('Invalid binary plist: circular object reference');
    }
    inProgress.add(objOffset);
    try {
      const marker = view.getUint8(objOffset);
      const value = parseObjectUncached(objOffset, marker);
      // Date and data objects are mutable and cheap to recreate, so don't
      // share instances between references to avoid surprising aliasing
      const type = marker >> 4;
      if (type !== 0x3 && type !== 0x4) {
        cache.set(objOffset, value);
      }
      return value;
    } finally {
      inProgress.delete(objOffset);
    }
  }

  function parseObjectUncached(objOffset: number, marker: number): unknown {
    readHeader(objOffset, marker);
    const type = marker >> 4;
    const size = headerSize;
    const offset = headerEnd;

    switch (type) {
      case 0x0: // singletons
        if (marker === 0x00) return ops.fromPrimitive(null);
        if (marker === 0x08) return ops.fromPrimitive(false);
        if (marker === 0x09) return ops.fromPrimitive(true);
        throw new Error(`Unknown singleton: 0x${marker.toString(16)}`);

      case 0x1: { // int
        const byteCount = 1 << size;
        if (byteCount <= 4) {
          return ops.fromPrimitive(readSizedInt(view, offset, byteCount));
        }
        if (byteCount === 8) {
          return ops.fromPrimitive(asSafeNumber(view.getBigInt64(offset), bigint));
        }
        if (byteCount === 16) {
          // Written for values from 2^63 up to 2^64 - 1 (CoreFoundation,
          // plistlib); read as a signed 128 bit int like they do
          const hi = view.getBigInt64(offset);
          const lo = view.getBigUint64(offset + 8);
          return ops.fromPrimitive(asSafeNumber((hi << 64n) | lo, bigint));
        }
        throw new Error(`Unsupported int size: ${byteCount}`);
      }

      case 0x2: { // real
        const byteCount = 1 << size;
        if (byteCount !== 4 && byteCount !== 8) {
          throw new Error(`Unsupported real size: ${byteCount}`);
        }
        claim(offset, byteCount);
        return ops.fromPrimitive(byteCount === 4 ? view.getFloat32(offset) : view.getFloat64(offset));
      }

      case 0x3: { // date
        const timestamp = view.getFloat64(offset);
        return ops.createDate(timestamp * 1000 + EPOCH_2001);
      }

      case 0x4: { // data
        // A view onto the input, not a copy, so not charged to the budget
        if (size > objectAreaEnd - offset) {
          throw new Error('Invalid binary plist: object extends past object area');
        }
        return ops.createData(new Uint8Array(data.buffer, data.byteOffset + offset, size));
      }

      case 0x5: // ASCII string
      case 0x6: // UTF-16BE string
        return ops.fromPrimitive(readString(objOffset, type, offset, size));

      case 0x8: { // UID
        const byteCount = size + 1;
        claim(offset, byteCount);
        let uid = 0;
        for (let i = 0; i < byteCount; i++) {
          uid = uid * 256 + view.getUint8(offset + i);
          if (uid > 0xffffffff) throw new RangeError('Binary plist UID exceeds 32 bits');
        }
        const dict = ops.createDict();
        ops.set(dict, 'CF$UID', ops.fromPrimitive(uid));
        return dict;
      }

      case 0xa: { // array
        claim(offset, size * objectRefSize);
        const arr = ops.createArray();
        for (let i = 0; i < size; i++) {
          const ref = readRef(offset + i * objectRefSize);
          ops.set(arr, i, parseObject(ref));
        }
        return arr;
      }

      case 0xd: { // dict
        claim(offset, size * 2 * objectRefSize);
        const dict = ops.createDict();
        for (let i = 0; i < size; i++) {
          const keyRef = readRef(offset + i * objectRefSize);
          const valRef = readRef(offset + (size + i) * objectRefSize);
          ops.set(dict, parseKey(keyRef), parseObject(valRef));
        }
        return dict;
      }

      default:
        throw new Error(`Unknown object type: 0x${type.toString(16)}`);
    }
  }

  return parseObject(topObject);
}
