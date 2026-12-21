---
'plist': patch
---

`build()` now throws a `RangeError` for a `bigint` outside the 64-bit range (-2^63 up to 2^64 - 1), like `buildBinary()` already does. Before, it wrote the value as an `<integer>` that macOS `plutil` rejects with "Integer overflow" (or "underflow"). Unlike a `number`, a `bigint` can't fall back to `<real>` without losing digits.
