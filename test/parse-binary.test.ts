import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { build, parseBinary, parse, buildBinary } from '../src/index.js';
import type { PlistValue } from '../src/index.js';

describe('parseBinary', () => {
	/* CVE-2022-22912: the XML parser guards __proto__ keys; the binary parser must too. */
	it('should throw if a dict key is __proto__', () => {
		// JSON.parse creates a real own "__proto__" property, unlike an object literal.
		const evil = JSON.parse('{"__proto__": {"polluted": true}}') as PlistValue;
		const buf = buildBinary(evil);
		expect(() => parseBinary(buf)).toThrow(/__proto__/);
	});

	it('should throw for a __proto__ key that was read as a value first', () => {
		// An array of the string "__proto__" and a dict that uses the same
		// string object as its key, with 1-byte offsets and refs
		const rawBplist = (str: number[]) => {
			const objects = [[0xa2, 1, 2], str, [0xd1, 1, 3], [0x09]];
			const bytes = [...'bplist00'].map((c) => c.charCodeAt(0));
			const offsets: number[] = [];
			for (const obj of objects) {
				offsets.push(bytes.length);
				bytes.push(...obj);
			}
			const offsetTableOffset = bytes.length;
			bytes.push(...offsets);
			const u64 = (n: number) => [0, 0, 0, 0, 0, 0, 0, n];
			bytes.push(0, 0, 0, 0, 0, 0, 1, 1, ...u64(objects.length), ...u64(0), ...u64(offsetTableOffset));
			return new Uint8Array(bytes);
		};
		const ascii = [0x59, ...[...'__proto__'].map((c) => c.charCodeAt(0))];
		const utf16 = [0x69, ...[...'__proto__'].flatMap((c) => [0, c.charCodeAt(0)])];
		for (const str of [ascii, utf16]) {
			expect(() => parseBinary(rawBplist(str))).toThrow(/__proto__/);
		}
		// The same file with an ordinary key still parses
		const ok = [0x53, ...[...'key'].map((c) => c.charCodeAt(0))];
		expect(parseBinary(rawBplist(ok))).toEqual(['key', { key: true }]);
	});

	it('should parse booleans', () => {
		const plist = buildBinary([true, false]);
		expect(parseBinary(plist)).toEqual([true, false]);
	});

	it('should parse small integers', () => {
		const plist = buildBinary([0, 42, 255]);
		expect(parseBinary(plist)).toEqual([0, 42, 255]);
	});

	it('should parse large integers', () => {
		const plist = buildBinary([100000, 1000000000]);
		expect(parseBinary(plist)).toEqual([100000, 1000000000]);
	});

	it('should parse 16-byte integers', () => {
		// Python: plistlib.dumps([2**64 - 1, -1, 2**40], fmt=plistlib.FMT_BINARY)
		const hex =
			'62706c6973743030a3010203140000000000000000ffffffffffffffff13ffffffffffffffff1300000100000000' +
			'00080c1d26000000000000010100000000000000040000000000000000000000000000002f';
		const plist = Uint8Array.from(hex.match(/../g)!, (b) => parseInt(b, 16));
		expect(parseBinary(plist)).toEqual([2n ** 64n - 1n, -1, 2 ** 40]);
		expect(parseBinary(plist, { bigint: false })).toEqual([2 ** 64 - 1, -1, 2 ** 40]);
	});

	it('should parse float64 reals', () => {
		const plist = buildBinary(3.141592653589793);
		expect(parseBinary(plist)).toBeCloseTo(3.141592653589793, 10);
	});

	it('should parse ASCII strings', () => {
		const plist = buildBinary('Hello, World!');
		expect(parseBinary(plist)).toBe('Hello, World!');
	});

	it('should parse UTF-16 strings', () => {
		const plist = buildBinary('Héllo');
		expect(parseBinary(plist)).toBe('Héllo');
	});

	it('should parse data blobs', () => {
		const blob = new Uint8Array([0xde, 0xad, 0xbe, 0xef]);
		const plist = buildBinary(blob);
		const result = parseBinary(plist) as Uint8Array;
		expect(result).toBeInstanceOf(Uint8Array);
		expect([...result]).toEqual([0xde, 0xad, 0xbe, 0xef]);
	});

	it('should parse dates', () => {
		const date = new Date('2020-01-01T00:00:00.000Z');
		const plist = buildBinary(date);
		const result = parseBinary(plist) as Date;
		expect(result).toBeInstanceOf(Date);
		expect(result.toISOString()).toBe('2020-01-01T00:00:00.000Z');
	});

	it('should parse arrays including nested', () => {
		const plist = buildBinary([1, [2, 3]]);
		expect(parseBinary(plist)).toEqual([1, [2, 3]]);
	});

	it('should parse dicts including nested', () => {
		const plist = buildBinary({ a: { b: 42 } });
		expect(parseBinary(plist)).toEqual({ a: { b: 42 } });
	});

	it('should parse a realistic nested structure', () => {
		const obj = {
			name: 'Test',
			version: 1,
			enabled: true,
			tags: ['a', 'b'],
			nested: { x: false },
		};
		const plist = buildBinary(obj);
		expect(parseBinary(plist)).toEqual(obj);
	});

	it('should be callable via parse() with Uint8Array', () => {
		const plist = buildBinary('hello');
		expect(parse(plist)).toBe('hello');
	});

	it('should be callable via parse() with ArrayBuffer', () => {
		const plist = buildBinary(99);
		expect(parse(plist.buffer)).toBe(99);
	});

	it('should parse null', () => {
		const plist = buildBinary([null, 'test']);
		expect(parseBinary(plist)).toEqual([null, 'test']);
	});
});

describe('buildBinary roundtrip', () => {
	it('should roundtrip strings', () => {
		expect(parseBinary(buildBinary('hello'))).toBe('hello');
	});

	it('should roundtrip unicode strings', () => {
		expect(parseBinary(buildBinary('héllo wörld'))).toBe('héllo wörld');
	});

	it('should roundtrip integers', () => {
		for (const n of [0, 1, 127, 255, 256, 65535, 65536, 1000000]) {
			expect(parseBinary(buildBinary(n))).toBe(n);
		}
	});

	it('should write integers beyond 32 bits as ints, not reals', () => {
		for (const n of [2 ** 32, 2 ** 40, -1, -(2 ** 31) - 1, -(2 ** 40), Number.MAX_SAFE_INTEGER, -(2 ** 63)]) {
			const plist = buildBinary(n);
			// the top object is the first one, right after the 8-byte header
			expect(plist[8]).toBe(0x13);
			expect(parseBinary(plist)).toBe(Number.isSafeInteger(n) ? n : BigInt(n));
			expect(parseBinary(plist, { bigint: false })).toBe(n);
		}
	});

	it('should write bigints without losing precision', () => {
		const bytes = (value: bigint) => [...buildBinary(value as unknown as PlistValue).subarray(8, 25)];
		expect(bytes(9007199254740993n).slice(0, 9)).toEqual([0x13, 0, 0x20, 0, 0, 0, 0, 0, 1]);
		expect(bytes(-9007199254740993n).slice(0, 9)).toEqual([0x13, 0xff, 0xdf, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);
		// values from 2^63 up need the 16-byte int, as CoreFoundation and plistlib write them
		expect(bytes(2n ** 64n - 1n)).toEqual([0x14, 0, 0, 0, 0, 0, 0, 0, 0, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);
		expect(() => buildBinary((2n ** 64n) as unknown as PlistValue)).toThrow(RangeError);
		expect(() => buildBinary((-(2n ** 63n) - 1n) as unknown as PlistValue)).toThrow(RangeError);
	});

	it('should roundtrip floats', () => {
		expect(parseBinary(buildBinary(3.14))).toBeCloseTo(3.14, 10);
	});

	it('should roundtrip booleans', () => {
		expect(parseBinary(buildBinary(true))).toBe(true);
		expect(parseBinary(buildBinary(false))).toBe(false);
	});

	it('should roundtrip null', () => {
		expect(parseBinary(buildBinary(null))).toBe(null);
	});

	it('should roundtrip every millisecond of a date', () => {
		for (const start of ['1966-04-01T12:00:00Z', '1983-12-27T12:00:00Z', '2023-06-15T12:30:00Z']) {
			const dates = Array.from({ length: 1000 }, (_, ms) => new Date(Date.parse(start) + ms));
			expect(parseBinary(buildBinary(dates))).toEqual(dates);
		}
	});

	it('should roundtrip dates', () => {
		const d = new Date('2023-06-15T12:30:00.000Z');
		const result = parseBinary(buildBinary(d)) as Date;
		expect(result.toISOString()).toBe(d.toISOString());
	});

	it('should roundtrip data blobs', () => {
		const data = new Uint8Array([1, 2, 3, 4, 5]);
		const result = parseBinary(buildBinary(data)) as Uint8Array;
		expect([...result]).toEqual([1, 2, 3, 4, 5]);
	});

	it.each([
		['Uint8ClampedArray', new Uint8ClampedArray([1, 2, 255])],
		['Int8Array', new Int8Array([-1, 2])],
		['Uint16Array', new Uint16Array([0x4142, 0x4344])],
		['Int16Array', new Int16Array([-1, 256])],
		['Uint32Array', new Uint32Array([0x01020304])],
		['DataView', new DataView(Uint8Array.from([9, 8, 7, 6]).buffer)],
	])(
		'should write %s as binary data like build(), not as a dict',
		(_name, view) => {
			const expected = [
				...new Uint8Array(view.buffer, view.byteOffset, view.byteLength),
			];
			const result = parseBinary(
				buildBinary(view as unknown as PlistValue),
			) as Uint8Array;
			expect(result).toBeInstanceOf(Uint8Array);
			expect([...result]).toEqual(expected);
		},
	);

	it('should roundtrip complex objects', () => {
		const obj = {
			name: 'Test',
			count: 42,
			enabled: true,
			tags: ['a', 'b', 'c'],
			nested: { x: 1, y: 2 },
			empty_array: [] as PlistValue[],
		};
		expect(parseBinary(buildBinary(obj))).toEqual(obj);
	});

	it.each([
		['undefined', undefined],
		['a function', () => {}],
		['a symbol', Symbol('skipped')],
	])('should skip %s in dicts and arrays like build()', (_name, skipped) => {
		const input = {
			skipped,
			name: 'Test',
			list: [skipped, 'a', skipped, { b: skipped }],
			last: skipped,
		} as unknown as PlistValue;
		const expected = { name: 'Test', list: ['a', {}] };
		const binary = buildBinary(input);
		// the skipped keys leave no unused objects behind
		expect(binary).toEqual(buildBinary(expected));
		expect(parseBinary(binary)).toEqual(expected);
		expect(parse(build(input))).toEqual(expected);
	});

	it('should skip array holes like build()', () => {
		// eslint-disable-next-line no-sparse-arrays
		const input = [1, , 3] as PlistValue;
		expect(parseBinary(buildBinary(input))).toEqual([1, 3]);
		expect(parse(build(input))).toEqual([1, 3]);
	});

	it('should write a UID when the other keys of a CF$UID dictionary are skipped', () => {
		const binary = buildBinary({ 'CF$UID': 5, extra: undefined } as unknown as PlistValue);
		expect(binary).toEqual(buildBinary({ 'CF$UID': 5 }));
	});

	it('should still throw for undefined as the root', () => {
		expect(() => buildBinary(undefined as unknown as PlistValue)).toThrow(TypeError);
	});

	it('should write a { UID } object as a normal dict', () => {
		for (const obj of [{ UID: 123 }, { UID: 2 ** 32 }, { UID: -1 }]) {
			const binary = buildBinary(obj);
			expect(binary[8]).toBe(0xd1); // a one-entry dict, not a UID
			expect(parseBinary(binary)).toEqual(obj);
		}
	});

	it('should roundtrip a UID at UINT32_MAX', () => {
		expect(parseBinary(buildBinary({ 'CF$UID': 0xffffffff }))).toEqual({ 'CF$UID': 0xffffffff });
	});

	it('should parse binary UIDs as CF$UID dictionaries', () => {
		const obj = { 'CF$UID': 123 };
		const binary = buildBinary(obj);
		expect(binary[8]).toBe(0x80); // written as a UID object, not a dict
		expect(parseBinary(binary)).toEqual({ 'CF$UID': 123 });
		expect(parse(binary)).toEqual({ 'CF$UID': 123 });
	});

	it('should serialize single-key CF$UID dictionaries as binary UIDs', () => {
		const input = [
			{ 'CF$UID': 0 },
			{ 'CF$UID': 255 },
			{ 'CF$UID': 256 },
			{ plain: 1, uid: { 'CF$UID': 65536 } },
			{ 'CF$UID': 0xffffffffn },
		] as unknown as PlistValue;

		const binary = buildBinary(input);
		expect(parseBinary(binary)).toEqual([
			{ 'CF$UID': 0 },
			{ 'CF$UID': 255 },
			{ 'CF$UID': 256 },
			{ plain: 1, uid: { 'CF$UID': 65536 } },
			{ 'CF$UID': 0xffffffff },
		]);
		// Each is written as a real UID object (marker 0x8n, the root object
		// starts at offset 8), not a dict (0xDn)
		expect(buildBinary({ 'CF$UID': 0 })[8]).toBe(0x80);
		expect(buildBinary({ 'CF$UID': 256 })[8]).toBe(0x81);
		expect(buildBinary({ 'CF$UID': 0xffffffff })[8]).toBe(0x83);
	});

	it('should preserve invalid or multi-key CF$UID dictionaries', () => {
		const input = [
			{ 'CF$UID': -1 },
			{ 'CF$UID': 1.5 },
			{ 'CF$UID': 0x100000000 },
			{ 'CF$UID': '42' },
			{ 'CF$UID': 7, other: 1 },
		];
		expect(parseBinary(buildBinary(input))).toEqual(input);
	});

	it('should deduplicate strings', () => {
		const obj = { a: 'shared', b: 'shared', c: 'shared' };
		const binary = buildBinary(obj);
		// Should parse correctly even with deduplication
		expect(parseBinary(binary)).toEqual(obj);
	});

	it('should size object refs to fit the object count', () => {
		// an array of n - 1 different strings is n objects
		const refSize = (n: number) => {
			const plist = buildBinary(Array.from({ length: n - 1 }, (_, i) => `item ${i}`));
			return plist[plist.length - 32 + 7];
		};
		expect(refSize(255)).toBe(1);
		expect(refSize(256)).toBe(2);
		expect(refSize(65535)).toBe(2);
		expect(refSize(65536)).toBe(4);
	});

	it('should roundtrip more than 65536 objects', () => {
		const arr = Array.from({ length: 70000 }, (_, i) => `item ${i}`);
		expect(parseBinary(buildBinary(arr))).toEqual(arr);
	});
});

describe('fixture files', () => {
	it('should parse Info.bplist', () => {
		const data = new Uint8Array(readFileSync(new URL('./fixtures/Info.bplist', import.meta.url)));
		const result = parseBinary(data) as Record<string, PlistValue>;
		expect(result.CFBundleName).toBe('TestApp');
		expect(result.CFBundleVersion).toBe('1.0');
		expect(result.CFBundleIdentifier).toBe('com.example.testapp');
		expect(result.LSRequiresIPhoneOS).toBe(true);
		expect(result.UISupportedInterfaceOrientations).toEqual([
			'UIInterfaceOrientationPortrait',
			'UIInterfaceOrientationLandscapeLeft',
		]);
	});

	it('should parse nested.bplist', () => {
		const data = new Uint8Array(readFileSync(new URL('./fixtures/nested.bplist', import.meta.url)));
		const result = parseBinary(data) as Record<string, PlistValue>;
		const level1 = result.level1 as Record<string, PlistValue>;
		const level2 = level1.level2 as Record<string, PlistValue>;
		expect(level2.level3).toEqual(['deep', 'values']);
		expect(level2.number).toBe(42);
		const arrayOfDicts = level1.array_of_dicts as Record<string, PlistValue>[];
		expect(arrayOfDicts[0].name).toBe('first');
		expect(arrayOfDicts[1].value).toBe(2);
		expect(result.top_array).toEqual([1, 2, [3, 4, [5]]]);
	});

	it('should parse types.bplist', () => {
		const data = new Uint8Array(readFileSync(new URL('./fixtures/types.bplist', import.meta.url)));
		const result = parseBinary(data) as Record<string, PlistValue>;
		expect(result.string).toBe('hello world');
		expect(result.unicode).toBe('héllo wörld');
		expect(result.integer).toBe(42);
		expect(result.negative).toBe(-7);
		expect(result.big_int).toBe(1000000000);
		expect(result.float).toBeCloseTo(3.141592653589793, 10);
		expect(result.true).toBe(true);
		expect(result.false).toBe(false);
		expect(result.date).toBeInstanceOf(Date);
		expect((result.date as Date).toISOString()).toBe('2020-01-01T00:00:00.000Z');
		expect(result.data).toBeInstanceOf(Uint8Array);
		expect([...(result.data as Uint8Array)]).toEqual([0xde, 0xad, 0xbe, 0xef]);
		expect(result.array).toEqual([1, 'two', true]);
		expect(result.dict).toEqual({ nested_key: 'nested_value' });
	});

	describe('malicious input', () => {
		// Build a bplist with 1-byte offsets/refs from raw object bytes
		function rawBplist(objects: number[][], topObject = 0): Uint8Array {
			const bytes: number[] = [...'bplist00'].map((c) => c.charCodeAt(0));
			const offsets: number[] = [];
			for (const obj of objects) {
				offsets.push(bytes.length);
				bytes.push(...obj);
			}
			const offsetTableOffset = bytes.length;
			bytes.push(...offsets);
			const u64 = (n: number) => [0, 0, 0, 0, 0, 0, 0, n];
			bytes.push(0, 0, 0, 0, 0, 0, 1, 1, ...u64(objects.length), ...u64(topObject), ...u64(offsetTableOffset));
			return new Uint8Array(bytes);
		}

		it('should not expand exponentially on shared references', () => {
			// Object i is a 2-element array referencing object i+1 twice
			const n = 40;
			const objects: number[][] = [];
			for (let i = 0; i < n - 1; i++) objects.push([0xa2, i + 1, i + 1]);
			objects.push([0x00]);
			const start = Date.now();
			let result = parseBinary(rawBplist(objects)) as PlistValue[];
			expect(Date.now() - start).toBeLessThan(1000);
			for (let i = 0; i < n - 1; i++) {
				expect(result).toHaveLength(2);
				expect(result[0]).toBe(result[1]);
				result = result[0] as PlistValue[];
			}
			expect(result).toBeNull();
		});

		// Like rawBplist, but with an explicit offset table (2-byte,
		// body-relative offsets), so several objects may share or overlap bytes
		function rawBplistWithOffsets(body: number[], offsets: number[], topObject: number): Uint8Array {
			const bytes: number[] = [...'bplist00'].map((c) => c.charCodeAt(0));
			bytes.push(...body);
			const offsetTableOffset = bytes.length;
			for (const o of offsets) bytes.push((o + 8) >> 8, (o + 8) & 0xff);
			const u64 = (n: number) => [0, 0, 0, 0, 0, 0, n >> 8, n & 0xff];
			bytes.push(0, 0, 0, 0, 0, 0, 2, 1, ...u64(offsets.length), ...u64(topObject), ...u64(offsetTableOffset));
			return new Uint8Array(bytes);
		}

		it('should parse objects aliased to one offset only once', () => {
			// Indices 1..200 all point at one 200-element array of nulls, and
			// the top array references each of them
			const n = 200;
			const body = [0x00, 0xaf, 0x10, n, ...new Array(n).fill(0)];
			const topOffset = body.length;
			body.push(0xaf, 0x10, n);
			for (let i = 1; i <= n; i++) body.push(i);
			const offsets = [0, ...new Array(n).fill(1), topOffset];
			const result = parseBinary(rawBplistWithOffsets(body, offsets, n + 1)) as PlistValue[][];
			expect(result).toHaveLength(n);
			expect(result[0]).toHaveLength(n);
			expect(result[0][0]).toBeNull();
			for (const item of result) expect(item).toBe(result[0]);
		});

		it('should reject overlapping objects at distinct offsets', () => {
			// 200 bytes of 0x5d: every offset reads as a 13-char string made of
			// the following bytes, so 180 strings share ~190 payload bytes
			const n = 180;
			const body = new Array(200).fill(0x5d);
			const topOffset = body.length;
			body.push(0xaf, 0x10, n);
			for (let i = 0; i < n; i++) body.push(i);
			const offsets = [...Array.from({ length: n }, (_, i) => i), topOffset];
			expect(() => parseBinary(rawBplistWithOffsets(body, offsets, n))).toThrow(/overlapping/);
		});

		it('should reject objects extending past the object area', () => {
			expect(() => parseBinary(rawBplist([[0xa5, 0]]))).toThrow(/past object area/);
			expect(() => parseBinary(rawBplist([[0x55, 0x61]]))).toThrow(/past object area/);
			expect(() => parseBinary(rawBplist([[0x45, 0x61]]))).toThrow(/past object area/);
			expect(() => parseBinary(rawBplist([[0xaf, 0x13, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]]))).toThrow(/past object area/);
		});

		it('rejects binary UID values above UINT32_MAX', () => {
			expect(() => parseBinary(rawBplist([[0x84, 1, 0, 0, 0, 0]]))).toThrow(/exceeds 32 bits/);
		});

		it('accepts a UID at UINT32_MAX with zero padding', () => {
			expect(parseBinary(rawBplist([[0x84, 0, 0xff, 0xff, 0xff, 0xff]])))
				.toEqual({ 'CF$UID': 0xffffffff });
		});

		it.each([0x22, 0x23])('rejects a truncated binary real with marker %i', marker => {
			expect(() => parseBinary(rawBplist([[marker, 0, 0]]))).toThrow(/past object area/);
		});

		it.each([0x10, 0x11, 0x12, 0x13, 0x14])('rejects a truncated binary int with marker %i', marker => {
			const payload = new Array((1 << (marker & 0xf)) - 1).fill(0);
			expect(() => parseBinary(rawBplist([[marker, ...payload]]))).toThrow(/past object area/);
			expect(parseBinary(rawBplist([[marker, ...payload, 7]]))).toBe(7);
		});

		it('rejects a truncated binary date', () => {
			expect(() => parseBinary(rawBplist([[0x33, 0, 0, 0, 0, 0, 0, 0]]))).toThrow(/past object area/);
			expect(parseBinary(rawBplist([[0x33, 0, 0, 0, 0, 0, 0, 0, 0]]))).toEqual(new Date('2001-01-01T00:00:00Z'));
		});

		it('should reject circular references', () => {
			expect(() => parseBinary(rawBplist([[0xa1, 0]]))).toThrow(/circular/);
			expect(() => parseBinary(rawBplist([[0xa1, 1], [0xa1, 0]]))).toThrow(/circular/);
		});

		it('should reject out-of-range object refs', () => {
			expect(() => parseBinary(rawBplist([[0xa1, 5]]))).toThrow(/out of range/);
		});

		it('should reject an out-of-range top object', () => {
			expect(() => parseBinary(rawBplist([[0x00]], 3))).toThrow(/bad trailer/);
		});

		it('should reject truncated input', () => {
			expect(() => parseBinary(new TextEncoder().encode('bplist00'))).toThrow(/too short/);
		});
	});
});

// Files Apple's CoreFoundation reads, built byte by byte. Each comment gives
// what macOS 27 `plutil -convert json -r -o - f` (or `plutil -p f` for
// values JSON can't hold) prints for the file, or `plutil -lint` if it fails.
describe('CoreFoundation compatibility', () => {
	const fromHex = (hex: string) => Uint8Array.from(hex.match(/../g)!, (b) => parseInt(b, 16));

	describe('duplicate dict keys keep the first value', () => {
		it('when both keys are the same object', () => {
			// {A: 1, A: 2} with one shared key ref; plutil: {"A":1}
			const plist = fromHex(
				'62706c6973743030d201010203514110011002080d0f1100000000000001010000000000000004000000000000000000' +
				'00000000000013',
			);
			expect(parseBinary(plist)).toEqual({ A: 1 });
		});

		it('when the keys are separate equal strings', () => {
			// {A: 1, A: 2} with two "A" key objects; plutil: {"A":1}
			const plist = fromHex(
				'62706c6973743030d2010203045141514110011002080d0f111300000000000001010000000000000005000000000000' +
				'00000000000000000015',
			);
			expect(parseBinary(plist)).toEqual({ A: 1 });
		});

		it('when one key is ASCII and the other UTF-16', () => {
			// {A: 1, A: 2}, the second "A" as UTF-16; plutil: {"A":1}
			const plist = fromHex(
				'62706c6973743030d201020304514161004110011002080d0f1214000000000000010100000000000000050000000000' +
				'0000000000000000000016',
			);
			expect(parseBinary(plist)).toEqual({ A: 1 });
		});

		it('and keep the key order and other keys', () => {
			// {A: 1, B: 2, A: 3}; plutil: {"A":1,"B":2}
			const plist = fromHex(
				'62706c6973743030d301020103040551415142100110021003080f111315170000000000000101000000000000000600' +
				'000000000000000000000000000019',
			);
			const result = parseBinary(plist);
			expect(result).toEqual({ A: 1, B: 2 });
			expect(Object.keys(result as object)).toEqual(['A', 'B']);
		});

		it('and only pass the first value to operations.set()', () => {
			const plist = fromHex(
				'62706c6973743030d201010203514110011002080d0f1100000000000001010000000000000004000000000000000000' +
				'00000000000013',
			);
			const calls: unknown[] = [];
			const result = parseBinary(plist, {
				operations: { set: (target, key, value) => { calls.push([key, value]); target[key] = value; } },
			});
			expect(result).toEqual({ A: 1 });
			expect(calls).toEqual([['A', 1]]);
		});

		it('but still parse and reject an invalid later value', () => {
			// {A: 1, A: <array containing the dict>}; plutil -lint: fails
			const plist = fromHex(
				'62706c6973743030d20101020351411001a100080d0f1100000000000001010000000000000004000000000000000000' +
				'00000000000013',
			);
			expect(() => parseBinary(plist)).toThrow(/circular/);
		});
	});

	describe('16-byte ints are unsigned and only the low 8 bytes count', () => {
		it.each([
			// plutil -p: 18446744073709551615
			['ffffffffffffffffffffffffffffffff', 2n ** 64n - 1n],
			// plutil -p: 0
			['00000000000000010000000000000000', 0],
			// plutil -p: 5
			['80000000000000000000000000000005', 5],
			// plutil -p: 9223372036854775808 (as written by CoreFoundation, plistlib and buildBinary())
			['00000000000000008000000000000000', 2n ** 63n],
		])('14 %s', (int, expected) => {
			const plist = fromHex(
				`62706c697374303014${int}080000000000000101000000000000000100000000000000000000000000000019`,
			);
			expect(parseBinary(plist)).toBe(expected);
		});

		it('still round-trips 2^63 up to 2^64 - 1', () => {
			// plutil -convert json -r reads this buildBinary() output as the same values
			const values = [2n ** 63n, 2n ** 63n + 1n, 2n ** 64n - 1n, -(2n ** 63n), -1];
			const plist = buildBinary(values);
			expect([...plist.subarray(0, 8)].map((c) => String.fromCharCode(c)).join('')).toBe('bplist00');
			expect(parseBinary(plist)).toEqual(values);
		});
	});

	describe('header', () => {
		// ["A"] behind a header from `bplist0` plus `version`
		const withVersion = (version: string) => fromHex(
			`62706c69737430${version}a1015141080a000000000000010100000000000000020000000000000000000000000000000c`,
		);

		// plutil: ["A"] for each
		it.each(['30', '31', '58', '00', 'ff'])('accepts bplist0 followed by 0x%s', (version) => {
			expect(parseBinary(withVersion(version))).toEqual(['A']);
			expect(parse(withVersion(version))).toEqual(['A']);
		});

		it('still rejects bplist1x', () => {
			// bplist10; plutil -lint: fails
			const plist = withVersion('30');
			plist[6] = 0x31;
			expect(() => parseBinary(plist)).toThrow(/bad magic/);
		});
	});

	describe('trailer int sizes other than 1, 2, 4 and 8', () => {
		it('accepts a 3-byte object ref size', () => {
			// plutil: ["A"]
			const plist = fromHex(
				'62706c6973743030a10000015141080c000000000000010300000000000000020000000000000000000000000000000e',
			);
			expect(parseBinary(plist)).toEqual(['A']);
		});

		it('accepts a 3-byte offset size', () => {
			// plutil: ["A"]
			const plist = fromHex(
				'62706c6973743030a101514100000800000a000000000000030100000000000000020000000000000000000000000000' +
				'000c',
			);
			expect(parseBinary(plist)).toEqual(['A']);
		});

		it('reads only the low 8 bytes of a 9-byte object ref', () => {
			// The ref is ff 00..01; plutil: ["A"]
			const plist = fromHex(
				'62706c6973743030a1ff0000000000000001514108120000000000000109000000000000000200000000000000000000' +
				'000000000014',
			);
			expect(parseBinary(plist)).toEqual(['A']);
		});

		it('reads only the low 8 bytes of a 9-byte offset', () => {
			// The offsets are ff 00..08 and ff 00..0a; plutil: ["A"]
			const plist = fromHex(
				'62706c6973743030a1015141ff0000000000000008ff000000000000000a000000000000090100000000000000020000' +
				'000000000000000000000000000c',
			);
			expect(parseBinary(plist)).toEqual(['A']);
		});

		it('still rejects a size of 0', () => {
			// plutil -lint: fails
			const plist = fromHex(
				'62706c6973743030a1015141080a000000000000000100000000000000020000000000000000000000000000000c',
			);
			expect(() => parseBinary(plist)).toThrow(/bad trailer int size/);
		});
	});

	describe('lengths wider than 8 bytes', () => {
		it('reads a 16-byte array count from its low 8 bytes', () => {
			// Count ff 00..01; plutil: ["A"]
			const plist = fromHex(
				'62706c6973743030af14ff000000000000000000000000000001015141081b0000000000000101000000000000000200' +
				'00000000000000000000000000001d',
			);
			expect(parseBinary(plist)).toEqual(['A']);
		});

		it('reads a 16-byte string length', () => {
			// plutil -p: "A"
			const plist = fromHex(
				'62706c69737430305f140000000000000000000000000000000141080000000000000101000000000000000100000000' +
				'00000000000000000000001b',
			);
			expect(parseBinary(plist)).toBe('A');
		});

		it('reads a 16-byte data length', () => {
			// plutil -p: {length = 2, bytes = 0xdead}
			const plist = fromHex(
				'62706c69737430304f1400000000000000000000000000000002dead0800000000000001010000000000000001000000' +
				'0000000000000000000000001c',
			);
			expect([...(parseBinary(plist) as Uint8Array)]).toEqual([0xde, 0xad]);
		});

		it('reads a 16-byte dict count', () => {
			// plutil: {"A":7}
			const plist = fromHex(
				'62706c6973743030df1400000000000000000000000000000001010251411007081c1e00000000000001010000000000' +
				'00000300000000000000000000000000000020',
			);
			expect(parseBinary(plist)).toEqual({ A: 7 });
		});

		// An array of one "A" whose count is a `width`-byte int, 2-byte offsets
		function arrayWithCountWidth(width: number): Uint8Array {
			const count = new Array(width).fill(0);
			count[width - 1] = 1;
			const body = [0xaf, 0x10 | Math.log2(width), ...count, 1, 0x51, 0x41];
			const tableOffset = 8 + body.length;
			const u16 = (n: number) => [n >> 8, n & 0xff];
			return new Uint8Array([
				...[...'bplist00'].map((c) => c.charCodeAt(0)), ...body, ...u16(8), ...u16(tableOffset - 2),
				0, 0, 0, 0, 0, 0, 2, 1, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...u16(tableOffset),
			]);
		}

		it.each([32, 64, 128])('reads a %i-byte array count', (width) => {
			// plutil: ["A"] for each
			expect(parseBinary(arrayWithCountWidth(width))).toEqual(['A']);
		});

		it('rejects a 256-byte or wider length', () => {
			// plutil: [] (CoreFoundation keeps the width in 8 bits, so 256
			// wraps to 0 and the count reads as 0); not emulated
			expect(() => parseBinary(arrayWithCountWidth(256))).toThrow(/Unsupported int size: 256/);
		});

		it('rejects a length int extending past the object area', () => {
			// An array whose 128-byte count has only 64 bytes before the offset
			// table; plutil -lint: fails
			const plist = fromHex(
				'62706c6973743030af170000000000000000000000000000000000000000000000000000000000000000000000000000' +
				'000000000000000000000000000000000000000000000000000008000000000000010100000000000000010000000000' +
				'000000000000000000004a',
			);
			expect(() => parseBinary(plist)).toThrow(/past object area/);
		});
	});

	describe('UIDs wider than 8 bytes', () => {
		it('reads a 9-byte UID from its low 8 bytes', () => {
			// 01 00..05; plutil -p: <CFKeyedArchiverUID>{value = 5}
			const plist = fromHex(
				'62706c697374303088010000000000000005080000000000000101000000000000000100000000000000000000000000' +
				'000012',
			);
			expect(parseBinary(plist)).toEqual({ 'CF$UID': 5 });
		});

		it('reads a 16-byte UID up to UINT32_MAX', () => {
			// ff 00..00 ffffffff; plutil -p: <CFKeyedArchiverUID>{value = 4294967295}
			const plist = fromHex(
				'62706c69737430308fff0000000000000000000000ffffffff0800000000000001010000000000000001000000000000' +
				'00000000000000000019',
			);
			expect(parseBinary(plist)).toEqual({ 'CF$UID': 0xffffffff });
		});

		it('still rejects a UID whose low 8 bytes exceed 32 bits', () => {
			// 9 bytes, low 8 bytes = 2^32; plutil -lint: fails
			const plist9 = fromHex(
				'62706c697374303088000000000100000000080000000000000101000000000000000100000000000000000000000000' +
				'000012',
			);
			expect(() => parseBinary(plist9)).toThrow(/exceeds 32 bits/);
			// 16 bytes, low 8 bytes = 2^56; plutil -lint: fails
			const plist16 = fromHex(
				'62706c69737430308f000000000000000001000000000000000800000000000001010000000000000001000000000000' +
				'00000000000000000019',
			);
			expect(() => parseBinary(plist16)).toThrow(/exceeds 32 bits/);
		});
	});
});
