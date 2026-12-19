---
"plist": patch
---

`parseOpenStep()` reads the escapes `\Uxxxx`, `\ooo` (octal, in the NeXTSTEP encoding), `\a`, `\b`, `\f` and `\v` like CoreFoundation. Before, only the backslash was dropped: `"Cr\U00ebwyd"` became `CrU00ebwyd`.
