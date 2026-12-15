import type { ParseOperations } from './operations.js';
import { type ParseOptions, type PlistValue, type PlistValueWithoutBigInt, parseDocument } from './parse-xml.js';

export type { ParseOptions, PlistValue, PlistValueWithBigInt, PlistValueWithoutBigInt } from './parse-xml.js';

const parseXml = (xml: string) => new DOMParser().parseFromString(xml, "text/xml");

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
