import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { parse, parseOpenStep } from '../src/index.js';

describe('parseOpenStep', () => {
  it('root dict', () => {
    expect(parseOpenStep('{ a = 3; b = 4; }')).toEqual({ a: '3', b: '4' });
  });

  it('root array', () => {
    expect(parseOpenStep('(3, abc)')).toEqual(['3', 'abc']);
  });

  it('root quoted string', () => {
    expect(parseOpenStep('"abc"')).toBe('abc');
  });

  it('root unquoted string', () => {
    expect(parseOpenStep('abc')).toBe('abc');
  });

  it('data (hex)', () => {
    const result = parseOpenStep('<a3 1f>') as Uint8Array;
    expect(result).toBeInstanceOf(Uint8Array);
    expect(result[0]).toBe(0xa3);
    expect(result[1]).toBe(0x1f);
  });

  it('data: empty, uppercase and whitespace between bytes', () => {
    expect(parseOpenStep('<>')).toEqual(new Uint8Array(0));
    expect(parseOpenStep('< >')).toEqual(new Uint8Array(0));
    expect(parseOpenStep('<ABcd Ef>')).toEqual(new Uint8Array([0xab, 0xcd, 0xef]));
    expect(parseOpenStep('<\n\t01\r\n02 \u2028 03\u2029>')).toEqual(new Uint8Array([1, 2, 3]));
    // The result is exactly sized, not a view of a larger buffer
    const result = parseOpenStep('<01 02 03 04>') as Uint8Array;
    expect(result.byteLength).toBe(4);
    expect(result.buffer.byteLength).toBe(4);
  });

  it('data hex pairs', () => {
    const result = parseOpenStep('<0a3f>') as Uint8Array;
    expect(result[0]).toBe(0x0a);
    expect(result[1]).toBe(0x3f);
  });

  it('nested dict in dict', () => {
    expect(parseOpenStep('{ a = { inner = "abc"; }; b = 4; }')).toEqual({
      a: { inner: 'abc' },
      b: '4',
    });
  });

  it('nested array in dict', () => {
    expect(parseOpenStep('{ a = ( "inner" ); b = 4; }')).toEqual({
      a: ['inner'],
      b: '4',
    });
  });

  it('nested dict in array', () => {
    expect(parseOpenStep('( a, {inner = "ggg";}, b )')).toEqual([
      'a',
      { inner: 'ggg' },
      'b',
    ]);
  });

  it('empty array', () => {
    expect(parseOpenStep('()')).toEqual([]);
  });

  it('empty dict', () => {
    expect(parseOpenStep('{}')).toEqual({});
  });

  it('complex nested', () => {
    const input = `{
      name = "test";
      items = (a, b, { nested = 1; });
      data = <0fbd77>;
      meta = { version = "2.0"; };
    }`;
    const result = parseOpenStep(input) as Record<string, unknown>;
    expect(result.name).toBe('test');
    expect(result.items).toEqual(['a', 'b', { nested: '1' }]);
    expect(result.data).toBeInstanceOf(Uint8Array);
    expect((result.data as Uint8Array)[0]).toBe(0x0f);
    expect(result.meta).toEqual({ version: '2.0' });
  });

  it('quoted string with escapes', () => {
    expect(parseOpenStep('"ab\\"c"')).toBe('ab"c');
    expect(parseOpenStep('"line\\nbreak"')).toBe('line\nbreak');
    expect(parseOpenStep('"tab\\there"')).toBe('tab\there');
  });

  it('quoted string with numeric and control escapes', () => {
    expect(parseOpenStep('"Cr\\U00ebwyd \\Ud83d\\Ude00 \\U41"')).toBe('Crëwyd 😀 A');
    expect(parseOpenStep('"\\a\\b\\f\\v"')).toBe('\x07\b\f\v');
    expect(parseOpenStep('"\\033[H \\0 \\1012"')).toBe('\x1b[H \0 A2');
    // octal codes are NeXTSTEP characters
    expect(parseOpenStep('"\\335t\\335"')).toBe('été');
  });

  it('block comments', () => {
    expect(parseOpenStep('/* comment */ { a = 1; }')).toEqual({ a: '1' });
  });

  it('line comments', () => {
    expect(parseOpenStep('// comment\n{ a = 1; }')).toEqual({ a: '1' });
  });

  it('real-world defaults read output', () => {
    const input = readFileSync(
      join(__dirname, 'fixtures', 'defaults-read.openstep'),
      'utf8'
    );
    const result = parseOpenStep(input) as Record<string, unknown>;
    expect(result.CFBundleDevelopmentRegion).toBe('en');
    expect(result.CFBundleExecutable).toBe('My App');
    expect(result.CFBundleIdentifier).toBe('com.example.myapp');
    expect(result.CFBundlePackageType).toBe('APPL');
    expect(result.NSAppTransportSecurity).toEqual({
      NSAllowsArbitraryLoads: '1',
    });
    expect(result.UISupportedInterfaceOrientations).toEqual([
      'UIInterfaceOrientationPortrait',
      'UIInterfaceOrientationLandscapeLeft',
      'UIInterfaceOrientationLandscapeRight',
    ]);
  });

  describe('error cases', () => {
    it('unterminated string', () => {
      expect(() => parseOpenStep('"abc')).toThrow('Unterminated string');
    });

    it('missing = in dict', () => {
      expect(() => parseOpenStep('{ a ; }')).toThrow("Expected '='");
    });

    it('unterminated dict', () => {
      expect(() => parseOpenStep('{ a = 1;')).toThrow('Unterminated dictionary');
    });

    it('unterminated array', () => {
      expect(() => parseOpenStep('(a, b')).toThrow('Unterminated array');
    });

    it('data with characters that are not hex digits', () => {
      // These used to become zero bytes: <zzzz> parsed as 00 00
      expect(() => parseOpenStep('<zzzz>')).toThrow('invalid hex digit');
      expect(() => parseOpenStep('<a3 qq ff>')).toThrow('invalid hex digit');
      expect(() => parseOpenStep('<0x12>')).toThrow();
      expect(() => parseOpenStep('{ d = <a3-ff>; }')).toThrow('position 9');
    });

    it('data with an uneven number of hex digits', () => {
      // These used to drop the trailing digit: <a3f> parsed as a3
      expect(() => parseOpenStep('<a3f>')).toThrow('uneven number of hex digits');
      expect(() => parseOpenStep('<f>')).toThrow('uneven number of hex digits');
      // Like CoreFoundation, a byte's two digits must be adjacent
      expect(() => parseOpenStep('<a 3>')).toThrow('uneven number of hex digits');
    });

    it('unterminated data', () => {
      expect(() => parseOpenStep('<0f')).toThrow('Unterminated data');
    });

    it('junk after the plist', () => {
      // These used to return the first value and ignore the rest
      expect(() => parseOpenStep('{ a = b; } c')).toThrow('Junk after plist');
      expect(() => parseOpenStep('(a) (b)')).toThrow('Junk after plist');
      expect(() => parseOpenStep('<0a> b')).toThrow('Junk after plist');
    });
  });

  describe('strings files', () => {
    it('entries without braces', () => {
      // This used to return just "greeting"
      const strings = '/* Greeting */\n"greeting" = "Hello";\n\n"farewell" = "Bye \\U00e9";\n';
      expect(parseOpenStep(strings)).toEqual({ greeting: 'Hello', farewell: 'Bye é' });
      expect(parseOpenStep('a = b; c = (d);')).toEqual({ a: 'b', c: ['d'] });
    });

    it('key-only shorthand', () => {
      expect(parseOpenStep('"OK"; "Cancel" = "Annuler";')).toEqual({ OK: 'OK', Cancel: 'Annuler' });
    });

    it('only comments and whitespace', () => {
      expect(parseOpenStep('/* No strings yet */\n')).toEqual({});
      expect(parseOpenStep(' \n')).toEqual({});
      expect(() => parseOpenStep('')).toThrow('Unexpected end of input');
    });

    it('line comments end at \\r, U+2028 and U+2029', () => {
      // A comment used to run to the end of the input, so these lost entries
      expect(parseOpenStep('// Title\r"a" = "1";\r"b" = "2";\r')).toEqual({ a: '1', b: '2' });
      expect(parseOpenStep('"a" = "1"; // note\r"b" = "2";\r')).toEqual({ a: '1', b: '2' });
      expect(parseOpenStep('"a" = "1"; // note\r\n"b" = "2";\r\n')).toEqual({ a: '1', b: '2' });
      expect(parseOpenStep('"a" = "1"; // note\u2028"b" = "2"; // note\u2029"c" = "3";')).toEqual({ a: '1', b: '2', c: '3' });
    });

    it('still a single string when nothing follows', () => {
      expect(parseOpenStep(' "abc" // c\n')).toBe('abc');
    });

    it('errors in an entry', () => {
      expect(() => parseOpenStep('"a" = "b"; "c" "d";')).toThrow("Expected '='");
      expect(() => parseOpenStep('a = b; }')).toThrow();
      expect(() => parseOpenStep('__proto__ = x;')).toThrow(/__proto__/);
    });
  });
});

describe('parse() auto-detection of OpenStep', () => {
  it('detects OpenStep dict', () => {
    expect(parse('{ key = value; }')).toEqual({ key: 'value' });
  });

  it('detects OpenStep array', () => {
    expect(parse('(a, b, c)')).toEqual(['a', 'b', 'c']);
  });

  it('does not misdetect XML plist', () => {
    // XML plists starting with <?xml should not be parsed as OpenStep
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<string>hello</string>
</plist>`;
    expect(parse(xml)).toBe('hello');
  });

  /* CVE-2022-22912: the XML parser guards __proto__ keys; the OpenStep parser must too. */
  it('should throw if a dict key is __proto__', () => {
    expect(() =>
      parseOpenStep('{ __proto__ = { polluted = YES; }; }')
    ).toThrow(/__proto__/);
  });

  it('should throw if a dict key is a non-string (array coercing to __proto__)', () => {
    expect(() => parseOpenStep('{ (__proto__) = 1; }')).toThrow();
  });
});
