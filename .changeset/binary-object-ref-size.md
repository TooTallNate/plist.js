---
'plist': patch
---

Use 4-byte object refs in `buildBinary()` when a plist has more than 65536 objects (refs used to wrap around, so the output read back as the wrong values), and switch to 2-byte and 4-byte refs at 256 and 65536 objects, as CoreFoundation needs (macOS `plutil` rejected plists with exactly 256 or 65536 objects).
