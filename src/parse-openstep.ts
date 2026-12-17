import type { PlistValueWithoutBigInt } from './parse-xml.js';
import { type ParseOperations, defaultParseOperations, mergeOperations } from './operations.js';
import { assertSafeKey } from './safe-key.js';

export interface ParseOpenStepOptions {
  /**
   * Override how the returned values are created. See `ParseOperations`.
   * With `operations`, the return type is `unknown`.
   */
  operations?: Partial<ParseOperations>;
}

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
        this.pos += 2;
        const end = this.input.indexOf('*/', this.pos);
        if (end === -1) throw new Error('Unterminated block comment');
        this.pos = end + 2;
        continue;
      }
      if (
        ch === '/' &&
        this.pos + 1 < this.input.length &&
        this.input[this.pos + 1] === '/'
      ) {
        this.pos += 2;
        const end = this.input.indexOf('\n', this.pos);
        this.pos = end === -1 ? this.input.length : end + 1;
        continue;
      }
      break;
    }
  }

  parseValue(): unknown {
    this.skipWhitespaceAndComments();
    if (this.pos >= this.input.length) {
      throw new Error('Unexpected end of input');
    }
    const ch = this.input[this.pos];
    if (ch === '{') return this.parseDict();
    if (ch === '(') return this.parseArray();
    if (ch === '<') return this.ops.createData(this.parseData());
    return this.ops.fromPrimitive(this.parseString());
  }

  parseString(): string {
    return this.input[this.pos] === '"' ? this.parseQuotedString() : this.parseUnquotedString();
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

  parseDict(): unknown {
    this.pos++; // skip {
    const obj = this.ops.createDict();
    while (true) {
      this.skipWhitespaceAndComments();
      if (this.pos >= this.input.length)
        throw new Error('Unterminated dictionary');
      if (this.input[this.pos] === '}') {
        this.pos++;
        return obj;
      }
      const key = this.parseKey();
      this.skipWhitespaceAndComments();
      if (this.pos >= this.input.length || this.input[this.pos] !== '=')
        throw new Error(
          `Expected '=' after key "${key}" at position ${this.pos}`
        );
      this.pos++; // skip =
      const value = this.parseValue();
      this.ops.set(obj, key, value);
      this.skipWhitespaceAndComments();
      if (this.pos < this.input.length && this.input[this.pos] === ';') {
        this.pos++;
      }
    }
  }

  parseArray(): unknown {
    this.pos++; // skip (
    const arr = this.ops.createArray();
    let length = 0;
    this.skipWhitespaceAndComments();
    if (this.pos < this.input.length && this.input[this.pos] === ')') {
      this.pos++;
      return arr;
    }
    while (true) {
      this.ops.set(arr, length++, this.parseValue());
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

  parseData(): Uint8Array {
    this.pos++; // skip <
    let hex = '';
    while (this.pos < this.input.length) {
      const ch = this.input[this.pos];
      if (ch === '>') {
        this.pos++;
        // Parse hex pairs
        const clean = hex.replace(/\s+/g, '');
        // CoreFoundation rejects both of these: a non-hex character is a
        // "Malformed data byte group ...; invalid hex", and a trailing half
        // byte is "... uneven length". Without the checks `parseInt()` returns
        // NaN, which writes a 0 byte, so corrupt input would read as data.
        if (!/^[0-9a-fA-F]*$/.test(clean)) {
          throw new Error('Invalid plist data: expected hexadecimal digits');
        }
        if (clean.length % 2 !== 0) {
          throw new Error('Invalid plist data: uneven number of hexadecimal digits');
        }
        const bytes = new Uint8Array(clean.length / 2);
        for (let i = 0; i < clean.length; i += 2) {
          bytes[i / 2] = parseInt(clean.substring(i, i + 2), 16);
        }
        return bytes;
      }
      hex += ch;
      this.pos++;
    }
    throw new Error('Unterminated data');
  }

  parseQuotedString(): string {
    this.pos++; // skip opening "
    let result = '';
    while (this.pos < this.input.length) {
      const ch = this.input[this.pos];
      if (ch === '\\') {
        this.pos++;
        if (this.pos >= this.input.length)
          throw new Error('Unterminated string escape');
        const esc = this.input[this.pos];
        switch (esc) {
          case '"': result += '"'; break;
          case '\\': result += '\\'; break;
          case 'n': result += '\n'; break;
          case 't': result += '\t'; break;
          case 'r': result += '\r'; break;
          case '0': result += '\0'; break;
          default: result += esc; break;
        }
        this.pos++;
        continue;
      }
      if (ch === '"') {
        this.pos++;
        return result;
      }
      result += ch;
      this.pos++;
    }
    throw new Error('Unterminated string');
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
 * Parses an OpenStep/ASCII plist string into a plist value. OpenStep plists
 * have no integer type, so the result never contains a `bigint`.
 */
export function parseOpenStep(
  input: string,
  opts: ParseOpenStepOptions & { operations: Partial<ParseOperations> },
): unknown;
export function parseOpenStep(input: string, opts?: ParseOpenStepOptions): PlistValueWithoutBigInt;
export function parseOpenStep(input: string, opts?: ParseOpenStepOptions): unknown {
  const parser = new OpenStepParser(input, mergeOperations(defaultParseOperations, opts?.operations));
  return parser.parseValue();
}
