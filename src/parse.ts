import { DOMParser } from '@xmldom/xmldom';
import type { ParseOperations } from './operations.js';
import { type ParseOptions, type PlistValue, type PlistValueWithoutBigInt, parseDocument } from './parse-xml.js';

export type { ParseOptions, PlistValue, PlistValueWithBigInt, PlistValueWithoutBigInt } from './parse-xml.js';

// Plists are XML 1.0, where only CR LF and CR are normalized to LF. xmldom
// defaults to XML 1.1 rules, which also convert U+0085, U+2028 and U+2029.
// https://www.w3.org/TR/xml/#sec-line-ends
function normalizeLineEndings(input: string): string {
  return input.replace(/\r\n?/g, '\n');
}

const parseXml = (xml: string) =>
  new DOMParser({ normalizeLineEndings }).parseFromString(xml, "text/xml");

/**
 * Parses a Plist XML string. Returns an Object.
 *
 * @param xml - the XML String to decode
 * @returns the decoded value from the Plist XML
 */
export function parse(
  xml: string | Uint8Array | ArrayBuffer,
  opts: ParseOptions & { operations: Partial<ParseOperations> },
): unknown;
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
): unknown {
  return parseDocument(xml, opts, parseXml);
}
