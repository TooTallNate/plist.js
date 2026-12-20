---
"plist": patch
---

`parseOpenStep()` now throws on malformed `<data>`, like CoreFoundation. Before, characters that aren't hex digits silently became zero bytes (`<a3 qq ff>` parsed as `a3 00 ff`), and an uneven number of digits dropped the last one (`<a3f>` parsed as `a3`).
