import xmlbuilder from 'xmlbuilder';
import type { PlistValue } from './parse.js';
import { formatXmlDate } from './xml-date.js';
import { isArray, isArrayBuffer, isArrayBufferView, isDate, objectKeys, toBytes } from './intrinsics.js';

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
  [key: string]: unknown;
}

/**
 * Generate an XML plist string from the input object `obj`.
 *
 * @param obj - the object to convert
 * @param opts - optional options object
 * @returns converted plist XML string
 */
export function build(obj: PlistValue, opts?: BuildOptions): string {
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

  walk_obj(obj, doc, opts?.dateMilliseconds === true);

  // Pass through any additional options to xmlbuilder, and default `pretty` to `true`
  const { dateMilliseconds: _dateMilliseconds, ...toStringOpts } = opts ?? {};
  const xmlToStringOptions: xmlbuilder.XMLToStringOptions = {
    ...toStringOpts,
    pretty: opts?.pretty !== false,
  };

  return doc.end(xmlToStringOptions);
}

/**
 * depth first, recursive traversal of a javascript object. when complete,
 * next_child contains a reference to the build XML object.
 */
function walk_obj(
  next: unknown,
  next_child: xmlbuilder.XMLElement,
  dateMilliseconds: boolean,
): void {
  if (typeof next === 'undefined') {
    return;
  } else if (isArray(next)) {
    next_child = next_child.ele('array');
    for (let i = 0, n = next.length; i < n; i++) {
      walk_obj(next[i], next_child, dateMilliseconds);
    }
  } else if (isDate(next)) {
    next_child.ele('date').txt(formatXmlDate(next, dateMilliseconds));
  } else if (isArrayBufferView(next) || isArrayBuffer(next)) {
    // ArrayBuffer, Uint8Array, Buffer, any other typed array or DataView
    next_child.ele('data').raw(uint8ArrayToBase64(toBytes(next)));
  } else if (typeof next === 'object' && next !== null) {
    // Own enumerable string keys, each value read exactly once
    next_child = next_child.ele('dict');
    const keys = objectKeys(next);
    for (let i = 0; i < keys.length; i++) {
      const val = (next as Record<string, unknown>)[keys[i]];
      if (val === undefined || val === null) continue;
      next_child.ele('key').txt(keys[i]);
      walk_obj(val, next_child, dateMilliseconds);
    }
  } else if (typeof next === 'number') {
    const tag_type =
      Number.isInteger(next) && Math.abs(next) < 1e21 ? 'integer' : 'real';
    next_child.ele(tag_type).txt(String(next));
  } else if (typeof next === 'bigint') {
    next_child.ele('integer').txt(String(next));
  } else if (typeof next === 'boolean') {
    next_child.ele(next ? 'true' : 'false');
  } else if (typeof next === 'string') {
    next_child.ele('string').txt(next);
  }
}
