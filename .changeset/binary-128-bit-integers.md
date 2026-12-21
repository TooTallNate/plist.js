---
'plist': patch
---

`parseBinary()` reads a 16-byte integer as unsigned, using only its low 8 bytes, like CoreFoundation. `ff…ff` was read as `-1` and is now `18446744073709551615`; `00…01 00…00` was read as `2^64` and is now `0`. That is what macOS `plutil` prints for both. Values from 2^63 up to 2^64 - 1, as written by CoreFoundation, Python's `plistlib` and `buildBinary()`, read the same as before.
