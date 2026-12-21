---
'plist': patch
---

Read binary plists the way CoreFoundation (macOS `plutil`) does:

- A dict with a duplicate key now keeps the first value, not the last. `plutil` reads `{A: 1, A: 2}` as `{"A":1}`. No real writer produces duplicate keys, so this only changes hand-made files, but plist.js and Apple's parser now see the same value for them.
- A 16-byte integer is read as unsigned, and only its low 8 bytes count. `ff…ff` was read as `-1` and is now `18446744073709551615`; `00…01 00…00` was read as `2^64` and is now `0`. That is what `plutil` prints for both. Values from 2^63 up to 2^64 - 1, as written by CoreFoundation, Python's `plistlib` and `buildBinary()`, read the same as before.
- Files that `plutil` reads and `parseBinary()` rejected now parse: a header of `bplist0` followed by any character (like `bplist01`), offset and object-ref sizes other than 1, 2, 4 and 8 bytes (like 3 or 9), counts and lengths stored in 16 to 128 bytes, and UIDs longer than 8 bytes. As in CoreFoundation, only the low 8 bytes of these wider ints are read, and a UID above 2^32 - 1 is still rejected.
