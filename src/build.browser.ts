import type { PlistValue } from './parse.browser.js';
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

const XML_DECLARATION = '<?xml version="1.0" encoding="UTF-8"?>';
const DOCTYPE =
  '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">';
const INVALID_XML_CHARS =
  /[\0-\x08\x0B\f\x0E-\x1F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?:[^\uD800-\uDBFF]|^)[\uDC00-\uDFFF]/g;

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
  const pretty = !opts || opts.pretty !== false;
  const indent = opts?.indent ?? '  ';
  const newline = opts?.newline ?? '\n';
  const invalidCharReplacement = opts?.invalidCharReplacement;
  const dateMilliseconds = opts?.dateMilliseconds === true;
  const ops = mergeOperations(defaultBuildOperations, opts?.operations);

  const lines: string[] = [];

  function emit(depth: number, line: string) {
    if (pretty) {
      lines.push(indent.repeat(depth) + line);
    } else {
      lines.push(line);
    }
  }

  // The value is only inspected through `ops`
  function walk(value: unknown, depth: number): void {
    switch (ops.typeOf(value)) {
      case 'number': {
        const n = ops.toPrimitive(value) as number;
        // same rule as the Node build()
        const isInteger = Number.isInteger(n) && n >= -(2 ** 63) && n < 2 ** 64;
        const tag = isInteger ? 'integer' : 'real';
        const text = isInteger ? BigInt(n).toString() : String(n);
        emit(depth, '<' + tag + '>' + text + '</' + tag + '>');
        return;
      }
      case 'bigint':
        emit(depth, '<integer>' + formatXmlInteger(ops.toPrimitive(value) as bigint) + '</integer>');
        return;
      case 'boolean':
        emit(depth, ops.toPrimitive(value) ? '<true/>' : '<false/>');
        return;
      case 'string': {
        const escaped = escapeXml(ops.toPrimitive(value) as string, invalidCharReplacement);
        emit(depth, escaped ? '<string>' + escaped + '</string>' : '<string/>');
        return;
      }
      case 'object':
        break;
      default:
        // undefined, null, symbols and functions are skipped
        return;
    }

    switch (ops.kindOf(value)) {
      case 'array': {
        emit(depth, '<array>');
        for (let i = 0, n = ops.lengthOf(value); i < n; i++) {
          walk(ops.get(value, i), depth + 1);
        }
        emit(depth, '</array>');
        return;
      }
      case 'date':
        emit(depth, '<date>' + formatXmlDate(ops.timeOf(value), dateMilliseconds) + '</date>');
        return;
      case 'data':
        emit(depth, '<data>' + uint8ArrayToBase64(ops.bytesOf(value)) + '</data>');
        return;
      default: {
        emit(depth, '<dict>');
        // each value is read exactly once
        const keys = ops.keysOf(value);
        for (let i = 0; i < keys.length; i++) {
          const val = ops.get(value, keys[i]);
          const type = ops.typeOf(val);
          if (type === 'undefined' || type === 'null') continue;
          emit(depth + 1, '<key>' + escapeXml(keys[i], invalidCharReplacement) + '</key>');
          walk(val, depth + 1);
        }
        emit(depth, '</dict>');
      }
    }
  }

  walk(obj, 1);

  const sep = pretty ? newline : '';
  const innerContent = lines.join(sep);

  const parts: string[] = [];
  if (!opts?.headless) {
    parts.push(XML_DECLARATION, DOCTYPE);
  }
  parts.push('<plist version="1.0">', innerContent, '</plist>');

  return parts.join(sep);
}

function escapeXml(str: string, invalidCharReplacement?: string): string {
  const escaped = str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    // A literal carriage return in text content is normalized to a line feed
    // when the plist is parsed back (XML line-ending normalization), so encode
    // it as a character reference to keep `parse(build(x))` lossless. This
    // matches the Node `build()`, which emits `&#xD;` via `xmlbuilder`.
    .replace(/\r/g, '&#xD;');

  if (invalidCharReplacement !== undefined) {
    return escaped.replace(INVALID_XML_CHARS, invalidCharReplacement);
  }

  if (escaped.match(INVALID_XML_CHARS)) {
    throw new Error(`Invalid character in string: ${escaped}`);
  }

  return escaped;
}
