---
'plist': patch
---

`parse()`, `parseBinary()` and `parseOpenStep()` now throw a plain `Error` for a value nested in more than 512 arrays and dictionaries, the same limit as CoreFoundation on macOS. Before, a deeply nested plist (about 2,500 to 5,000 levels, depending on the format) overflowed the call stack with `RangeError: Maximum call stack size exceeded`. Every plist that macOS `plutil` reads still parses.
