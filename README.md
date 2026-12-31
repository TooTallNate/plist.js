# plist.js

Apple property list parser/builder for Node.js and browsers. Supports **XML**, **binary** (bplist00), and **OpenStep** formats.

[![CI](https://github.com/TooTallNate/plist.js/actions/workflows/ci.yml/badge.svg)](https://github.com/TooTallNate/plist.js/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/plist)](https://www.npmjs.com/package/plist)
[![npm bundle size](https://img.shields.io/bundlephobia/minzip/plist)](https://bundlephobia.com/package/plist)

**[Try it in the browser →](https://plist.n8.io/)**

## Features

- **Parse** XML, binary, and OpenStep plists — format is auto-detected
- **Build** XML and binary plists from JavaScript objects
- **TypeScript** — written in TypeScript with full type declarations
- **Browser-optimized** — uses native `DOMParser` in browsers (zero dependencies)
- **Lightweight** — ~4 KB gzipped in the browser

## Install

```bash
npm install plist
```

## Quick Start

```ts
import { parse, build } from 'plist';

// Parse any plist format (auto-detected)
const obj = parse('<plist version="1.0"><string>Hello!</string></plist>');
console.log(obj); // "Hello!"

// Build an XML plist from a JS object
const xml = build({ name: 'My App', version: 42 });
console.log(xml);
```

## Parsing

### XML Plists

```ts
import { readFileSync } from 'node:fs';
import { parse } from 'plist';

const xml = readFileSync('Info.plist', 'utf8');
const obj = parse(xml);
```

### Binary Plists

Binary plists (bplist00) are auto-detected when passed as a `Uint8Array` or `ArrayBuffer`. You can also use `parseBinary()` directly:

```ts
import { readFileSync } from 'node:fs';
import { parse, parseBinary } from 'plist';

// Auto-detected from binary data
const buf = readFileSync('Info.plist');
const obj = parse(new Uint8Array(buf));

// Or use parseBinary() directly
const obj2 = parseBinary(new Uint8Array(buf));
```

Integers that fit in a `number` exactly (up to `Number.MAX_SAFE_INTEGER`, 2^53 - 1) are returned as `number`. Wider 64-bit integers are returned as an exact `bigint`. `build()` and `buildBinary()` write a `bigint` back as an `<integer>`, so wide values round-trip:

```ts
const obj = parse(input);
buildBinary(obj); // 64-bit integers are preserved exactly
```

Pass `{ bigint: false }` to always get a `number`, as in v5. Integers beyond 2^53 are then rounded.

`JSON.stringify()` throws on a `bigint`, so pass [`jsonReplacer`](#jsonreplacer) when converting a parsed plist to JSON.

### OpenStep Plists

The old-style ASCII format (used by `defaults read` on macOS) is auto-detected when the input starts with `{` or `(`:

```ts
import { parse, parseOpenStep } from 'plist';

// Auto-detected
const obj = parse('{ CFBundleName = "My App"; CFBundleVersion = 42; }');

// Or use parseOpenStep() directly
const obj2 = parseOpenStep('( item1, item2, item3 )');
```

## Building

### XML Output

```ts
import { build } from 'plist';

const xml = build({
  CFBundleName: 'My App',
  CFBundleVersion: '1.0',
  LSRequiresIPhoneOS: true,
  UISupportedInterfaceOrientations: [
    'UIInterfaceOrientationPortrait',
    'UIInterfaceOrientationLandscapeLeft',
  ],
});
```

Output:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <dict>
    <key>CFBundleName</key>
    <string>My App</string>
    <key>CFBundleVersion</key>
    <string>1.0</string>
    <key>LSRequiresIPhoneOS</key>
    <true/>
    <key>UISupportedInterfaceOrientations</key>
    <array>
      <string>UIInterfaceOrientationPortrait</string>
      <string>UIInterfaceOrientationLandscapeLeft</string>
    </array>
  </dict>
</plist>
```

### Binary Output

```ts
import { writeFileSync } from 'node:fs';
import { buildBinary } from 'plist';

const data = buildBinary({
  CFBundleName: 'My App',
  CFBundleVersion: '1.0',
});

writeFileSync('Info.plist', data);
```

### Values Without a Plist Type

`build()` and `buildBinary()` skip `undefined`, functions and symbols inside objects (with their key) and arrays. XML plists have no null, so `build()` skips `null` too; `buildBinary()` writes it as a binary null.

## Type Mapping

| Plist Type | JavaScript Type |
|---|---|
| `<string>` | `string` |
| `<integer>` | `number`, or `bigint` outside the safe integer range |
| `<real>` | `number` |
| `<true/>` / `<false/>` | `boolean` |
| `<date>` | `Date` |
| `<data>` | `Uint8Array` |
| `<array>` | `Array` |
| `<dict>` | `Object` |
| UID (binary) | `{ "CF$UID": number }`, the same form CoreFoundation uses for XML, so UIDs round-trip between binary and XML |

## Browser Usage

In bundled applications (Vite, webpack, etc.), just import normally — the browser-optimized build is selected automatically via [conditional exports](https://nodejs.org/api/packages.html#conditional-exports):

```ts
import { parse, build } from 'plist';
```

The browser build uses native `DOMParser` and string-based XML building, so `@xmldom/xmldom` and `xmlbuilder` are not included in the bundle.

**[Try the interactive playground →](https://plist.n8.io/)**

## API

### `parse(input, opts?)`

Parse a plist. Format is auto-detected.

Like CoreFoundation on macOS, a value may be nested in at most 512 arrays and dictionaries. Deeper input throws, in all three formats, so `parseBinary()` and `parseOpenStep()` too.

- **input**: `string | Uint8Array | ArrayBuffer`
- **opts.bigint**: `boolean` (default: `true`) — return integers outside `Number.MIN_SAFE_INTEGER`..`Number.MAX_SAFE_INTEGER` as an exact `bigint`. Safe integers are always `number`. Pass `false` to get every integer as a (possibly rounded) `number`, as in v5. Either way, XML `<integer>` values are validated like CoreFoundation: an optionally signed decimal or `0x` hexadecimal integer with nothing after the digits, in the 64-bit range (`-2^63`..`2^64 - 1`). Anything else throws.
- **opts.operations**: `Partial<ParseOperations>` — override how values are created. See [Parse operations](#parse-operations).
- **returns**: `PlistValue` (`PlistValueWithoutBigInt` with `{ bigint: false }`, `unknown` with `operations`)

### `parseBinary(data, opts?)`

Parse a binary plist (bplist00).

- **data**: `Uint8Array`
- **opts.bigint**: `boolean` (default: `true`) — same as for `parse()`
- **opts.operations**: `Partial<ParseOperations>` — same as for `parse()`
- **returns**: `PlistValue` (`PlistValueWithoutBigInt` with `{ bigint: false }`, `unknown` with `operations`)

### `parseOpenStep(input, opts?)`

Parse an OpenStep/ASCII plist.

- **input**: `string`
- **opts.operations**: `Partial<ParseOperations>` — same as for `parse()`
- **returns**: `PlistValueWithoutBigInt` (OpenStep plists have no integer type; `unknown` with `operations`)

### Parse operations

The parsers create every value they return through a `ParseOperations` object, and never inspect the values they create. All validation happens on the input first. Pass `opts.operations` to override any of its members; the rest fall back to `defaultParseOperations`. Use this to:

- **create values in another realm:** use the intrinsics of a `node:vm` context or iframe, so `instanceof` works there
- **create values in another JavaScript runtime:** return handles to values in a WASM-hosted engine or a remote process (see [`test/examples/quickjs-wasi.ts`](test/examples/quickjs-wasi.ts) for QuickJS)

| Operation | Default |
| --- | --- |
| `fromPrimitive(value)` | `value` (a string, number, bigint, boolean or `null`) |
| `createDate(time)` | `new Date(time)` |
| `createData(bytes)` | `bytes` (for a binary plist, a view onto the input) |
| `createArray()` | `[]` |
| `createDict()` | `{}` |
| `set(target, key, value)` | adds an array element (`key` is the next index) or an own dict property (`key` is a string, never `__proto__`) |

Containers are created empty and then populated in document order. A dict key can repeat if an XML or OpenStep plist has duplicate keys; the last value wins. In a binary plist the first value wins, as in CoreFoundation, and `set` is only called for the first one.

```ts
import { runInNewContext } from 'node:vm';
import { parse } from 'plist';

// Create the values inside a vm context
const value = parse(xml, {
  operations: runInNewContext(`({
    createDate: (time) => new Date(time),
    createData: (bytes) => Uint8Array.from(bytes),
    createArray: () => [],
    createDict: () => ({}),
  })`),
});
```

### `build(obj, opts?)`

Build an XML plist string.

- **obj**: `PlistValue`
- **opts.pretty**: `boolean` (default: `true`) — pretty-print with indentation
- **opts.indent**: `string` (default: `"  "`) — indentation string
- **opts.newline**: `string` (default: `"\n"`) — newline string
- **opts.headless**: `boolean` (default: `false`) — omit the XML declaration and DOCTYPE
- **opts.invalidCharReplacement**: `string` — replace characters that are not valid in XML output. By default, invalid XML characters throw.
- **opts.operations**: `Partial<BuildOperations>` — override how `obj` is inspected. See [Build operations](#build-operations).
- **opts.dateMilliseconds**: `boolean` (default: `false`) — keep the milliseconds of a `Date` (`2020-01-02T03:04:05.123Z`). By default dates are rounded down to the whole second (`2020-01-02T03:04:05Z`), because Apple's XML date format has no fractional seconds and `plutil`, CoreFoundation and Python's `plistlib` can't read a `<date>` that has one. `buildBinary()` always keeps full precision.
- **returns**: `string`

### `buildBinary(obj, opts?)`

Build a binary plist (bplist00).

- **obj**: `PlistValue`
- **opts.operations**: `Partial<BuildOperations>` — override how `obj` is inspected. See [Build operations](#build-operations).
- **returns**: `Uint8Array`

### Build operations

The builders never touch the input directly. Every type check, property read and conversion goes through a `BuildOperations` object. Pass `opts.operations` to override any of its members; the rest fall back to `defaultBuildOperations` (native JavaScript behavior). Use this to:

- **serialize without running user code:** e.g. read properties through descriptors instead of running getters, or check types through internal slots instead of `instanceof` (see [Operations that don't run user code](#operations-that-dont-run-user-code))
- **serialize values from another JavaScript runtime:** implement the operations over handles to values in a `node:vm` context, a WASM-hosted engine or a remote process (see [`test/examples/quickjs-wasi.ts`](test/examples/quickjs-wasi.ts) for QuickJS)

| Operation | Default | Called for |
| --- | --- | --- |
| `typeOf(value)` | `typeof value`, with `'null'` for `null` | every value |
| `toPrimitive(value)` | `value` | booleans, numbers, bigints, strings |
| `kindOf(value)` | `'array'`, `'date'`, `'data'` (`ArrayBuffer`, typed array, `DataView`) or `'dict'` | objects |
| `timeOf(date)` | `date.getTime()` | dates |
| `bytesOf(data)` | a `Uint8Array` over the same memory | data |
| `lengthOf(array)` | `array.length`, read once | arrays |
| `keysOf(dict)` | `Object.keys(dict)` | dicts |
| `get(value, key)` | `value[key]`, once per element or property | arrays, dicts |

```ts
import { build } from 'plist';

// Refuse to run getters
build(value, {
  operations: {
    get(target, key) {
      const desc = Object.getOwnPropertyDescriptor(target, key);
      if (!desc || !('value' in desc)) throw new TypeError(`Getter for ${String(key)}`);
      return desc.value;
    },
  },
});
```

### Operations that don't run user code

The default operations are deliberately plain: they call `date.getTime()`, read `bytes.buffer` / `byteOffset` / `byteLength`, read properties with `value[key]` (running getters), and use the current global `Date` and `Uint8Array`. That's fine for ordinary values. If you build plists from **untrusted** values, or parse in an environment where built-ins may have been tampered with, you can supply operations that observe and create values **without running user code**. [`test/examples/hardened-operations.ts`](test/examples/hardened-operations.ts) is a complete example, covered by its own tests, that you can copy:

```ts
import { buildBinary, parse } from 'plist';
import { hardenedBuildOperations, hardenedParseOperations } from './hardened-operations.js';

buildBinary(untrusted, { operations: hardenedBuildOperations });
parse(input, { operations: hardenedParseOperations });
```

The techniques it uses:
- **Capture built-ins at load:** capture every built-in you apply to a value when your module loads, and call it on the value directly (`uncurryThis(Date.prototype.getTime)(date)`). Own properties that shadow built-in members (`date.getTime`, `bytes.byteLength`, `Symbol.toStringTag`, `Symbol.species`, …) and built-ins patched later then have no effect.
- **Brand checks:** check types through internal slots (call a captured getter like `ArrayBuffer.prototype.byteLength` inside `try`) instead of `instanceof` or `Object.prototype.toString`. That works across realms and can't be faked with `Symbol.toStringTag` or a borrowed prototype.
- **Read through descriptors:** implement `get` with `Object.getOwnPropertyDescriptor`, and refuse accessors (throw) instead of running them.
- **Define, don't assign:** implement `set` with a captured `Object.defineProperty`, so no setter on `Object.prototype` or `Array.prototype` runs. Plain assignment is safe, and much faster, when the key isn't `in` the prototype. (The default `set` already does this for dict keys.)

Limits: a `Proxy` still runs its traps (`getPrototypeOf`, `ownKeys`, `getOwnPropertyDescriptor`), because JavaScript can't detect a Proxy. Operations cover how the library touches *values*; its own internals still use the built-ins of the moment, and so does xmlbuilder in the Node `build()`.

### `jsonReplacer`

A replacer for `JSON.stringify()` that can write any parsed plist. `JSON.stringify()` throws on a `bigint`, and writes a `Uint8Array` as `{"0":222,"1":173,…}`, so:

- a `bigint` becomes a decimal string, which `JSON.parse()` reads back without losing precision (`BigInt(str)` turns it back into a `bigint`);
- `<data>` (a `Uint8Array`, including a Node.js `Buffer`) becomes a base64 string, as in an XML plist;
- everything else is unchanged, and a `Date` is already written as an ISO 8601 string.

```ts
import { parse, jsonReplacer } from 'plist';

JSON.stringify(parse(xml), jsonReplacer);
// {"Size":"18446744073709551615","Icon":"3q2+7w==","Modified":"2026-12-20T08:00:00.000Z"}
```

It works on any part of a parsed plist (`JSON.stringify(obj.Info, jsonReplacer)`), and never changes the parsed values themselves.

### `createJsonReplacer(opts?)`

Creates a replacer like `jsonReplacer`, with options:

- **opts.bigint**: `'string'` (default) or `'number'`. With `'number'`, a `bigint` is written as an exact JSON number (`{"Size":18446744073709551615}`) using [`JSON.rawJSON()`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/JSON/rawJSON). `createJsonReplacer()` throws if the runtime doesn't have `JSON.rawJSON()` (Node.js 20 and older). Note that `JSON.parse()` reads such a number back as a rounded `number`, so use this for consumers that read 64-bit integers exactly.

```ts
JSON.stringify(parse(xml), createJsonReplacer({ bigint: 'number' }));
```

### `PlistValue`

```ts
type PlistValue =
  | string
  | number
  | bigint
  | boolean
  | Date
  | Uint8Array
  | PlistValue[]
  | { [key: string]: PlistValue }
  | null;
```

`PlistValueWithoutBigInt` is the same union without `bigint`. It is returned by `parse()` and `parseBinary()` with `{ bigint: false }`. `PlistValueWithBigInt` is a deprecated alias for `PlistValue`.

## License

[MIT](LICENSE)
