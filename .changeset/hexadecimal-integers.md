---
"plist": patch
---

`parse()` now reads hexadecimal XML integers such as `<integer>0x1F</integer>`, like CoreFoundation does. Before, they were silently parsed as `0`.
