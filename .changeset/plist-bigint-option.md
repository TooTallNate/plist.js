---
"plist": minor
---

Add a `bigint` option to `parse()` and `parseBinary()`. With `{ bigint: true }`, integers outside the safe integer range come back as an exact `bigint` instead of a rounded `number`, so 64-bit values like `2^64 - 1` survive a parse → `build()`/`buildBinary()` round trip. XML `<integer>` values outside the 64-bit range throw in this mode, like CoreFoundation. The default is unchanged (always `number`). `build()` and `buildBinary()` now accept the new `PlistValueWithBigInt` type.
