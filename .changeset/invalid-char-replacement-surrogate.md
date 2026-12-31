---
'plist': patch
---

`build()` with `invalidCharReplacement` no longer replaces the character before an unpaired low surrogate too. `'a\uDC00b'` with `'?'` was written as `?b` and is now `a?b`. After an escaped character this made broken XML: `'R&\uDC00D'` was written as `R&amp?D`.
