import { parseBinary } from './parse-binary.js';
import { parseOpenStep } from './parse-openstep.js';
import { isArrayBuffer, isUint8Array } from './is.js';
import { type ParseOperations, defaultParseOperations, mergeOperations } from './operations.js';
import { parseXmlDate } from './xml-date.js';
import { parseXmlReal } from './xml-real.js';
import { parseXmlInteger } from './xml-integer.js';

/**
 * Decode a base64 string into a Uint8Array.
 */
function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

const TEXT_NODE = 3;
const CDATA_NODE = 4;
const COMMENT_NODE = 8;

/**
 * We ignore raw text (usually whitespace), <!-- xml comments -->,
 * and raw CDATA nodes.
 */
function shouldIgnoreNode(node: Node): boolean {
  return (
    node.nodeType === TEXT_NODE ||
    node.nodeType === COMMENT_NODE ||
    node.nodeType === CDATA_NODE
  );
}

/**
 * Check if the node is empty. Some plist file has such node:
 * <key />
 * this node should be ignored.
 *
 * @see https://github.com/TooTallNate/plist.js/issues/66
 */
function isEmptyNode(node: Node): boolean {
  if (!node.childNodes || node.childNodes.length === 0) {
    return true;
  } else {
    return false;
  }
}

function invariant(test: boolean, message: string): asserts test {
  if (!test) {
    throw new Error(message);
  }
}

/**
 * A parsed plist value. Integers outside `Number.MIN_SAFE_INTEGER`..
 * `Number.MAX_SAFE_INTEGER` are an exact `bigint`; all other integers are a
 * `number`.
 */
export type PlistValue =
  | string
  | number
  | bigint
  | boolean
  | Date
  | Uint8Array
  | PlistValue[]
  | { [key: string]: PlistValue }
  | null;

/**
 * A parsed plist value without `bigint`, as returned by `parse()` and
 * `parseBinary()` with `{ bigint: false }`.
 */
export type PlistValueWithoutBigInt =
  | string
  | number
  | boolean
  | Date
  | Uint8Array
  | PlistValueWithoutBigInt[]
  | { [key: string]: PlistValueWithoutBigInt }
  | null;

/**
 * @deprecated `PlistValue` includes `bigint` since v6. Use `PlistValue`.
 */
export type PlistValueWithBigInt = PlistValue;

export interface ParseOptions {
  /**
   * Return integers outside `Number.MIN_SAFE_INTEGER`..`Number.MAX_SAFE_INTEGER`
   * as an exact `bigint`. Safe integers are always `number`, and XML integers
   * outside the 64-bit range throw, like CoreFoundation. Defaults to `true`.
   *
   * Pass `false` to get every integer as a `number`, as in v5: integers beyond
   * 2^53 are rounded, and XML integers are read with `parseInt()`.
   */
  bigint?: boolean;
  /**
   * Override how the returned values are created, e.g. with the intrinsics
   * of another realm, or as handles to values in another JavaScript runtime.
   * See `ParseOperations`. With `operations`, the return type is `unknown`.
   */
  operations?: Partial<ParseOperations>;
}

/** Parses an XML string into a DOM `Document` */
export type XmlParser = (xml: string) => { documentElement: unknown };

/**
 * The shared implementation of `parse()` and the browser `parse()`, which
 * differ only in the DOM parser. Detects the format and returns the value
 * created through the parse operations.
 */
export function parseDocument(
  xml: string | Uint8Array | ArrayBuffer,
  opts: ParseOptions | undefined,
  parseXml: XmlParser,
): unknown {
  const bigint = opts?.bigint !== false;
  const operations = opts?.operations;
  // Handle binary plist input
  if (isArrayBuffer(xml)) {
    return parseBinary(new Uint8Array(xml), { bigint, operations });
  }
  if (isUint8Array(xml)) {
    return parseBinary(xml, { bigint, operations });
  }
  if (typeof xml === 'string' && xml.startsWith('bplist')) {
    const encoder = new TextEncoder();
    return parseBinary(encoder.encode(xml), { bigint, operations });
  }

  // Detect OpenStep/ASCII plist format
  if (typeof xml === 'string') {
    const trimmed = xml.trimStart();
    if (
      (trimmed[0] === '{' || trimmed[0] === '(') &&
      !trimmed.startsWith('<?xml') &&
      !trimmed.startsWith('<!DOCTYPE') &&
      !trimmed.startsWith('<plist')
    ) {
      return parseOpenStep(xml, { operations });
    }
  }

  const doc = parseXml(xml as string);
  const root = doc.documentElement as Node | null;
  invariant(
    root !== null && root.nodeName === "plist",
    "malformed document. First element should be <plist>",
  );
  return new XmlPlistParser(bigint, mergeOperations(defaultParseOperations, operations)).parsePlist(root);
}

/**
 * Converts an XML plist document into values, created through `ops`. The
 * created values are never inspected, only passed back into `ops`.
 */
class XmlPlistParser {
  constructor(
    private bigint: boolean,
    private ops: Readonly<ParseOperations>,
  ) {}

  /**
   * The root <plist> node is interpreted as an array of its children, so a
   * single child (the usual case) is returned by itself.
   */
  parsePlist(node: Node): unknown {
    const children: Node[] = [];
    for (let i = 0; i < node.childNodes.length; i++) {
      if (!shouldIgnoreNode(node.childNodes[i])) children.push(node.childNodes[i]);
    }
    if (children.length === 1) return this.parseNode(children[0]);
    const arr = this.ops.createArray();
    for (let i = 0; i < children.length; i++) {
      this.ops.set(arr, i, this.parseNode(children[i]));
    }
    return arr;
  }

  /** The text of a <key>, validated host-side */
  parseKey(node: Node): string {
    if (isEmptyNode(node)) {
      return "";
    }

    invariant(
      node.childNodes[0].nodeValue !== "__proto__",
      "__proto__ keys can lead to prototype pollution. More details on CVE-2022-22912",
    );

    return node.childNodes[0].nodeValue as string;
  }

  parseNode(node: Node): unknown {
    const ops = this.ops;
    if (node.nodeName === "plist") {
      // a nested <plist> is an array of its children
      const new_arr = ops.createArray();
      let length = 0;
      for (let i = 0; i < node.childNodes.length; i++) {
        if (!shouldIgnoreNode(node.childNodes[i])) {
          ops.set(new_arr, length++, this.parseNode(node.childNodes[i]));
        }
      }
      return new_arr;
    } else if (node.nodeName === "dict") {
      const new_obj = ops.createDict();
      let key: string | null = null;
      let counter = 0;
      if (isEmptyNode(node)) {
        return new_obj;
      }
      for (let i = 0; i < node.childNodes.length; i++) {
        if (shouldIgnoreNode(node.childNodes[i])) continue;
        if (counter % 2 === 0) {
          invariant(
            node.childNodes[i].nodeName === "key",
            "Missing key while parsing <dict/>.",
          );
          key = this.parseKey(node.childNodes[i]);
        } else {
          invariant(
            node.childNodes[i].nodeName !== "key",
            "Unexpected <key> while parsing <dict/>. Keys and values must alternate.",
          );
          ops.set(new_obj, key!, this.parseNode(node.childNodes[i]));
        }
        counter += 1;
      }
      if (counter % 2 === 1) {
        invariant(key !== null && key !== "", "Missing value for empty key while parsing <dict/>.");
        ops.set(new_obj, key!, ops.fromPrimitive(""));
      }

      return new_obj;
    } else if (node.nodeName === "array") {
      const new_arr = ops.createArray();
      if (isEmptyNode(node)) {
        return new_arr;
      }
      let length = 0;
      for (let i = 0; i < node.childNodes.length; i++) {
        const child = node.childNodes[i];
        // <null/> is skipped in arrays
        if (!shouldIgnoreNode(child) && child.nodeName !== "null") {
          ops.set(new_arr, length++, this.parseNode(child));
        }
      }
      return new_arr;
    } else if (node.nodeName === "key") {
      return ops.fromPrimitive(this.parseKey(node));
    } else if (node.nodeName === "string") {
      let res = "";
      if (isEmptyNode(node)) {
        return ops.fromPrimitive(res);
      }
      for (let i = 0; i < node.childNodes.length; i++) {
        const type = node.childNodes[i].nodeType;
        if (type === TEXT_NODE || type === CDATA_NODE) {
          res += node.childNodes[i].nodeValue;
        }
      }
      return ops.fromPrimitive(res);
    } else if (node.nodeName === "integer") {
      invariant(!isEmptyNode(node), 'Cannot parse "" as integer.');
      return ops.fromPrimitive(parseXmlInteger(node.childNodes[0].nodeValue ?? '', this.bigint));
    } else if (node.nodeName === "real") {
      invariant(!isEmptyNode(node), 'Cannot parse "" as real.');
      let res = "";
      for (let i = 0; i < node.childNodes.length; i++) {
        const type = node.childNodes[i].nodeType;
        if (type === TEXT_NODE || type === CDATA_NODE) {
          res += node.childNodes[i].nodeValue;
        }
      }
      return ops.fromPrimitive(parseXmlReal(res));
    } else if (node.nodeName === "data") {
      let res = "";
      if (isEmptyNode(node)) {
        return ops.createData(base64ToUint8Array(res));
      }
      for (let i = 0; i < node.childNodes.length; i++) {
        if (node.childNodes[i].nodeType === TEXT_NODE) {
          res += node.childNodes[i].nodeValue!.replace(/\s+/g, "");
        }
      }
      return ops.createData(base64ToUint8Array(res));
    } else if (node.nodeName === "date") {
      invariant(!isEmptyNode(node), 'Cannot parse "" as Date.');
      return ops.createDate(parseXmlDate(node.textContent ?? ''));
    } else if (node.nodeName === "null") {
      return ops.fromPrimitive(null);
    } else if (node.nodeName === "true") {
      return ops.fromPrimitive(true);
    } else if (node.nodeName === "false") {
      return ops.fromPrimitive(false);
    } else {
      throw new Error("Invalid PLIST tag " + node.nodeName);
    }
  }
}
