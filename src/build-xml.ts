import { encodeBase64 } from './base64.js';
import { isIntegerNumber } from './integer.js';
import { type BuildOperations, isSkippedType } from './operations.js';
import { formatXmlDate } from './xml-date.js';
import { formatXmlInteger } from './xml-integer.js';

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
 * The characters XML 1.0 can't hold. With the `u` flag, `\uD800-\uDFFF` only
 * matches a surrogate without its other half, never half of a pair.
 */
export const INVALID_XML_CHARS = /[\0-\x08\x0B\f\x0E-\x1F\uFFFE\uFFFF\uD800-\uDFFF]/gu;

/** An element holding text: `<string>`, `<key>`, `<integer>`, `<real>`, `<date>` or `<data>` */
export type XmlTextTag = 'string' | 'key' | 'integer' | 'real' | 'date' | 'data';

/**
 * Receives the elements of an XML plist from `writeXmlValue()`. The Node and
 * browser `build()` each implement this, and only differ in how they escape
 * text and format the document.
 */
export interface XmlWriter {
  /** An element holding text. The text of `<string>` and `<key>` still needs escaping. */
  text(tag: XmlTextTag, text: string): void;
  /** `<true/>` or `<false/>` */
  empty(tag: 'true' | 'false'): void;
  /** Start an `<array>` or `<dict>`, closed by `close()` */
  open(tag: 'array' | 'dict'): void;
  close(): void;
}

/**
 * Write `value` and its children to `writer`, depth first. The value is only
 * inspected through `ops`, and each dict value is read exactly once.
 */
export function writeXmlValue(
  value: unknown,
  writer: XmlWriter,
  ops: Readonly<BuildOperations>,
  dateMilliseconds: boolean,
): void {
  switch (ops.typeOf(value)) {
    case 'number': {
      // Like buildBinary(): integers that fit a 64-bit plist int are written
      // with all their digits, anything else as a real
      const n = ops.toPrimitive(value) as number;
      if (isIntegerNumber(n)) writer.text('integer', BigInt(n).toString());
      else writer.text('real', String(n));
      return;
    }
    case 'bigint':
      writer.text('integer', formatXmlInteger(ops.toPrimitive(value) as bigint));
      return;
    case 'boolean':
      writer.empty(ops.toPrimitive(value) ? 'true' : 'false');
      return;
    case 'string':
      writer.text('string', ops.toPrimitive(value) as string);
      return;
    case 'object':
      break;
    default:
      // undefined, null, symbols and functions are skipped
      return;
  }

  switch (ops.kindOf(value)) {
    case 'array':
      writer.open('array');
      for (let i = 0, n = ops.lengthOf(value); i < n; i++) {
        writeXmlValue(ops.get(value, i), writer, ops, dateMilliseconds);
      }
      writer.close();
      return;
    case 'date':
      writer.text('date', formatXmlDate(ops.timeOf(value), dateMilliseconds));
      return;
    case 'data':
      writer.text('data', encodeBase64(ops.bytesOf(value)));
      return;
    default: {
      writer.open('dict');
      const keys = ops.keysOf(value);
      for (let i = 0; i < keys.length; i++) {
        const child = ops.get(value, keys[i]);
        const type = ops.typeOf(child);
        if (type === 'null' || isSkippedType(type)) continue;
        writer.text('key', keys[i]);
        writeXmlValue(child, writer, ops, dateMilliseconds);
      }
      writer.close();
    }
  }
}
