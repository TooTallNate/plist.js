import { createParse } from './parse-xml.js';

export type { ParseOptions, PlistValue, PlistValueWithBigInt, PlistValueWithoutBigInt } from './parse-xml.js';

const parseXml = (xml: string) => new DOMParser().parseFromString(xml, 'text/xml');

/**
 * Parses a Plist XML string. Returns an Object.
 *
 * @param xml - the XML String to decode
 * @returns the decoded value from the Plist XML
 */
export const parse = createParse(parseXml);
