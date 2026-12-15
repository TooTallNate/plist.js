---
"plist": major
---

`parseBinary()` (and `parse()` with binary input) now returns a binary UID as `{ "CF$UID": n }` instead of `{ UID: n }`. That's the one-key dictionary CoreFoundation uses for UIDs in XML, and the same thing `parse()` already returns for those XML plists, so binary and XML keyed archives (`NSKeyedArchiver`) now parse to the same value and round-trip between formats without conversion.

To migrate, read `value["CF$UID"]` instead of `value.UID`. `build()` and `buildBinary()` still accept the old `{ UID: n }` form, but it is deprecated.
