import xmlbuilder from 'xmlbuilder';
import type { PlistValue } from './parse.js';
import { type BuildOptions, INVALID_XML_CHARS, type XmlWriter, writeXmlValue } from './build-xml.js';
import { type BuildOperations, defaultBuildOperations, mergeOperations } from './operations.js';

export type { BuildOptions } from './build-xml.js';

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
  const headless = opts?.headless === true;
  const createOptions: xmlbuilder.CreateOptions = {
    headless,
    writer: xmlbuilder.stringWriter({ writer: { element: writeElement } } as xmlbuilder.WriterOptions),
  };
  const replacement = opts?.invalidCharReplacement;
  if (replacement !== undefined) {
    // xmlbuilder's own `invalidCharReplacement` also replaces the character
    // before an unpaired low surrogate
    createOptions.stringify = {
      assertLegalChar: (text: string) => text.replace(INVALID_XML_CHARS, replacement),
    } as xmlbuilder.XMLStringifier;
  }

  const doc = xmlbuilder.create('plist', createOptions);
  if (!headless) {
    doc.dec('1.0', 'UTF-8');
    doc.dtd('-//Apple//DTD PLIST 1.0//EN', 'http://www.apple.com/DTDs/PropertyList-1.0.dtd');
  }
  doc.att('version', '1.0');

  const ops = mergeOperations(defaultBuildOperations, opts?.operations);
  writeXmlValue(obj, new XmlBuilderWriter(doc), ops, opts?.dateMilliseconds === true);

  // Pass through any additional options to xmlbuilder, and default `pretty` to `true`
  const { dateMilliseconds: _dateMilliseconds, operations: _operations, ...toStringOpts } = opts ?? {};
  return doc.end({ ...toStringOpts, pretty: opts?.pretty !== false });
}

type XmlWriterBase = {
  _element(node: { name: string }, options: { allowEmpty?: boolean }, level: number): string;
};

/**
 * Write an empty `<data>` as `<data></data>`: CoreFoundation rejects
 * `<data/>` ("Encountered empty <data>"), while `<string/>` and `<key/>` are
 * fine, so xmlbuilder's document-wide `allowEmpty` doesn't fit.
 */
function writeElement(
  this: XmlWriterBase,
  node: { name: string },
  options: { allowEmpty?: boolean },
  level: number,
): string {
  if (node.name !== 'data' || options.allowEmpty) return this._element(node, options, level);
  options.allowEmpty = true;
  try {
    return this._element(node, options, level);
  } finally {
    options.allowEmpty = false;
  }
}

/** Writes the elements into an `xmlbuilder` document, which escapes the text */
class XmlBuilderWriter implements XmlWriter {
  private parents: xmlbuilder.XMLElement[] = [];

  constructor(private current: xmlbuilder.XMLElement) {}

  text(tag: string, text: string): void {
    const element = this.current.ele(tag);
    // base64 never needs escaping
    if (tag === 'data') element.raw(text);
    else element.txt(text);
  }

  empty(tag: string): void {
    this.current.ele(tag);
  }

  open(tag: string): void {
    this.parents.push(this.current);
    this.current = this.current.ele(tag);
  }

  close(): void {
    this.current = this.parents.pop()!;
  }
}
