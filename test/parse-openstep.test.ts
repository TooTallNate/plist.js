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

  it('single-quoted strings', () => {
    // plutil -convert json: {"k":"hello world"}
    expect(parseOpenStep("{ k = 'hello world'; }")).toEqual({ k: 'hello world' });
    // plutil: {"k k":"v"}
    expect(parseOpenStep("{ 'k k' = v; }")).toEqual({ 'k k': 'v' });
    // plutil: ["a\"b","a'b"]. Each kind of quote can hold the other.
    expect(parseOpenStep(`('a"b', "a'b")`)).toEqual(['a"b', "a'b"]);
    // plutil: ["a'b","a\"b",""]. \' and \" work in both kinds of quotes.
    expect(parseOpenStep(`('a\\'b', 'a\\"b', '')`)).toEqual(["a'b", 'a"b', '']);
    // plutil: ["éA\n\\"]. The same escapes as in double quotes.
    expect(parseOpenStep("('\\U00e9\\101\\n\\\\')")).toEqual(['éA\n\\']);
    // plutil -p: "abc"
    expect(parseOpenStep("'abc'")).toBe('abc');
    expect(parseOpenStep("{ d = { 'e' = ('f', <00>); }; }")).toEqual({
      d: { e: ['f', new Uint8Array([0])] },
    });
  });

  it('single-quoted string errors', () => {
    // plutil rejects all of these: a string only ends at the quote it started with
    expect(() => parseOpenStep(`('abc")`)).toThrow('Unterminated string');
    expect(() => parseOpenStep(`("abc')`)).toThrow('Unterminated string');
    expect(() => parseOpenStep("('a'b)")).toThrow("Expected ',' or ')'");
    expect(() => parseOpenStep("'")).toThrow('Unterminated string');
    // plutil accepts this one, but plist.js rejects __proto__ keys on purpose
    expect(() => parseOpenStep("{ '__proto__' = x; }")).toThrow(/__proto__/);
  });

  it('key-only shorthand in any dict', () => {
    // plutil -convert json: {"a":"a"}
    expect(parseOpenStep('{a;}')).toEqual({ a: 'a' });
    // plutil: {"a":"a","b":"c"}
    expect(parseOpenStep('{ a ; b = c; }')).toEqual({ a: 'a', b: 'c' });
    // plutil: {"x y":"x y","q":"q"}
    expect(parseOpenStep(`{ "x y"; 'q'; }`)).toEqual({ 'x y': 'x y', q: 'q' });
    // plutil: {"k":"a","b":"b"}
    expect(parseOpenStep('{k = a;b;}')).toEqual({ k: 'a', b: 'b' });
    // plutil: {"a":{"b":"b"}} and [{"a":"a"}]
    expect(parseOpenStep('{ a = { b; }; }')).toEqual({ a: { b: 'b' } });
    expect(parseOpenStep('({a;})')).toEqual([{ a: 'a' }]);
    // plutil: {"a":{"b":"b","c":"d"}}
    expect(parseOpenStep('"a" = { b; c = d; };')).toEqual({ a: { b: 'b', c: 'd' } });
    // plutil: {"a":"a"}. A comment can come before the ;
    expect(parseOpenStep('{ a /* c */ ; }')).toEqual({ a: 'a' });
  });

  it('key-only shorthand errors', () => {
    // plutil rejects all of these
    expect(() => parseOpenStep('(a;)')).toThrow("Expected ',' or ')'");
    expect(() => parseOpenStep('{(a);}')).toThrow('Invalid plist dictionary key');
    expect(() => parseOpenStep('{<00>;}')).toThrow('Invalid plist dictionary key');
    expect(() => parseOpenStep('{a;')).toThrow('Unterminated dictionary');
    expect(() => parseOpenStep('{a;;}')).toThrow();
    // An unquoted value with a space isn't a value and a shorthand key
    expect(() => parseOpenStep('{ CFBundleName = My App; }')).toThrow(`Expected '=' after key "App"`);
    expect(() => parseOpenStep('{ a = "b" "c"; }')).toThrow("Expected '='");
    expect(() => parseOpenStep('{ a = (b) c; }')).toThrow("Expected '='");
    expect(() => parseOpenStep('{ a = { b = c d; }; }')).toThrow("Expected '='");
    // plutil accepts this one, but plist.js rejects __proto__ keys on purpose
    expect(() => parseOpenStep('{__proto__;}')).toThrow(/__proto__/);
  });

  it('a block comment left open at the end of the input', () => {
    // plutil -convert json: {"a":"b"}
    expect(parseOpenStep('{a=b;} /* c')).toEqual({ a: 'b' });
    // plutil: ["a"]
    expect(parseOpenStep('(a) /*')).toEqual(['a']);
    // plutil: {"a":"b"}
    expect(parseOpenStep('{a=b;} /* x */ /* /* y')).toEqual({ a: 'b' });
    // plutil: {"a":"b"} and {"a":"a"}
    expect(parseOpenStep('"a" = "b"; /* x')).toEqual({ a: 'b' });
    expect(parseOpenStep('a; /*')).toEqual({ a: 'a' });
    // plutil -p: "a" and {length = 1, bytes = 0x00}
    expect(parseOpenStep('"a" /*')).toBe('a');
    expect(parseOpenStep('<00> /*')).toEqual(new Uint8Array([0]));
    // plutil: {}
    expect(parseOpenStep('/* only a comment')).toEqual({});
    expect(parseOpenStep('/*')).toEqual({});
  });

  it('a block comment left open where more input is needed', () => {
    // plutil rejects all of these
    expect(() => parseOpenStep('{a=b; /* c')).toThrow('Unterminated dictionary');
    expect(() => parseOpenStep('(a, /* x')).toThrow('Unexpected end of input');
    expect(() => parseOpenStep('(a /* x')).toThrow('Unterminated array');
    expect(() => parseOpenStep('{a = /* x')).toThrow('Unexpected end of input');
    expect(() => parseOpenStep('"a" = /* x')).toThrow('Unexpected end of input');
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
      expect(() => parseOpenStep('{ a }')).toThrow("Expected '='");
      expect(() => parseOpenStep('{ a b; }')).toThrow("Expected '='");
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

    it('single-quoted keys and values', () => {
      // plutil -convert json: {"a":"b","c":"c"}
      expect(parseOpenStep("/* x */ 'a' = 'b';\n'c';\n")).toEqual({ a: 'b', c: 'c' });
      // plutil -p: "a" (a single string, not a strings file)
      expect(parseOpenStep(" 'a' // c\n")).toBe('a');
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
      expect(() => parseOpenStep('"a" = "b" "c";')).toThrow("Expected '='");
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
