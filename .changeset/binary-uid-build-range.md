---
"plist": patch
---

Throw a `RangeError` in `buildBinary()` for a `{ UID }` that is not an integer from 0 to `UINT32_MAX`. It used to wrap silently (`{ UID: 4294967296 }` was written as UID 0), the write-side counterpart of the `parseBinary()` UID check.
