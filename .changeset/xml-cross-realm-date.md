---
"plist": patch
---

`build()` now recognizes a `Date` from another realm (an iframe or `vm` context) and writes it as a `<date>` instead of an empty `<dict>`.
