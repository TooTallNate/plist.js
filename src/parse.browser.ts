import { createParse } from './parse-xml.js';

export type { ParseOptions, PlistValue, PlistValueWithBigInt, PlistValueWithoutBigInt } from './parse-xml.js';

function parseXml(xml: string): Document {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  // A browser doesn't throw for broken XML. It returns a document with a
  // <parsererror>, next to the part before the error in Chrome and Safari.
  const error = doc.getElementsByTagName('parsererror')[0];
  if (error) throw new Error(`Invalid XML: ${error.textContent}`);
  return doc;
}

/**
 * Parses a Plist XML string. Returns an Object.
 *
 * @param xml - the XML String to decode
 * @returns the decoded value from the Plist XML
 */
export const parse = createParse(parseXml);
