---
'plist': patch
---

`buildBinary()` now throws a `RangeError` for an invalid `Date`, like `build()` already does. Before, it wrote the date as `NaN`: macOS `plutil` converts that to `2001-01-01T00:00:00Z`, and Python's `plistlib` can't read the file at all.
