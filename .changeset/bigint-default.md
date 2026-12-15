---
"plist": major
---

`parse()` and `parseBinary()` now return integers outside the safe integer range as an exact `bigint` by default (`bigint: true` is the new default). Before, a value like `9223372036854775807` was silently rounded to `9223372036854776000`, so reading and writing a plist could change it. Safe integers are still `number`.

`PlistValue` now includes `bigint`, and the new `PlistValueWithoutBigInt` type is the v5 union. `PlistValueWithBigInt` is a deprecated alias for `PlistValue`.

To upgrade:

- Code that handles `PlistValue` may need a `typeof value === 'bigint'` case, and `JSON.stringify()` throws on a `bigint` unless you pass a replacer.
- XML `<integer>` values outside the 64-bit range (`-2^63`..`2^64 - 1`) now throw, like CoreFoundation, instead of becoming an imprecise `number`.
- Pass `{ bigint: false }` to get the v5 behavior (every integer is a `number`, typed as `PlistValueWithoutBigInt`).
