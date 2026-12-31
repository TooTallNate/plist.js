import type { PlistValue } from './parse.js';
import { BPLIST_MAGIC, EPOCH_2001 } from './bplist.js';
import { isIntegerInRange, isIntegerNumber } from './integer.js';
import { type BuildOperations, defaultBuildOperations, isSkippedType, mergeOperations } from './operations.js';

/** Write an unsigned 1, 2 or 4 byte big-endian int */
function writeSizedInt(view: DataView, offset: number, size: number, value: number): void {
  switch (size) {
    case 1:
      view.setUint8(offset, value);
      break;
    case 2:
      view.setUint16(offset, value);
      break;
    case 4:
      view.setUint32(offset, value);
      break;
  }
}

/**
 * Prefix `payload` with an object marker for `typeNibble`. A size below 15
 * goes in the marker; a larger one follows it as an int object.
 */
function withSizeHeader(typeNibble: number, size: number, payload: Uint8Array): Uint8Array {
  if (size < 15) {
    const buf = new Uint8Array(1 + payload.length);
    buf[0] = (typeNibble << 4) | size;
    buf.set(payload, 1);
    return buf;
  }
  const pow = size <= 0xff ? 0 : size <= 0xffff ? 1 : 2;
  const sizeBytes = 1 << pow;
  const buf = new Uint8Array(1 + 1 + sizeBytes + payload.length);
  buf[0] = (typeNibble << 4) | 0x0f;
  buf[1] = 0x10 | pow;
  writeSizedInt(new DataView(buf.buffer), 2, sizeBytes, size);
  buf.set(payload, 2 + sizeBytes);
  return buf;
}

type Primitive = string | number | bigint | boolean | null;

/**
 * One object of the object table. Everything the serializer needs is
 * recorded here while flattening, so the user's value is inspected (and each
 * dict value read) exactly once.
 */
type ObjEntry =
  | { kind: 'primitive'; value: Primitive }
  | { kind: 'date'; time: number }
  | { kind: 'data'; data: Uint8Array }
  | { kind: 'array'; childRefs: number[] }
  | { kind: 'dict'; keyRefs: number[]; valueRefs: number[] }
  /** A one-key `{ "CF$UID": n }` dict, written as a binary UID */
  | { kind: 'uid'; uid: number };

/**
 * Flatten a PlistValue into an object table, returning the list of entries.
 * The root object is always at index 0.
 */
function flattenObjects(root: unknown, ops: Readonly<BuildOperations>): ObjEntry[] {
  const objects: ObjEntry[] = [];
  // Map for deduplicating primitives (strings, numbers, booleans, null)
  const primitiveMap = new Map<string, number>();

  function addPrimitive(val: Primitive): number {
    const key = typeof val === 'string'
      ? `s:${val}`
      : typeof val === 'number'
        ? `n:${val}`
        : typeof val === 'boolean'
          ? `b:${val}`
          : typeof val === 'bigint'
            ? `bi:${val}`
            : 'null';
    const existing = primitiveMap.get(key);
    if (existing !== undefined) return existing;
    const idx = objects.length;
    objects.push({ kind: 'primitive', value: val });
    primitiveMap.set(key, idx);
    return idx;
  }

  // The value is only inspected through `ops`
  function visit(val: unknown, type = ops.typeOf(val)): number {
    if (type === 'null') return addPrimitive(null);
    if (type === 'boolean' || type === 'number' || type === 'bigint' || type === 'string') {
      return addPrimitive(ops.toPrimitive(val));
    }

    // only the root can still be undefined, a symbol or a function here. They
    // go down the dict path, as they always have (`keysOf` throws for undefined)
    const kind = type === 'object' ? ops.kindOf(val) : 'dict';

    if (kind === 'date') {
      const time = ops.timeOf(val);
      // An invalid Date throws, as in build()
      if (!Number.isFinite(time)) throw new RangeError('Invalid time value');
      const idx = objects.length;
      objects.push({ kind: 'date', time });
      return idx;
    }

    // every ArrayBuffer view is <data>, as in build()
    if (kind === 'data') {
      const idx = objects.length;
      objects.push({ kind: 'data', data: ops.bytesOf(val) });
      return idx;
    }

    if (kind === 'array') {
      const idx = objects.length;
      const childRefs: number[] = [];
      objects.push({ kind: 'array', childRefs });
      for (let i = 0, n = ops.lengthOf(val); i < n; i++) {
        const child = ops.get(val, i);
        const childType = ops.typeOf(child);
        if (!isSkippedType(childType)) childRefs.push(visit(child, childType));
      }
      return idx;
    }

    // each value is read exactly once
    const allKeys = ops.keysOf(val);
    const keys: string[] = [];
    const values: unknown[] = [];
    const types: ReturnType<BuildOperations['typeOf']>[] = [];
    for (let i = 0; i < allKeys.length; i++) {
      const child = ops.get(val, allKeys[i]);
      const childType = ops.typeOf(child);
      if (isSkippedType(childType)) continue;
      keys.push(allKeys[i]);
      values.push(child);
      types.push(childType);
    }

    if (keys.length === 1 && keys[0] === 'CF$UID') {
      const valueType = types[0];
      if (valueType === 'number' || valueType === 'bigint') {
        const value = ops.toPrimitive(values[0]);
        const uid = typeof value === 'bigint' ? Number(value) : value;
        if (typeof uid === 'number' && Number.isInteger(uid) && uid >= 0 && uid <= 0xffffffff) {
          const idx = objects.length;
          objects.push({ kind: 'uid', uid });
          return idx;
        }
      }
    }

    // Dict
    const idx = objects.length;
    const keyRefs: number[] = [];
    const valueRefs: number[] = [];
    objects.push({ kind: 'dict', keyRefs, valueRefs });
    for (let i = 0; i < keys.length; i++) keyRefs.push(addPrimitive(keys[i]));
    for (let i = 0; i < values.length; i++) valueRefs.push(visit(values[i], types[i]));
    return idx;
  }

  visit(root);
  return objects;
}

/**
 * Write an int object the way CoreFoundation and Python's plistlib do:
 * non-negative values below 2^32 as an unsigned 1, 2 or 4 byte int, negative
 * values and values below 2^63 as a signed 8 byte int, and values from 2^63
 * up to 2^64 - 1 as a 16 byte int.
 */
function serializeInteger(value: bigint): Uint8Array {
  if (!isIntegerInRange(value)) {
    throw new RangeError(`Integer ${value} does not fit in a binary plist int`);
  }
  const pow =
    value < 0n ? 3
      : value <= 0xffn ? 0
      : value <= 0xffffn ? 1
      : value <= 0xffffffffn ? 2
      : value < 1n << 63n ? 3
      : 4;
  const byteCount = 1 << pow;
  const buf = new Uint8Array(1 + byteCount);
  buf[0] = 0x10 | pow;
  let bits = BigInt.asUintN(byteCount * 8, value);
  for (let i = byteCount; i >= 1; i--) {
    buf[i] = Number(bits & 0xffn);
    bits >>= 8n;
  }
  return buf;
}

function serializeObject(entry: ObjEntry, refSize: number): Uint8Array {
  if (entry.kind === 'date') {
    const buf = new Uint8Array(9);
    const v = new DataView(buf.buffer);
    buf[0] = 0x33;
    v.setFloat64(1, (entry.time - EPOCH_2001) / 1000);
    return buf;
  }

  if (entry.kind === 'data') {
    return withSizeHeader(0x4, entry.data.length, entry.data);
  }

  if (entry.kind === 'array') {
    const refs = entry.childRefs;
    const payload = new Uint8Array(refs.length * refSize);
    const pv = new DataView(payload.buffer);
    for (let i = 0; i < refs.length; i++) {
      writeSizedInt(pv, i * refSize, refSize, refs[i]);
    }
    return withSizeHeader(0xa, refs.length, payload);
  }

  // UID (a one-key { "CF$UID": n } dict, range-checked in flattenObjects)
  if (entry.kind === 'uid') {
    const uid = entry.uid;
    const size = uid <= 0xff ? 1 : uid <= 0xffff ? 2 : 4;
    const buf = new Uint8Array(1 + size);
    buf[0] = 0x80 | (size - 1);
    writeSizedInt(new DataView(buf.buffer), 1, size, uid);
    return buf;
  }

  if (entry.kind === 'dict') {
    const keyRefs = entry.keyRefs;
    const valueRefs = entry.valueRefs;
    const n = keyRefs.length;
    const payload = new Uint8Array(n * 2 * refSize);
    const pv = new DataView(payload.buffer);
    for (let i = 0; i < n; i++) {
      writeSizedInt(pv, i * refSize, refSize, keyRefs[i]);
    }
    for (let i = 0; i < n; i++) {
      writeSizedInt(pv, (n + i) * refSize, refSize, valueRefs[i]);
    }
    return withSizeHeader(0xd, n, payload);
  }

  const val = entry.value;

  if (val === null) return new Uint8Array([0x00]);
  if (typeof val === 'boolean') return new Uint8Array([val ? 0x09 : 0x08]);

  if (typeof val === 'bigint') {
    return serializeInteger(val);
  }

  if (typeof val === 'number') {
    // Integers that fit the 64-bit int types stay integers; anything else
    // (fractions, NaN, Infinity, |x| beyond 64 bits) is written as a real
    if (isIntegerNumber(val)) {
      return serializeInteger(BigInt(val));
    }
    // Float64
    const buf = new Uint8Array(9);
    const v = new DataView(buf.buffer);
    buf[0] = 0x23;
    v.setFloat64(1, val);
    return buf;
  }

  if (typeof val === 'string') {
    // Check if ASCII
    let isAscii = true;
    for (let i = 0; i < val.length; i++) {
      if (val.charCodeAt(i) > 127) {
        isAscii = false;
        break;
      }
    }
    if (isAscii) {
      const bytes = new Uint8Array(val.length);
      for (let i = 0; i < val.length; i++) bytes[i] = val.charCodeAt(i);
      return withSizeHeader(0x5, val.length, bytes);
    }
    // UTF-16
    const payload = new Uint8Array(val.length * 2);
    const pv = new DataView(payload.buffer);
    for (let i = 0; i < val.length; i++) {
      pv.setUint16(i * 2, val.charCodeAt(i));
    }
    return withSizeHeader(0x6, val.length, payload);
  }

  throw new TypeError('Unexpected plist value');
}

export interface BuildBinaryOptions {
  /**
   * Override how the input is inspected, e.g. to serialize without running
   * user code, or to serialize values from another JavaScript runtime
   * through handles. See `BuildOperations`.
   */
  operations?: Partial<BuildOperations>;
}

/**
 * Serialize a PlistValue into binary plist format (bplist00).
 */
export function buildBinary(value: PlistValue, opts?: BuildBinaryOptions): Uint8Array;
/** With `operations`, `value` can be any value the operations understand */
export function buildBinary(value: unknown, opts: BuildBinaryOptions & { operations: Partial<BuildOperations> }): Uint8Array;
export function buildBinary(value: unknown, opts?: BuildBinaryOptions): Uint8Array {
  const entries = flattenObjects(value, mergeOperations(defaultBuildOperations, opts?.operations));
  // CoreFoundation needs the object count itself to fit in a ref, so 256
  // objects already need 2-byte refs. plistlib picks the size the same way.
  const objectRefSize = entries.length < 256 ? 1 : entries.length < 65536 ? 2 : 4;

  // Serialize each object
  const serialized: Uint8Array[] = [];
  for (const entry of entries) {
    serialized.push(serializeObject(entry, objectRefSize));
  }

  // Build offset table
  let currentOffset = 8; // header
  const offsets: number[] = [];
  for (const s of serialized) {
    offsets.push(currentOffset);
    currentOffset += s.length;
  }
  const offsetTableOffset = currentOffset;

  const offsetSize = offsetTableOffset <= 0xff ? 1 : offsetTableOffset <= 0xffff ? 2 : 4;

  const totalSize = offsetTableOffset + entries.length * offsetSize + 32;
  const buf = new Uint8Array(totalSize);
  const view = new DataView(buf.buffer);

  // Header
  for (let i = 0; i < 8; i++) buf[i] = BPLIST_MAGIC.charCodeAt(i);

  // Objects
  let pos = 8;
  for (const s of serialized) {
    buf.set(s, pos);
    pos += s.length;
  }

  // Offset table
  for (let i = 0; i < entries.length; i++) {
    writeSizedInt(view, pos, offsetSize, offsets[i]);
    pos += offsetSize;
  }

  // Trailer (last 32 bytes)
  const trailerStart = totalSize - 32;
  view.setUint8(trailerStart + 6, offsetSize);
  view.setUint8(trailerStart + 7, objectRefSize);
  view.setUint32(trailerStart + 8, 0);
  view.setUint32(trailerStart + 12, entries.length);
  view.setUint32(trailerStart + 16, 0);
  view.setUint32(trailerStart + 20, 0); // top object always 0
  view.setUint32(trailerStart + 24, 0);
  view.setUint32(trailerStart + 28, offsetTableOffset);

  return buf;
}
