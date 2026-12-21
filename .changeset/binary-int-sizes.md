---
'plist': patch
---

`parseBinary()` reads binary plists that macOS `plutil` reads and it used to reject: a header of `bplist0` followed by any character (like `bplist01`), offset and object-ref sizes other than 1, 2, 4 and 8 bytes (like 3 or 9), counts and lengths stored in 16 to 128 bytes, and UIDs longer than 8 bytes. As in CoreFoundation, only the low 8 bytes of these wider ints are read, and a UID above 2^32 - 1 is still rejected.
