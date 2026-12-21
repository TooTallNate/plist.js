import xmlbuilder from 'xmlbuilder';
import type { PlistValue } from './parse.js';
import { formatXmlDate } from './xml-date.js';
import { formatXmlInteger } from './xml-integer.js';
import { type BuildOperations, defaultBuildOperations, mergeOperations } from './operations.js';

/**
 * Encode a Uint8Array into a base64 string.
 */
function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export interface BuildOptions {
  pretty?: boolean;
  indent?: string;
  newline?: string;
  headless?: boolean;
  invalidCharReplacement?: string;
  /**
   * Write the milliseconds of a `Date` (e.g. `2020-01-02T03:04:05.123Z`).
   * Off by default, because macOS and Python can't read such dates; by
   * default they are rounded down to the whole second.
   */
  dateMilliseconds?: boolean;
  /**
   * Override how the input is inspected, e.g. to serialize without running
   * user code, or to serialize values from another JavaScript runtime
   * through handles. See `BuildOperations`.
   */
  operations?: Partial<BuildOperations>;
  [key: string]: unknown;
}

/**
 * Generate an XML plist string from the input object `obj`.
 *
 * @param obj - the object to convert
 * @param opts - optional options object
 * @returns converted plist XML string
 */
export function build(obj: PlistValue, opts?: BuildOptions): string;
/** With `operations`, `obj` can be any value the operations understand */
export function build(obj: unknown, opts: BuildOptions & { operations: Partial<BuildOperations> }): string;
export function build(obj: unknown, opts?: BuildOptions): string {
  const XMLHDR = {
    version: '1.0',
    encoding: 'UTF-8',
  };

  const XMLDTD = {
    pubid: '-//Apple//DTD PLIST 1.0//EN',
    sysid: 'http://www.apple.com/DTDs/PropertyList-1.0.dtd',
  };

  const headless = opts?.headless === true;
  const createOptions: xmlbuilder.CreateOptions = { headless };
  if (opts?.invalidCharReplacement !== undefined) {
    createOptions.invalidCharReplacement = opts.invalidCharReplacement;
  }

  const doc = xmlbuilder.create('plist', createOptions);

  if (!headless) {
    doc.dec(XMLHDR.version, XMLHDR.encoding);
    doc.dtd(XMLDTD.pubid, XMLDTD.sysid);
  }
  doc.att('version', '1.0');

  const ops = mergeOperations(defaultBuildOperations, opts?.operations);
  walk_obj(obj, doc, ops, opts?.dateMilliseconds === true);

  // Pass through any additional options to xmlbuilder, and default `pretty` to `true`
  const { dateMilliseconds: _dateMilliseconds, operations: _operations, ...toStringOpts } = opts ?? {};
  const xmlToStringOptions: xmlbuilder.XMLToStringOptions = {
    ...toStringOpts,
    pretty: opts?.pretty !== false,
  };

  return doc.end(xmlToStringOptions);
}

/**
 * depth first, recursive traversal of a javascript object. when complete,
 * next_child contains a reference to the build XML object. The value is only
 * inspected through `ops`.
 */
function walk_obj(
  next: unknown,
  next_child: xmlbuilder.XMLElement,
  ops: Readonly<BuildOperations>,
  dateMilliseconds: boolean,
): void {
  switch (ops.typeOf(next)) {
    case 'number': {
      const n = ops.toPrimitive(next) as number;
      // Like buildBinary(): integers that fit a 64-bit plist int are written
      // with all their digits, anything else (fractions, NaN, Infinity and
      // integers beyond 64 bits, which CoreFoundation rejects) as a real
      const isInteger = Number.isInteger(n) && n >= -(2 ** 63) && n < 2 ** 64;
      next_child.ele(isInteger ? 'integer' : 'real').txt(isInteger ? BigInt(n).toString() : String(n));
      return;
    }
    case 'bigint':
      next_child.ele('integer').txt(formatXmlInteger(ops.toPrimitive(next) as bigint));
      return;
    case 'boolean':
      next_child.ele(ops.toPrimitive(next) ? 'true' : 'false');
      return;
    case 'string':
      next_child.ele('string').txt(ops.toPrimitive(next) as string);
      return;
    case 'object':
      break;
    default:
      // undefined, null, symbols and functions are skipped
      return;
  }

  switch (ops.kindOf(next)) {
    case 'array': {
      next_child = next_child.ele('array');
      for (let i = 0, n = ops.lengthOf(next); i < n; i++) {
        walk_obj(ops.get(next, i), next_child, ops, dateMilliseconds);
      }
      return;
    }
    case 'date':
      next_child.ele('date').txt(formatXmlDate(ops.timeOf(next), dateMilliseconds));
      return;
    case 'data':
      next_child.ele('data').raw(uint8ArrayToBase64(ops.bytesOf(next)));
      return;
    default: {
      next_child = next_child.ele('dict');
      // each value is read exactly once
      const keys = ops.keysOf(next);
      for (let i = 0; i < keys.length; i++) {
        const val = ops.get(next, keys[i]);
        const type = ops.typeOf(val);
        if (type === 'undefined' || type === 'null') continue;
        next_child.ele('key').txt(keys[i]);
        walk_obj(val, next_child, ops, dateMilliseconds);
      }
    }
  }
}
