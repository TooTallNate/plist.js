---
"plist": patch
---

Reject truncated 4-byte and 8-byte reals in `parseBinary()` instead of reading past the object area.
