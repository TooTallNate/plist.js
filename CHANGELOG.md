# plist

## 6.0.5

### Patch Changes

- 5ed4b0d: `parseBinary()` now rejects a `__proto__` dictionary key in every case, as 5.x did. A key that used the same string object as a value read earlier in the file skipped the check, so the parsed dictionary got an own `__proto__` property.

## 6.0.4

### Patch Changes

- b8e4443: `parse()`, `parseBinary()` and `parseOpenStep()` now throw a plain `Error` for a value nested in more than 512 arrays and dictionaries, the same limit as CoreFoundation on macOS. Before, a deeply nested plist (about 2,500 to 5,000 levels, depending on the format) overflowed the call stack with `RangeError: Maximum call stack size exceeded`. Every plist that macOS `plutil` reads still parses.

## 6.0.3

### Patch Changes

- b531444: `parseBinary()` no longer moves some dates by a millisecond. `1966-04-01T12:00:00.002Z` written by `buildBinary()` was read back as `1966-04-01T12:00:00.003Z`, because the seconds in the file times 1000 are not always a whole number and `Date` drops the fraction. This happened to about 1 in 120 dates with milliseconds before 1970, and to some up to 1983.
- 4c3dc9b: `buildBinary()` now throws a `RangeError` for an invalid `Date`, like `build()` already does. Before, it wrote the date as `NaN`: macOS `plutil` converts that to `2001-01-01T00:00:00Z`, and Python's `plistlib` can't read the file at all.
- 0e7f642: `parseBinary()` now rejects a truncated integer or date, like it already does for a real, string or UID. Before, it read on into the offset table and returned a wrong value: a file ending in a 4-byte integer with only one byte, `01`, was read as `17301504`. CoreFoundation rejects such files too.
- 5e34978: The browser `parse()` now notices when the browser's `DOMParser` reports broken XML, which it does with a `<parsererror>` element instead of an exception. A cut-off `<string>abc` was read without an error in Chrome and Safari and now throws, and broken XML throws the parser's message with the line and column instead of "Invalid PLIST tag parsererror". OpenStep `<data>` at the top level, like `<0fbd77>`, is read like in Node.js instead of throwing "malformed document".
- 7b67f4c: `build()` with `invalidCharReplacement` no longer replaces the character before an unpaired low surrogate too. `'a\uDC00b'` with `'?'` was written as `?b` and is now `a?b`. After an escaped character this made broken XML: `'R&\uDC00D'` was written as `R&amp?D`.

## 6.0.2

### Patch Changes

- 6bf0f6f: `buildBinary()` now skips `undefined` inside objects and arrays, like `build()` does. Before, an object with an unset optional property, like `{ name: 'App', icon: undefined }`, threw "Cannot convert undefined or null to object". Functions and symbols are skipped by both builders too. In an object, `build()` used to write only their `<key>`, which made a file that no parser can read, and `buildBinary()` wrote them as an empty dictionary.
- c28de69: `parseOpenStep()` throws again when an unquoted value has a space, like `{ CFBundleName = My App; }`. Since 6.0.1 the rest of the value was read as a `key;` shorthand, so this returned `{ CFBundleName: 'My', App: 'App' }`. The shorthand now needs a `;` before it (or the start of the dict), like in macOS `plutil`.

## 6.0.1

### Patch Changes

- 813aa70: `parseBinary()` reads a 16-byte integer as unsigned, using only its low 8 bytes, like CoreFoundation. `ff…ff` was read as `-1` and is now `18446744073709551615`; `00…01 00…00` was read as `2^64` and is now `0`. That is what macOS `plutil` prints for both. Values from 2^63 up to 2^64 - 1, as written by CoreFoundation, Python's `plistlib` and `buildBinary()`, read the same as before.
- 813aa70: `parseBinary()` now keeps the first value of a duplicate dict key, not the last, like CoreFoundation: macOS `plutil` reads `{A: 1, A: 2}` as `{"A":1}`. No real writer produces duplicate keys, so this only changes hand-made files, but plist.js and Apple's parser now see the same value for them.
- 813aa70: `parseBinary()` reads binary plists that macOS `plutil` reads and it used to reject: a header of `bplist0` followed by any character (like `bplist01`), offset and object-ref sizes other than 1, 2, 4 and 8 bytes (like 3 or 9), counts and lengths stored in 16 to 128 bytes, and UIDs longer than 8 bytes. As in CoreFoundation, only the low 8 bytes of these wider ints are read, and a UID above 2^32 - 1 is still rejected.
- 273af73: `build()` now throws a `RangeError` for a `bigint` outside the 64-bit range (-2^63 up to 2^64 - 1), like `buildBinary()` already does. Before, it wrote the value as an `<integer>` that macOS `plutil` rejects with "Integer overflow" (or "underflow"). Unlike a `number`, a `bigint` can't fall back to `<real>` without losing digits.
- dd4fb67: `parseOpenStep()` now accepts the `key;` shorthand for `key = key;` in any dict, like `{ a; b = c; }` or `{ x = { y; }; }`, as macOS `plutil` does. Before, it only worked at the top level of a `.strings` file.
- dd4fb67: `parseOpenStep()` now accepts strings in single quotes, like `{ key = 'hello world'; }`, as keys, values, a top-level string or in a `.strings` file, as macOS `plutil` does. They take the same escapes as double-quoted strings, and each kind of quote can hold the other (`('a"b', "a'b")`).
- dd4fb67: `parseOpenStep()` now accepts a `/*` comment left open at the end of the input, like `{ a = b; } /* note`, as macOS `plutil` does. The comment runs to the end of the input, so it's still an error if something was missing, like the `}` in `{ a = b; /* note`.
- b1141ee: `build()` writes years like CoreFoundation: `10000-01-01T…` instead of `+010000-01-01T…`, which macOS couldn't read, and `-100-…` instead of `-000100-…`.
- b1141ee: `<date>` reads everything CoreFoundation does: years of any length and negative years (`12020-…`, `-0001-…`), and out-of-range fields roll over like a leap second (`23:59:60`, month 13). The forms plist.js already read still work.
- b1141ee: The Node `build()` writes empty data as `<data></data>`. macOS rejected the whole file for `<data/>` ("Encountered empty <data>").
- b1141ee: `parse()` detects the format like CoreFoundation (macOS `plutil`): binary, then XML, then OpenStep. XML or OpenStep given as a `Uint8Array`, `ArrayBuffer` or `Buffer` (e.g. `fs.readFileSync('Info.plist')`) is decoded and parsed, instead of throwing "bad magic". Bytes are decoded by byte order mark, then UTF-16 without one, then the XML declaration's `encoding` (an unknown one throws, like CoreFoundation). OpenStep that doesn't start with `{` or `(`, like a `.strings` file, a leading comment or a bare string, is read too, and so is OpenStep `<data>` at the top level.
- a7550f1: Write numbers in `build()` the way `buildBinary()` does: integers from -2^63 up to 2^64 - 1 as `<integer>` with all their digits, and integers outside that range as `<real>`. macOS `plutil` rejected `<integer>` values beyond 64 bits (like `1e20`) and `-2^63` (written as `-9223372036854776000`), and `2^63` was written as `9223372036854776000`.
- b1141ee: A `<key>` or `<integer>` is now all of its text and CDATA, like `<string>`. Before, only its first part was read: `<key>a<![CDATA[b]]>c</key>` was `"a"` instead of `"abc"`, and a comment's text could become the key or the value of an `<integer>`.
- b1141ee: `parse()` skips a byte order mark or whitespace before `<?xml`, like CoreFoundation.
- b1141ee: `parse()` reads an XML document whose root is a plist element other than `<plist>` (e.g. a bare `<dict>`), and skips processing instructions inside containers, like CoreFoundation.

## 6.0.0

### Major Changes

- 7d30e26: `parse()` and `parseBinary()` now return integers outside the safe integer range as an exact `bigint` by default (`bigint: true` is the new default). Before, a value like `9223372036854775807` was silently rounded to `9223372036854776000`, so reading and writing a plist could change it. Safe integers are still `number`.

  `PlistValue` now includes `bigint`, and the new `PlistValueWithoutBigInt` type is the v5 union. `PlistValueWithBigInt` is a deprecated alias for `PlistValue`.

  To upgrade:

  - Code that handles `PlistValue` may need a `typeof value === 'bigint'` case, and `JSON.stringify()` throws on a `bigint` unless you pass a replacer.
  - XML `<integer>` values outside the 64-bit range (`-2^63`..`2^64 - 1`) now throw, like CoreFoundation, instead of becoming an imprecise `number`.
  - Pass `{ bigint: false }` to get the v5 behavior (every integer is a `number`, typed as `PlistValueWithoutBigInt`).

- 438a310: Binary plist UIDs are now `{ "CF$UID": n }` instead of `{ UID: n }`.

  - **Parsing:** `parseBinary()` (and `parse()` with binary input) returns a UID as `{ "CF$UID": n }`. That's the one-key dictionary CoreFoundation uses for UIDs in XML, and what `parse()` already returns for XML keyed archives (`NSKeyedArchiver`). Binary and XML archives now parse to the same value and round-trip between formats without conversion.
  - **Building:** `buildBinary()` no longer treats `{ UID: n }` as a UID. It is written as an ordinary dictionary with a `UID` key, like any other object, so it no longer throws for out-of-range values. To write a UID, pass `{ "CF$UID": n }` (an integer from 0 to `UINT32_MAX`).

  To migrate, replace `value.UID` with `value["CF$UID"]` when reading, and `{ UID: n }` with `{ "CF$UID": n }` when building.

- acfa548: `parse()` now throws when a `<key>` in an XML `<dict>` has no value, like CoreFoundation ("Value missing for key inside <dict>"). Before, `<dict><key>a</key></dict>` parsed as `{ a: '' }` and `<dict><key/></dict>` as `{ '': '' }`.
- 9305b23: XML `<integer>` values are now parsed like CoreFoundation: an optionally signed decimal or `0x` hexadecimal integer, with nothing after the digits. Before, `parse()` read the leading number like `parseInt()` and ignored the rest, so `1_0`, `1.5`, `1e3` and `0x1g` all silently became `1`, and `0x` became `0`. These now throw. Whitespace is still allowed before the sign and between the sign and the digits (`+ 5`), using CoreFoundation's set of whitespace characters, but no longer after the digits.

  With `{ bigint: false }`, integers outside the 64-bit range (`-2^63`..`2^64 - 1`) now throw too, like they already did by default. The option now only changes the type of the result: every integer is a `number`, rounded outside the safe integer range.

### Minor Changes

- 2d16838: Add pluggable build operations. `build()` and `buildBinary()` take an `operations` option: a partial `BuildOperations` object (`typeOf`, `toPrimitive`, `kindOf`, `timeOf`, `bytesOf`, `lengthOf`, `keysOf`, `get`). The builders inspect their input only through it. Members you leave out fall back to the new `defaultBuildOperations` export, which keeps the existing behavior.

  Use it to serialize without running user code, for example by reading properties through descriptors, or to build a plist from values in another JavaScript runtime through handles. `buildBinary()` now takes an options argument too.

- 23f2667: Add `jsonReplacer` and `createJsonReplacer()`, replacers for `JSON.stringify()` that can write any parsed plist. A `bigint` becomes a decimal string (or an exact JSON number with `createJsonReplacer({ bigint: 'number' })`, using `JSON.rawJSON()`), and `<data>` becomes a base64 string instead of `{"0":222,"1":173,…}`.

  ```ts
  JSON.stringify(parse(xml), jsonReplacer);
  ```

- daa71e8: Add pluggable parse operations. `parse()`, `parseBinary()` and `parseOpenStep()` take an `operations` option: a partial `ParseOperations` object (`fromPrimitive`, `createDate`, `createData`, `createArray`, `createDict`, `set`). Every value a parser returns is created through it, and the parsers never inspect the values they create. Members you leave out fall back to the new `defaultParseOperations` export, which keeps the existing behavior.

  Use it to create values with the intrinsics of another realm (a `node:vm` context), or as handles to values in another JavaScript runtime. With `operations`, the return type is `unknown`.

### Patch Changes

- 0b45115: Handle values from another realm (an iframe, a `vm` context, a worker) the same as local ones:

  - **`buildBinary()`** writes a foreign `Date` as a date, where it used to write an empty dictionary.
  - **`build()`, `buildBinary()` and the browser `build()`** write a foreign `ArrayBuffer` as `<data>`, where they used to write an empty dictionary.
  - **`parse()` and the browser `parse()`** accept a binary plist in a foreign `Uint8Array` or `ArrayBuffer`. They used to try to parse it as XML and throw "source is not a string".

  The checks now use built-in brand checks instead of `instanceof`. An object that only _claims_ to be a `Date` or `ArrayBuffer`, through `Symbol.toStringTag` or by inheriting the prototype, is now written as a dictionary instead of being treated as one.

- 13dabcd: `parse()` now reads hexadecimal XML integers such as `<integer>0x1F</integer>`, like CoreFoundation does. Before, they were silently parsed as `0`.
- c50d0d5: `parseOpenStep()` reads the escapes `\Uxxxx`, `\ooo` (octal, in the NeXTSTEP encoding), `\a`, `\b`, `\f` and `\v` like CoreFoundation. Before, only the backslash was dropped: `"Cr\U00ebwyd"` became `CrU00ebwyd`.
- 27d517f: `parseOpenStep()` now throws on malformed `<data>`, like CoreFoundation. Before, characters that aren't hex digits silently became zero bytes (`<a3 qq ff>` parsed as `a3 00 ff`), and an uneven number of digits dropped the last one (`<a3f>` parsed as `a3`).
- 46170f9: `parseOpenStep()` reads `.strings` files (`"key" = "value";` entries without braces, and the `"key";` shorthand) like CoreFoundation, and a file of only comments as an empty dictionary. Before, it returned the first key as a string and ignored the rest. Input after a top-level dictionary, array or data value is now an error ("Junk after plist") instead of being ignored.
- 595e314: Parsers no longer use plain assignment to create dict keys. A setter on a polluted `Object.prototype` used to run, and a key like `hasOwnProperty` threw when `Object.prototype` was frozen (for example under SES `lockdown()`).

  The builders read each dict value exactly once and an array's `length` once, so getters run once. That includes the `CF$UID` value in `buildBinary()`. Dicts are walked with `Object.keys()`. The type checks no longer read `Symbol.toStringTag`.

## 5.2.2

### Patch Changes

- 2715db2: Write a single-key `{ "CF$UID": n }` dictionary as a binary UID in `buildBinary()`, the way `plutil -convert binary1` does. This is how XML plists (such as `NSKeyedArchiver` archives) store UIDs, so `buildBinary(parse(xml))` now produces a valid keyed archive. Only integers from 0 to `UINT32_MAX` are converted. Other `CF$UID` values, and dictionaries with more keys, are still written as dictionaries.
- 0ad32d6: Write a `{ UID: n }` object (what `parseBinary()` returns for a binary UID) as a one-key `CF$UID` dictionary in `build()`, the way CoreFoundation writes UIDs to XML. Converting a binary `NSKeyedArchiver` archive to XML now produces a file that `plutil` reads back with real UIDs. Only integers from 0 to `UINT32_MAX` are converted; anything else is still written as a plain dictionary.
- 0ad32d6: `build()` now recognizes a `Date` from another realm (an iframe or `vm` context) and writes it as a `<date>` instead of an empty `<dict>`.

## 5.2.1

### Patch Changes

- 115c39b: Write every `ArrayBuffer` view (`Uint16Array`, `DataView`, …) as binary `<data>` in `buildBinary()`, matching `build()`. Non-`Uint8Array` views used to be serialized as dicts of numeric indices.
- 20b16ee: Throw a `RangeError` in `buildBinary()` for a `{ UID }` that is not an integer from 0 to `UINT32_MAX`. It used to wrap silently (`{ UID: 4294967296 }` was written as UID 0), the write-side counterpart of the `parseBinary()` UID check.

## 5.2.0

### Minor Changes

- bd06fa3: Add a `bigint` option to `parse()` and `parseBinary()`. With `{ bigint: true }`, integers outside the safe integer range come back as an exact `bigint` instead of a rounded `number`, so 64-bit values like `2^64 - 1` survive a parse → `build()`/`buildBinary()` round trip. XML `<integer>` values outside the 64-bit range throw in this mode, like CoreFoundation. The default is unchanged (always `number`). `build()` and `buildBinary()` now accept the new `PlistValueWithBigInt` type.
- ff93b90: `build()` writes `<date>` values without fractional seconds again, rounding down to the whole second, so the output opens in `plutil`, CoreFoundation and Python's `plistlib`. Apple's XML date format is `YYYY-MM-DDTHH:MM:SSZ`, and those tools reject a `<date>` with milliseconds. Pass `{ dateMilliseconds: true }` to keep the milliseconds when only this library will read the file. `parse()` still accepts fractional seconds, and `buildBinary()` is unchanged (always exact).

### Patch Changes

- 2b9ac94: Use 4-byte object refs in `buildBinary()` when a plist has more than 65536 objects (refs used to wrap around, so the output read back as the wrong values), and switch to 2-byte and 4-byte refs at 256 and 65536 objects, as CoreFoundation needs (macOS `plutil` rejected plists with exactly 256 or 65536 objects).
- 327be0b: Reject truncated 4-byte and 8-byte reals in `parseBinary()` instead of reading past the object area.
- 162d2b4: Reject binary plist UIDs above `UINT32_MAX` in `parseBinary()`, as CoreFoundation does. UIDs that fit in 32 bits but are stored with leading zero bytes are still accepted.
- bd3268f: Reject malformed `<date>` values in XML plists instead of returning an `Invalid Date` (or a local-time date for strings without a `Z`). Dates must now be UTC ISO 8601 timestamps like `2024-01-01T00:00:00Z`, as CoreFoundation requires. Fractional seconds and the expanded `±YYYYYY` years that `build()` writes are still accepted.
- eed33f2: Parse `<real>` values in XML plists the way CoreFoundation does: `+infinity`, `-infinity`, `inf` and `nan` (any case) are read as `Infinity`, `-Infinity` and `NaN` instead of `NaN`, CDATA content is included, and malformed values such as `1.5junk`, `+nan` or `nan(1)` now throw instead of being silently truncated by `parseFloat()`.

## 5.1.3

### Patch Changes

- 84be435: Write integers outside the 32-bit range as binary plist ints instead of reals in `buildBinary()`, write bigints without going through a `Number`, and read the 16-byte ints that CoreFoundation and Python's plistlib use for values from 2^63 up to 2^64 - 1 in `parseBinary()` (they were read as `0`).

## 5.1.2

### Patch Changes

- 8f9e91a: Fix uncontrolled resource consumption in the binary plist parser (incomplete fix for the 5.0.1 change). Objects are now cached by byte offset rather than object index, so offset table entries that alias one offset are parsed once, and objects must lie within the object area without overlapping one another's payload bytes. Previously a ~0.7 MB input could allocate gigabytes and crash the process.

## 5.1.1

### Patch Changes

- 1e9776b: Reject `__proto__` and non-string dictionary keys in the OpenStep and binary parsers, extending the CVE-2022-22912 guard that previously only covered XML input

## 5.1.0

### Minor Changes

- 821e16c: Add `headless` option to `build()` to omit XML declaration and DOCTYPE
- e7c4025: Add `invalidCharReplacement` option to `build()` to replace characters that are not valid in XML. The browser `build()` now also throws on invalid XML characters by default, matching the Node `build()`.

### Patch Changes

- 1b1212d: Preserve U+0085, U+2028 and U+2029 in strings and keys when parsing XML plists in Node, using XML 1.0 line-ending normalization to match the browser build

## 5.0.1

### Patch Changes

- 7780aec: Emit empty strings as `<string/>` in the browser `build()` to match the Node `build()` output
- 5d5a064: Escape carriage returns in the browser `build()` so strings and keys containing CR survive a round-trip
- ac871e6: Fix uncontrolled resource consumption in binary plist parser. Objects referenced multiple times are now parsed only once, circular references are rejected, and trailer/offset table/object references are validated against the input bounds.
- fcf0a9f: Preserve sub-second precision when serializing `Date` values in XML `build()`

  Both XML builders stripped any fractional-second group from a `Date`, so
  non-zero milliseconds were silently dropped. The binary format keeps them, so
  `build(parseBinary(bplist))` and `parse(build(date))` lost up to 999 ms.
  Whole-second dates are still emitted without a `.000` fraction, unchanged.

- 2a85a82: Fix double indentation in browser `build()` output
- e76f1ec: Add `default` condition to `exports` map for VSCode compatibility
- ce9b503: Emit large integer-valued numbers (`|x| >= 1e21`) as `<real>` instead of `<integer>`. `Number.prototype.toString()` renders them in exponential notation (`(1e21).toString() === "1e+21"`), which the `<integer>` parse path truncated at the `e`, silently corrupting the value on a `build` → `parse` round-trip.

## 5.0.0

### Major Changes

- 982349e: BREAKING: `null` values are now skipped during `build()`, matching `undefined` behavior and aligning with Apple's plist DTD which does not include a `<null/>` element. Parsing `<null/>` on read is still supported for backwards compatibility.

### Minor Changes

- 592f243: Added binary plist (bplist00) support: `parseBinary()` and `buildBinary()` for reading and writing binary plists. `parse()` now auto-detects binary format.
- 8f0e2cc: Add browser-native implementations using `DOMParser` and `XMLSerializer` for parsing, and native DOM APIs for building XML. Bundlers that support the `"browser"` export condition (Vite, webpack, esbuild) will automatically use these lighter implementations, dramatically reducing bundle size by eliminating the `@xmldom/xmldom` and `xmlbuilder` dependencies.
- 754240c: Added OpenStep/ASCII plist parsing support via `parseOpenStep()`. `parse()` now auto-detects all three plist formats: XML, binary, and OpenStep.
- 3463937: Rewritten in TypeScript with full type declarations. Switched to vitest for testing and pnpm for package management.

### Patch Changes

- 8ce0162: Fixed exponential parse blowup when parsing deeply nested plist files. The dict parser was eagerly evaluating error message arguments, causing every value to be parsed twice.
- f8102c0: Replaced legacy patterns with modern JS equivalents: native `toISOString()`, `Object.hasOwn()`, and direct type checks.
