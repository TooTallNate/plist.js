---
"plist": patch
---

Parse `<real>` values in XML plists the way CoreFoundation does: `+infinity`, `-infinity`, `inf` and `nan` (any case) are read as `Infinity`, `-Infinity` and `NaN` instead of `NaN`, CDATA content is included, and malformed values such as `1.5junk`, `+nan` or `nan(1)` now throw instead of being silently truncated by `parseFloat()`.
