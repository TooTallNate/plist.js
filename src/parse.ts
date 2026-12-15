import { DOMParser } from '@xmldom/xmldom';

// Plists are XML 1.0, where only CR LF and CR are normalized to LF. xmldom
// defaults to XML 1.1 rules, which also convert U+0085, U+2028 and U+2029.
// https://www.w3.org/TR/xml/#sec-line-ends
function normalizeLineEndings(input: string): string {
  return input.replace(/\r\n?/g, '\n');
}
import { parseBinary } from './parse-binary.js';
import { parseOpenStep } from './parse-openstep.js';
import { isArrayBuffer, isUint8Array } from './is.js';
import { defineValue } from './safe-key.js';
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
}

/**
 * Parses a Plist XML string. Returns an Object.
 *
 * @param xml - the XML String to decode
 * @returns the decoded value from the Plist XML
 */
export function parse(
  xml: string | Uint8Array | ArrayBuffer,
  opts: ParseOptions & { bigint: false },
): PlistValueWithoutBigInt;
export function parse(
  xml: string | Uint8Array | ArrayBuffer,
  opts?: ParseOptions,
): PlistValue;
export function parse(
  xml: string | Uint8Array | ArrayBuffer,
  opts?: ParseOptions,
): PlistValue {
  const bigint = opts?.bigint !== false;
  // Handle binary plist input
  if (isArrayBuffer(xml)) {
    return parseBinary(new Uint8Array(xml), { bigint });
  }
  if (isUint8Array(xml)) {
    return parseBinary(xml, { bigint });
  }
  if (typeof xml === 'string' && xml.startsWith('bplist')) {
    const encoder = new TextEncoder();
    return parseBinary(encoder.encode(xml), { bigint });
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
      return parseOpenStep(xml);
    }
  }

  const doc = new DOMParser({ normalizeLineEndings }).parseFromString(xml, "text/xml");
  const root = doc.documentElement;
  invariant(
    root !== null && root.nodeName === "plist",
    "malformed document. First element should be <plist>",
  );
  let plist = parsePlistXML(root as unknown as Node, bigint);

  // the root <plist> node gets interpreted as an Array,
  // so pull out the inner data first
  if (Array.isArray(plist) && plist.length == 1) plist = plist[0];

  return plist;
}

/**
 * Convert an XML based plist document into a JSON representation.
 */
function parsePlistXML(node: Node, bigint: boolean): PlistValue {
  if (!node) return null;

  if (node.nodeName === "plist") {
    const new_arr: PlistValue[] = [];
    if (isEmptyNode(node)) {
      return new_arr;
    }
    for (let i = 0; i < node.childNodes.length; i++) {
      if (!shouldIgnoreNode(node.childNodes[i])) {
        new_arr.push(parsePlistXML(node.childNodes[i], bigint));
      }
    }
    return new_arr;
  } else if (node.nodeName === "dict") {
    const new_obj: { [key: string]: PlistValue } = {};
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
        key = parsePlistXML(node.childNodes[i], bigint) as string;
      } else {
        invariant(
          node.childNodes[i].nodeName !== "key",
          "Unexpected <key> while parsing <dict/>. Keys and values must alternate.",
        );
        defineValue(new_obj, key!, parsePlistXML(node.childNodes[i], bigint));
      }
      counter += 1;
    }
    if (counter % 2 === 1) {
      defineValue(new_obj, key!, "");
    }

    return new_obj;
  } else if (node.nodeName === "array") {
    const new_arr: PlistValue[] = [];
    if (isEmptyNode(node)) {
      return new_arr;
    }
    for (let i = 0; i < node.childNodes.length; i++) {
      if (!shouldIgnoreNode(node.childNodes[i])) {
        const res = parsePlistXML(node.childNodes[i], bigint);
        if (null != res) new_arr.push(res);
      }
    }
    return new_arr;
  } else if (node.nodeName === "#text") {
    // TODO: what should we do with text types? (CDATA sections)
  } else if (node.nodeName === "key") {
    if (isEmptyNode(node)) {
      return "";
    }

    invariant(
      node.childNodes[0].nodeValue !== "__proto__",
      "__proto__ keys can lead to prototype pollution. More details on CVE-2022-22912",
    );

    return node.childNodes[0].nodeValue;
  } else if (node.nodeName === "string") {
    let res = "";
    if (isEmptyNode(node)) {
      return res;
    }
    for (let i = 0; i < node.childNodes.length; i++) {
      const type = node.childNodes[i].nodeType;
      if (type === TEXT_NODE || type === CDATA_NODE) {
        res += node.childNodes[i].nodeValue;
      }
    }
    return res;
  } else if (node.nodeName === "integer") {
    invariant(!isEmptyNode(node), 'Cannot parse "" as integer.');
    return parseXmlInteger(node.childNodes[0].nodeValue ?? '', bigint);
  } else if (node.nodeName === "real") {
    invariant(!isEmptyNode(node), 'Cannot parse "" as real.');
    let res = "";
    for (let i = 0; i < node.childNodes.length; i++) {
      const type = node.childNodes[i].nodeType;
      if (type === TEXT_NODE || type === CDATA_NODE) {
        res += node.childNodes[i].nodeValue;
      }
    }
    return parseXmlReal(res);
  } else if (node.nodeName === "data") {
    let res = "";
    if (isEmptyNode(node)) {
      return base64ToUint8Array(res);
    }
    for (let i = 0; i < node.childNodes.length; i++) {
      if (node.childNodes[i].nodeType === TEXT_NODE) {
        res += node.childNodes[i].nodeValue!.replace(/\s+/g, "");
      }
    }
    return base64ToUint8Array(res);
  } else if (node.nodeName === "date") {
    invariant(!isEmptyNode(node), 'Cannot parse "" as Date.');
    return parseXmlDate(node.textContent ?? '');
  } else if (node.nodeName === "null") {
    return null;
  } else if (node.nodeName === "true") {
    return true;
  } else if (node.nodeName === "false") {
    return false;
  } else {
    throw new Error("Invalid PLIST tag " + node.nodeName);
  }

  return null;
}
