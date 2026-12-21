---
'plist': patch
---

`build()` writes years like CoreFoundation: `10000-01-01T…` instead of `+010000-01-01T…`, which macOS couldn't read, and `-100-…` instead of `-000100-…`.
