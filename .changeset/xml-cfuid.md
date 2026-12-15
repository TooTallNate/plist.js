---
"plist": patch
---

Write a `{ UID: n }` object (what `parseBinary()` returns for a binary UID) as a one-key `CF$UID` dictionary in `build()`, the way CoreFoundation writes UIDs to XML. Converting a binary `NSKeyedArchiver` archive to XML now produces a file that `plutil` reads back with real UIDs. Only integers from 0 to `UINT32_MAX` are converted; anything else is still written as a plain dictionary.

`build()` now also recognizes a `Date` from another realm (an iframe or `vm` context) and writes it as a `<date>` instead of an empty `<dict>`.
