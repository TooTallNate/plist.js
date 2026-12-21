import type { PlistValue } from './parse.browser.js';
import { type BuildOptions, type XmlTextTag, type XmlWriter, writeXmlValue } from './build-xml.js';
import { type BuildOperations, defaultBuildOperations, mergeOperations } from './operations.js';

export type { BuildOptions } from './build-xml.js';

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
  const writer = new LineWriter(pretty ? (opts?.indent ?? '  ') : '', opts?.invalidCharReplacement);
  const ops = mergeOperations(defaultBuildOperations, opts?.operations);
  writeXmlValue(obj, writer, ops, opts?.dateMilliseconds === true);

  const parts: string[] = [];
  if (!opts?.headless) {
    parts.push(XML_DECLARATION, DOCTYPE);
  }
  const sep = pretty ? (opts?.newline ?? '\n') : '';
  parts.push('<plist version="1.0">', writer.lines.join(sep), '</plist>');
  return parts.join(sep);
}

/** Writes each element as one line, indented to its depth */
class LineWriter implements XmlWriter {
  readonly lines: string[] = [];
  private tags: string[] = [];

  constructor(
    private indent: string,
    private invalidCharReplacement: string | undefined,
  ) {}

  private emit(line: string): void {
    // the elements inside <plist> start one level deep
    this.lines.push(this.indent.repeat(this.tags.length + 1) + line);
  }

  text(tag: XmlTextTag, text: string): void {
    if (tag === 'string' || tag === 'key') {
      text = escapeXml(text, this.invalidCharReplacement);
      if (tag === 'string' && !text) return this.emit('<string/>');
    }
    this.emit(`<${tag}>${text}</${tag}>`);
  }

  empty(tag: string): void {
    this.emit(`<${tag}/>`);
  }

  open(tag: string): void {
    this.emit(`<${tag}>`);
    this.tags.push(tag);
  }

  close(): void {
    const tag = this.tags.pop()!;
    this.emit(`</${tag}>`);
  }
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
