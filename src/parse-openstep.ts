import type { PlistValueWithoutBigInt } from './parse-xml.js';
import { type ParseOperations, defaultParseOperations, mergeOperations } from './operations.js';
import { assertDepth } from './depth.js';
import { assertSafeKey } from './safe-key.js';

export interface ParseOpenStepOptions {
  /**
   * Override how the returned values are created. See `ParseOperations`.
   * With `operations`, the return type is `unknown`.
   */
  operations?: Partial<ParseOperations>;
}

function hexDigit(c: number): number {
  if (c >= 0x30 && c <= 0x39) return c - 0x30; // 0-9
  if (c >= 0x41 && c <= 0x46) return c - 0x37; // A-F
  if (c >= 0x61 && c <= 0x66) return c - 0x57; // a-f
  return -1;
}

/** The line ends CoreFoundation ends a `//` comment at */
function isLineEnd(c: number): boolean {
  return c === 0x0a || c === 0x0d || c === 0x2028 || c === 0x2029;
}

/** The whitespace CoreFoundation allows between bytes in `<data>` */
function isDataWhitespace(c: number): boolean {
  return c === 0x20 || c === 0x0a || c === 0x09 || c === 0x0d || c === 0x2028 || c === 0x2029;
}

/** Like CoreFoundation, a string can be in double or single quotes */
function isQuote(ch: string): boolean {
  return ch === '"' || ch === '\'';
}

const CONTROL_ESCAPES: Record<string, string> = {
  a: '\x07', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v',
};

/** Characters 0x80 to 0xFF of the NeXTSTEP encoding, which octal escapes use */
const NEXTSTEP =
  '\u00a0ÀÁÂÃÄÅÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖÙÚÛÜÝÞµ×÷©¡¢£⁄¥ƒ§¤’“«‹›ﬁﬂ®–†‡·¦¶•‚„”»…‰¬¿' +
  '¹ˋ´ˆ˜¯˘˙¨²˚¸³˝˛ˇ—±¼½¾àáâãäåçèéêëìÆíªîïðñŁØŒºòóôõöæùúûıüýłøœßþÿ\ufffd\ufffd';

/** Values are created through `ops`, and never inspected */
class OpenStepParser {
  input: string;
  pos: number;
  ops: Readonly<ParseOperations>;

  constructor(input: string, ops: Readonly<ParseOperations>) {
    this.input = input;
    this.pos = 0;
    this.ops = ops;
  }

  skipWhitespaceAndComments(): void {
    while (this.pos < this.input.length) {
      const ch = this.input[this.pos];
      if (/\s/.test(ch)) {
        this.pos++;
        continue;
      }
      if (
        ch === '/' &&
        this.pos + 1 < this.input.length &&
        this.input[this.pos + 1] === '*'
      ) {
        // Like CoreFoundation, a comment left open runs to the end of the
        // input. That is only an error if something was still expected.
        const end = this.input.indexOf('*/', this.pos + 2);
        this.pos = end === -1 ? this.input.length : end + 2;
        continue;
      }
      if (
        ch === '/' &&
        this.pos + 1 < this.input.length &&
        this.input[this.pos + 1] === '/'
      ) {
        this.pos += 2;
        while (this.pos < this.input.length && !isLineEnd(this.input.charCodeAt(this.pos))) {
          this.pos++;
        }
        continue;
      }
      break;
    }
  }

  /** `depth` is the number of arrays and dictionaries the value is in */
  parseValue(depth: number): unknown {
    assertDepth(depth);
    this.skipWhitespaceAndComments();
    if (this.pos >= this.input.length) {
      throw new Error('Unexpected end of input');
    }
    const ch = this.input[this.pos];
    if (ch === '{') return this.parseDict(depth);
    if (ch === '(') return this.parseArray(depth);
    if (ch === '<') return this.ops.createData(this.parseData());
    return this.ops.fromPrimitive(this.parseString());
  }

  parseString(): string {
    return isQuote(this.input[this.pos]) ? this.parseQuotedString() : this.parseUnquotedString();
  }

  /**
   * A dict key must be a string. Anything else (e.g. an array) is rejected,
   * so the `__proto__` check can't be bypassed by a value that merely
   * coerces to that string.
   */
  parseKey(): string {
    this.skipWhitespaceAndComments();
    if (this.pos >= this.input.length) {
      throw new Error('Unexpected end of input');
    }
    const ch = this.input[this.pos];
    // dicts, arrays and data are all objects
    const key = ch === '{' || ch === '(' || ch === '<' ? {} : this.parseString();
    assertSafeKey(key);
    return key;
  }

  /**
   * Like CoreFoundation, a plist whose top level is a string followed by more
   * input is read again as a strings file: dictionary entries without braces.
   * Anything after another top-level value is an error.
   */
  parseTopLevel(): unknown {
    this.skipWhitespaceAndComments();
    // Only whitespace and comments, as in an empty .strings file
    if (this.input.length > 0 && this.pos >= this.input.length) {
      return this.ops.createDict();
    }
    const isString = !'{(<'.includes(this.input[this.pos]);
    const value = this.parseValue(0);
    this.skipWhitespaceAndComments();
    if (this.pos >= this.input.length) return value;
    if (!isString) throw new Error(`Junk after plist at position ${this.pos}`);
    this.pos = 0;
    return this.parseDictContent(0);
  }

  parseDict(depth: number): unknown {
    this.pos++; // skip {
    return this.parseDictContent(depth, '}');
  }

  /** Entries up to `end`, or up to the end of the input when there is none */
  parseDictContent(depth: number, end?: string): unknown {
    const obj = this.ops.createDict();
    let terminated = true; // whether the previous entry ended with a ;
    while (true) {
      this.skipWhitespaceAndComments();
      if (this.pos >= this.input.length) {
        if (end) throw new Error('Unterminated dictionary');
        return obj;
      }
      if (this.input[this.pos] === end) {
        this.pos++;
        return obj;
      }
      const key = this.parseKey();
      this.skipWhitespaceAndComments();
      let value: unknown;
      if (terminated && this.input[this.pos] === ';') {
        // Like CoreFoundation, in any dict `"key";` is short for `"key" = "key";`.
        // It's mostly used in strings files. Not after an entry without a `;`:
        // `{ a = b c; }` is an error, not `{ a = b; c; }`.
        value = this.ops.fromPrimitive(key);
      } else {
        if (this.pos >= this.input.length || this.input[this.pos] !== '=')
          throw new Error(
            `Expected '=' after key "${key}" at position ${this.pos}`
          );
        this.pos++; // skip =
        value = this.parseValue(depth + 1);
      }
      this.ops.set(obj, key, value);
      this.skipWhitespaceAndComments();
      terminated = this.input[this.pos] === ';';
      if (terminated) this.pos++;
    }
  }

  parseArray(depth: number): unknown {
    this.pos++; // skip (
    const arr = this.ops.createArray();
    let length = 0;
    this.skipWhitespaceAndComments();
    if (this.pos < this.input.length && this.input[this.pos] === ')') {
      this.pos++;
      return arr;
    }
    while (true) {
      this.ops.set(arr, length++, this.parseValue(depth + 1));
      this.skipWhitespaceAndComments();
      if (this.pos >= this.input.length)
        throw new Error('Unterminated array');
      if (this.input[this.pos] === ')') {
        this.pos++;
        return arr;
      }
      if (this.input[this.pos] === ',') {
        this.pos++;
        // Allow trailing comma before )
        this.skipWhitespaceAndComments();
        if (this.pos < this.input.length && this.input[this.pos] === ')') {
          this.pos++;
          return arr;
        }
      } else {
        throw new Error(
          `Expected ',' or ')' in array at position ${this.pos}`
        );
      }
    }
  }

  /**
   * Like CoreFoundation's `parsePlistData()`: each byte is two adjacent hex
   * digits, whitespace may only appear between bytes, and anything else is an
   * error rather than silently becoming a zero byte.
   */
  parseData(): Uint8Array {
    const { input } = this;
    const start = ++this.pos; // skip <
    const end = input.indexOf('>', start);
    if (end === -1) throw new Error('Unterminated data');
    const bytes = new Uint8Array((end - start) >> 1);
    let length = 0;
    let pos = start;
    while (pos < end) {
      const high = hexDigit(input.charCodeAt(pos));
      if (high !== -1) {
        const low = pos + 1 < end ? hexDigit(input.charCodeAt(pos + 1)) : -1;
        if (low === -1) {
          throw new Error(`Malformed data at position ${pos}: uneven number of hex digits`);
        }
        bytes[length++] = (high << 4) | low;
        pos += 2;
      } else if (isDataWhitespace(input.charCodeAt(pos))) {
        pos++;
      } else {
        throw new Error(`Malformed data at position ${pos}: invalid hex digit`);
      }
    }
    this.pos = end + 1;
    return length === bytes.length ? bytes : bytes.slice(0, length);
  }

  /** A string in double or single quotes. Both take the same escapes. */
  parseQuotedString(): string {
    const quote = this.input[this.pos++];
    let result = '';
    while (this.pos < this.input.length) {
      const ch = this.input[this.pos];
      if (ch === '\\') {
        this.pos++;
        if (this.pos >= this.input.length)
          throw new Error('Unterminated string escape');
        result += this.parseEscape();
        continue;
      }
      if (ch === quote) {
        this.pos++;
        return result;
      }
      result += ch;
      this.pos++;
    }
    throw new Error('Unterminated string');
  }

  /** Reads the escape after a backslash like CoreFoundation does */
  parseEscape(): string {
    const numeric = /U([\da-fA-F]{1,4})|[0-7]{1,3}/y;
    numeric.lastIndex = this.pos;
    const match = numeric.exec(this.input);
    if (match) {
      this.pos = numeric.lastIndex;
      if (match[1]) return String.fromCharCode(parseInt(match[1], 16));
      const code = parseInt(match[0], 8) & 0xff;
      return code < 0x80 ? String.fromCharCode(code) : NEXTSTEP[code - 0x80];
    }
    const ch = this.input[this.pos++];
    return CONTROL_ESCAPES[ch] ?? ch;
  }

  parseUnquotedString(): string {
    const start = this.pos;
    while (this.pos < this.input.length) {
      const ch = this.input[this.pos];
      if (/[a-zA-Z0-9._\/$:-]/.test(ch)) {
        this.pos++;
      } else {
        break;
      }
    }
    if (this.pos === start) {
      throw new Error(
        `Unexpected character '${this.input[this.pos]}' at position ${this.pos}`
      );
    }
    return this.input.substring(start, this.pos);
  }
}

/**
 * Parses an OpenStep/ASCII plist string, or a `.strings` file, into a plist
 * value. OpenStep plists have no integer type, so the result never contains a
 * `bigint`.
 */
export function parseOpenStep(
  input: string,
  opts: ParseOpenStepOptions & { operations: Partial<ParseOperations> },
): unknown;
export function parseOpenStep(input: string, opts?: ParseOpenStepOptions): PlistValueWithoutBigInt;
export function parseOpenStep(input: string, opts?: ParseOpenStepOptions): unknown {
  const parser = new OpenStepParser(input, mergeOperations(defaultParseOperations, opts?.operations));
  return parser.parseTopLevel();
}
