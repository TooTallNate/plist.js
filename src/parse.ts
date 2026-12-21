import { DOMParser } from '@xmldom/xmldom';
import { createParse } from './parse-xml.js';

export type { ParseOptions, PlistValue, PlistValueWithBigInt, PlistValueWithoutBigInt } from './parse-xml.js';

// Plists are XML 1.0, where only CR LF and CR are normalized to LF. xmldom
// defaults to XML 1.1 rules, which also convert U+0085, U+2028 and U+2029.
// https://www.w3.org/TR/xml/#sec-line-ends
function normalizeLineEndings(input: string): string {
  return input.replace(/\r\n?/g, '\n');
}

const parseXml = (xml: string) => new DOMParser({ normalizeLineEndings }).parseFromString(xml, 'text/xml');

/**
 * Parses a Plist XML string. Returns an Object.
 *
 * @param xml - the XML String to decode
 * @returns the decoded value from the Plist XML
 */
export const parse = createParse(parseXml);
