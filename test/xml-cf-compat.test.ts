// Input that CoreFoundation (`plutil`, `PropertyListSerialization` on macOS)
// reads, and output it can read back. Each case was checked against plutil.
import { describe, it, expect } from 'vitest';
import { parse, build, buildBinary } from '../src/index.js';
import { build as buildBrowser } from '../src/build.browser.js';

const XML = '<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>a</key><string>é</string></dict></plist>';

describe('parse() format detection, like CoreFoundation', () => {
  it('reads XML given as bytes (not only binary plists)', () => {
    expect(parse(new TextEncoder().encode(XML))).toEqual({ a: 'é' });
    expect(parse(new TextEncoder().encode(XML).buffer as ArrayBuffer)).toEqual({ a: 'é' });
    expect(parse(Buffer.from(XML))).toEqual({ a: 'é' });
  });

  it('reads OpenStep given as bytes', () => {
    expect(parse(new TextEncoder().encode('{ a = b; }'))).toEqual({ a: 'b' });
  });

  it('decodes bytes by byte order mark, UTF-16 zero bytes, then the XML declaration', () => {
    const utf16le = (s: string, bom: boolean) => Buffer.concat([Buffer.from(bom ? [0xff, 0xfe] : []), Buffer.from(s, 'utf16le')]);
    const utf16be = (s: string, bom: boolean) => utf16le(s, bom).swap16();
    expect(parse(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(XML)]))).toEqual({ a: 'é' });
    expect(parse(utf16le(XML, true))).toEqual({ a: 'é' });
    expect(parse(utf16be(XML, true))).toEqual({ a: 'é' });
    expect(parse(utf16le(XML, false))).toEqual({ a: 'é' });
    expect(parse(utf16be(XML, false))).toEqual({ a: 'é' });
    const latin1 = Buffer.concat([
      Buffer.from('<?xml version="1.0" encoding="ISO-8859-1"?><plist><string>caf'),
      Buffer.from([0xe9]),
      Buffer.from('</string></plist>'),
    ]);
    expect(parse(latin1)).toBe('café');
    // plutil: "Encountered unknown encoding (BOGUS-ENC)"
    expect(() => parse(Buffer.from('<?xml version="1.0" encoding="BOGUS-ENC"?><plist><true/></plist>'))).toThrow(
      'Encountered unknown encoding (BOGUS-ENC)',
    );
  });

  it('still reads binary plists from bytes', () => {
    const binary = buildBinary({ a: 'b' });
    expect(parse(binary)).toEqual({ a: 'b' });
    expect(parse(binary.buffer as ArrayBuffer)).toEqual({ a: 'b' });
  });

  it('skips a byte order mark and whitespace before the XML declaration', () => {
    expect(parse('\uFEFF' + XML)).toEqual({ a: 'é' });
    expect(parse('  \n' + XML)).toEqual({ a: 'é' });
  });

  it.each([
    ['"a" = "b";', { a: 'b' }],
    ['/* Localizable.strings */\n"a" = "b";', { a: 'b' }],
    ['// comment\n{ a = b; }', { a: 'b' }],
    ['/* comment */ ( 1, 2 )', ['1', '2']],
    ['abc', 'abc'],
    ['"abc"', 'abc'],
    ['  \n', {}],
  ])('reads OpenStep that does not start with { or (: %j', (input, expected) => {
    expect(parse(input)).toEqual(expected);
  });

  it('falls back to OpenStep when the text is not XML, like <data>', () => {
    expect(parse('<0fbd77>')).toEqual(new Uint8Array([0x0f, 0xbd, 0x77]));
    expect(parse('  <0f bd>')).toEqual(new Uint8Array([0x0f, 0xbd]));
  });

  it('still throws the XML error for broken XML', () => {
    expect(() => parse('<plist><dict></plist>')).toThrow();
    expect(() => parse('')).toThrow();
  });

  it('rejects input that is not text or bytes', () => {
    expect(() => parse(42 as unknown as string)).toThrow(TypeError);
  });
});

describe('XML documents CoreFoundation reads', () => {
  it('reads a document without a <plist> root', () => {
    expect(parse('<dict><key>a</key><true/></dict>')).toEqual({ a: true });
    expect(parse('<?xml version="1.0"?><array><integer>1</integer></array>')).toEqual([1]);
    expect(() => parse('<foo/>')).toThrow('First element should be <plist>');
  });

  it('skips processing instructions in containers', () => {
    expect(parse('<plist><dict><?pi?><key>a</key><true/></dict></plist>')).toEqual({ a: true });
    expect(parse('<plist><array><?p?><true/></array></plist>')).toEqual([true]);
    expect(parse('<plist><?p?><true/></plist>')).toBe(true);
  });

  it('reads all the text and CDATA of a <key>', () => {
    // plutil: { "abc" => true }
    expect(parse('<plist><dict><key>a<![CDATA[b]]>c</key><true/></dict></plist>')).toEqual({ abc: true });
    // the text of a comment used to become the key
    expect(parse('<plist><dict><key><!--c-->ab</key><true/></dict></plist>')).toEqual({ ab: true });
  });

  it('checks the whole key for __proto__, not only its first part', () => {
    expect(() => parse('<plist><dict><key>__pro<![CDATA[to__]]></key><true/></dict></plist>')).toThrow(
      '__proto__ keys can lead to prototype pollution',
    );
  });

  it('never reads the text of a comment as an <integer>', () => {
    // this used to return 5
    expect(parse('<plist><integer><!--5-->1</integer></plist>')).toBe(1);
  });
});

describe('<date> like CoreFoundation', () => {
  // seconds since 2001-01-01 from `plutil -convert binary1`
  const EPOCH_2001 = 978307200000;
  it.each([
    ['2020-01-02T03:04:05Z', 599627045],
    ['12020-01-02T03:04:05Z', 316169147045],
    ['10000-01-01T00:00:00Z', 252423993600],
    ['202-01-02T03:04:05Z', -56770923355],
    ['0000-01-01T00:00:00Z', -63145526400],
    ['-0001-01-01T00:00:00Z', -63177062400],
    ['-0004-02-29T00:00:00Z', -63266659200],
    ['0099-06-01T00:00:00Z', -60008256000],
    ['1582-10-10T00:00:00Z', -13198032000],
    // out-of-range fields roll over, like a leap second
    ['2016-12-31T23:59:60Z', 504921600],
    ['2020-13-01T00:00:00Z', 631152000],
    ['2020-01-00T00:00:00Z', 599443200],
    ['2020-01-32T25:61:99Z', 602301759],
  ])('reads %s like plutil', (text, seconds) => {
    expect((parse(`<plist><date>${text}</date></plist>`) as Date).getTime()).toBe(seconds * 1000 + EPOCH_2001);
  });

  it('still reads the forms plist.js has always read', () => {
    expect((parse('<plist><date> 2020-01-02T03:04:05Z </date></plist>') as Date).toISOString()).toBe('2020-01-02T03:04:05.000Z');
    expect((parse('<plist><date>2020-01-02T03:04:05.123Z</date></plist>') as Date).toISOString()).toBe('2020-01-02T03:04:05.123Z');
    expect((parse('<plist><date>+010000-01-01T00:00:00Z</date></plist>') as Date).getUTCFullYear()).toBe(10000);
  });

  it.each(['2020-01-02', '2020-01-02T03:04:05', '2020-1-02T03:04:05Z', `${'9'.repeat(100000)}-01-01T00:00:00Z`])(
    'rejects %s',
    text => {
      expect(() => parse(`<plist><date>${text.slice(0, 100000)}</date></plist>`)).toThrow('Invalid plist date');
    },
  );
});

describe.each([
  ['node', build],
  ['browser', buildBrowser],
] as const)('%s build() output CoreFoundation reads', (_, build) => {
  it('writes empty data as <data></data>, not <data/>', () => {
    // plutil: "Encountered empty <data>" for <data/>
    expect(build(new Uint8Array(0))).toContain('<data></data>');
    expect(build({ a: new Uint8Array(0) }, { pretty: false })).toContain('<key>a</key><data></data>');
    // other empty elements keep their form
    expect(build({ a: '' }, { pretty: false })).toContain('<string/>');
  });

  it('writes years like CoreFoundation (%04d)', () => {
    expect(build(new Date('+010000-01-01T00:00:00Z'))).toContain('<date>10000-01-01T00:00:00Z</date>');
    expect(build(new Date('0099-06-01T00:00:00Z'))).toContain('<date>0099-06-01T00:00:00Z</date>');
    expect(build(new Date('-000100-01-01T00:00:00Z'))).toContain('<date>-100-01-01T00:00:00Z</date>');
    expect(build(new Date('2020-01-02T03:04:05.678Z'), { dateMilliseconds: true })).toContain(
      '<date>2020-01-02T03:04:05.678Z</date>',
    );
    for (const iso of ['+010000-01-01T00:00:00Z', '-000100-01-01T00:00:00Z', '0099-06-01T00:00:00Z']) {
      expect(parse(build(new Date(iso)))).toEqual(new Date(iso));
    }
  });
});
