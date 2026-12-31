import { describe, it, expect } from 'vitest';
import { build, parse, buildBinary, parseBinary } from '../src/index.js';
import { build as buildBrowser } from '../src/index.browser.js';
import type { PlistValue } from '../src/index.js';

const buildImplementations = [
  ['node', build],
  ['browser', buildBrowser],
] as const;

describe('plist', () => {

  describe.each(buildImplementations)('%s build()', (_, build) => {

    it('should create a plist XML string from a String', () => {
      const xml = build('test');
      expect(xml).toBe(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <string>test</string>
</plist>`);
    });

    it('should create a plist XML integer from a whole Number', () => {
      const xml = build(3);
      expect(xml).toBe(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <integer>3</integer>
</plist>`);
    });

    it('should create a plist XML real from a fractional Number', () => {
      const xml = build(Math.PI);
      expect(xml).toBe(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <real>3.141592653589793</real>
</plist>`);
    });

    it('should write integers beyond 64 bits as reals', () => {
      // CoreFoundation only reads an <integer> from -2^63 up to 2^64 - 1
      expect(build(1e20)).toContain('<real>100000000000000000000</real>');
      expect(build(2 ** 64)).toContain('<real>18446744073709552000</real>');
      expect(build(-(2 ** 63) - 2048)).toContain('<real>-9223372036854778000</real>');
      expect(parse(build(1e20))).toBe(1e20);
    });

    it('should write all digits of large integers', () => {
      expect(build(2 ** 63)).toContain('<integer>9223372036854775808</integer>');
      expect(build(-(2 ** 63))).toContain('<integer>-9223372036854775808</integer>');
      expect(build(2 ** 64 - 2048)).toContain('<integer>18446744073709549568</integer>');
      expect(parse(build(-(2 ** 63)))).toBe(-(2n ** 63n));
    });

    it('should create a plist XML real from a BigInt', () => {
      const xml = build(BigInt('0x1fffffffffffff'));
      expect(xml).toBe(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <integer>9007199254740991</integer>
</plist>`);
    });

    it('should write a BigInt at the edges of the 64-bit range', () => {
      expect(build(2n ** 64n - 1n)).toContain('<integer>18446744073709551615</integer>');
      expect(build(-(2n ** 63n))).toContain('<integer>-9223372036854775808</integer>');
      expect(parse(build(2n ** 64n - 1n))).toBe(2n ** 64n - 1n);
    });

    it.each([2n ** 64n, -(2n ** 63n) - 1n, 10n ** 30n])(
      'should throw for a BigInt outside the 64-bit range, like buildBinary(): %s',
      value => {
        expect(() => build(value)).toThrow(RangeError);
        expect(() => build({ a: [value] })).toThrow(`Integer ${value} does not fit in a plist <integer>`);
        expect(() => buildBinary(value)).toThrow(RangeError);
      },
    );

    it('should throw for an invalid Date, like buildBinary()', () => {
      for (const value of [new Date(NaN), { a: 1, d: new Date('nope') }, [new Date(NaN)]]) {
        expect(() => build(value)).toThrow(RangeError);
        expect(() => buildBinary(value)).toThrow(RangeError);
      }
    });

    it('should create a plist XML date from a Date', () => {
      const xml = build(new Date('2010-02-08T21:41:23Z'));
      expect(xml).toBe(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <date>2010-02-08T21:41:23Z</date>
</plist>`);
    });

    it('should create a plist XML data from a Uint8Array', () => {
      const xml = build(new TextEncoder().encode('\u2603'));
      expect(xml).toBe(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <data>4piD</data>
</plist>`);
    });

    it('should create a plist XML true from a `true` Boolean', () => {
      const xml = build(true);
      expect(xml).toBe(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <true/>
</plist>`);
    });

    it('should create a plist XML false from a `false` Boolean', () => {
      const xml = build(false);
      expect(xml).toBe(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <false/>
</plist>`);
    });

    it('should create a plist XML dict from an Object', () => {
      const xml = build({ foo: 'bar' });
      expect(xml).toBe(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <dict>
    <key>foo</key>
    <string>bar</string>
  </dict>
</plist>`);
    });

    it('should create a plist XML array from an Array', () => {
      const xml = build([ 1, 'foo', false, new Date(1234) ]);
      expect(xml).toBe(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <array>
    <integer>1</integer>
    <string>foo</string>
    <false/>
    <date>1970-01-01T00:00:01Z</date>
  </array>
</plist>`);
    });

    it('should properly encode an empty string', () => {
      const xml = build({ a: '' });
      expect(xml).toBe(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <dict>
    <key>a</key>
    <string/>
  </dict>
</plist>`);
    });

    it('should skip undefined values in dict', () => {
      const xml = build({ foo: undefined } as any);
      expect(xml).toBe(build({}));
    });

    it('should skip functions and symbols with their key in dict', () => {
      const xml = build({ foo() {}, bar: 'baz', qux: Symbol('qux') } as any);
      expect(xml).toBe(build({ bar: 'baz' }));
    });

    it('should skip null values in dict', () => {
      const xml = build({ foo: null });
      expect(xml).toBe(build({}));
    });

    it('should skip null values but keep other keys in dict', () => {
      const xml = build({ foo: null, bar: 'baz' });
      expect(xml).toBe(build({ bar: 'baz' }));
    });

    it('should build a plist with emoji strings', () => {
      const xml = build({ emoji: '🎉🤖💀' });
      expect(xml).toContain('<string>🎉🤖💀</string>');
    });

    it('should build a plist with flag emoji', () => {
      const xml = build({ flags: '🇺🇸🇯🇵' });
      expect(xml).toContain('<string>🇺🇸🇯🇵</string>');
    });

    it('should reject invalid XML characters by default', () => {
      const content = { ['bad\u0001key']: 'hello\u0001world' };

      expect(() => build(content)).toThrow(/Invalid character in string/);
    });

    it('should replace invalid XML characters with build options', () => {
      const content = { ['bad\u0001key']: 'hello\u0001world' };

      const xml = build(content, { invalidCharReplacement: '�' });
      expect(xml).toContain('<key>bad�key</key>');
      expect(xml).toContain('<string>hello�world</string>');
    });

    it('should only replace the invalid character itself', () => {
      const replace = (text: string) => parse(build(text, { invalidCharReplacement: '?' }));

      // an unpaired low surrogate, after a character, an escape or a whole pair
      expect(replace('a\uDC00b')).toBe('a?b');
      expect(replace('R&\uDC00D')).toBe('R&?D');
      expect(replace('😀\uDC00')).toBe('😀?');
      expect(replace('\uDC00\uDC00')).toBe('??');
      // an unpaired high surrogate
      expect(replace('a\uD83Db')).toBe('a?b');
      expect(replace('\uD83D😀')).toBe('?😀');
      expect(replace('😀')).toBe('😀');
    });

    it('should omit XML declaration and DOCTYPE when headless is true', () => {
      const xml = build('test', { headless: true });
      expect(xml).toBe(`<plist version="1.0">
  <string>test</string>
</plist>`);
    });

    it('should omit XML declaration and DOCTYPE for dict when headless is true', () => {
      const xml = build({ foo: 'bar' }, { headless: true });
      expect(xml).toBe(`<plist version="1.0">
  <dict>
    <key>foo</key>
    <string>bar</string>
  </dict>
</plist>`);
    });

    it('should skip null values in arrays', () => {
      const xml = build([null, 'a', null]);
      expect(xml).toBe(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <array>
    <string>a</string>
  </array>
</plist>`);
    });
  });

  describe('browser build()', () => {

    // A literal CR (or CR LF) in text content is normalized to a single LF
    // when the plist is parsed back, so a CR must be encoded as `&#xD;` to
    // round-trip. The Node `build()` already does this (via `xmlbuilder`).

    it('should escape a carriage return so it survives a round-trip', () => {
      const value = { note: 'line1\rline2' };
      const xml = buildBrowser(value);
      expect(xml).toContain('line1&#xD;line2');
      expect(parse(xml)).toEqual(value);
    });

    it('should escape a carriage return in a key', () => {
      const value = { 'a\rb': 'c' };
      expect(parse(buildBrowser(value))).toEqual(value);
    });

    it('should match Node build() round-trip for a string containing CR LF', () => {
      const value = { note: 'a\r\nb' };
      expect(parse(buildBrowser(value))).toEqual(value);
      expect(parse(buildBrowser(value))).toEqual(parse(build(value)));
    });

  });

});

describe('node build() options', () => {
  it('should pass through additional options to xmlbuilder', () => {
    const xml = build({ a: '' }, { spaceBeforeSlash: true });
    expect(xml).toContain('<string />');
  });
});

describe('Date sub-second precision', () => {
  // Apple's XML date format (`YYYY-MM-DDTHH:MM:SSZ`) has no fractional
  // seconds: `plutil`, CoreFoundation and Python's `plistlib` can't read a
  // `<date>` with a fraction, and they drop it when writing XML. So build()
  // rounds down to the whole second by default, and `dateMilliseconds: true`
  // keeps the milliseconds for consumers that only use this library.
  // The binary format stores a float64 and is always exact.
  const cases = [0, 1, 250, 999];
  const builders = [
    ['build()', build],
    ['browser build()', buildBrowser],
  ] as const;

  for (const ms of cases) {
    const d = new Date(Date.UTC(2020, 2, 4, 5, 6, 7, ms));
    const whole = Date.UTC(2020, 2, 4, 5, 6, 7);

    for (const [name, fn] of builders) {
      it(`${name} drops ${ms} ms by default`, () => {
        const xml = fn(d);
        expect(xml).toContain('<date>2020-03-04T05:06:07Z</date>');
        expect((parse(xml) as Date).getTime()).toBe(whole);
      });

      it(`${name} round-trips ${ms} ms with dateMilliseconds`, () => {
        const back = parse(fn(d, { dateMilliseconds: true })) as Date;
        expect(back.getTime()).toBe(d.getTime());
      });
    }

    it(`binary buildBinary()/parseBinary() round-trips ${ms} ms`, () => {
      const back = parseBinary(buildBinary(d)) as Date;
      expect(back.getTime()).toBe(d.getTime());
    });
  }

  for (const [name, fn] of builders) {
    it(`${name} emits whole-second dates without a fractional part`, () => {
      const d = new Date('2010-02-08T21:41:23Z');
      expect(fn(d)).toContain('<date>2010-02-08T21:41:23Z</date>');
      expect(fn(d, { dateMilliseconds: true })).toContain('<date>2010-02-08T21:41:23Z</date>');
    });

    it(`${name} keeps the fraction with dateMilliseconds`, () => {
      const d = new Date('2020-03-04T05:06:07.250Z');
      expect(fn(d, { dateMilliseconds: true })).toContain('<date>2020-03-04T05:06:07.250Z</date>');
    });

    // Rounding is toward the past, like Apple's own conversion: a date half a
    // second before the epoch must not become the epoch itself.
    it(`${name} rounds pre-1970 dates down`, () => {
      expect(fn(new Date(-500))).toContain('<date>1969-12-31T23:59:59Z</date>');
      expect(fn(new Date(Date.UTC(1900, 0, 1, 0, 0, 0, 999)))).toContain('<date>1900-01-01T00:00:00Z</date>');
    });

    it(`${name} does not pass dateMilliseconds through as XML output`, () => {
      expect(fn({ d: new Date(0) }, { dateMilliseconds: true, pretty: false })).toContain(
        '<dict><key>d</key><date>1970-01-01T00:00:00Z</date></dict>',
      );
    });
  }
});

describe('UID', () => {
  // parseBinary() returns a binary UID as { CF$UID: n }, the one-key dict
  // CoreFoundation uses for UIDs in XML, so build() needs no special case.
  const builders = [
    ['build()', build],
    ['browser build()', buildBrowser],
  ] as const;

  for (const [name, fn] of builders) {
    it(`${name} writes a { UID } object as a normal dict`, () => {
      expect(fn({ UID: 5 }, { pretty: false, headless: true })).toBe(
        '<plist version="1.0"><dict><key>UID</key><integer>5</integer></dict></plist>',
      );
    });

    it(`${name} round-trips binary UIDs through XML`, () => {
      const archive = { $top: { root: { CF$UID: 1 } }, $objects: ['$null', 'x'] };
      const binary = buildBinary(archive);
      const parsed = parseBinary(binary);
      expect(parsed).toEqual(archive);
      const xml = fn(parsed);
      expect(xml).toContain('<key>CF$UID</key>');
      expect(parse(xml)).toEqual(archive);
      expect(buildBinary(parse(xml))).toEqual(binary);
    });
  }
});
