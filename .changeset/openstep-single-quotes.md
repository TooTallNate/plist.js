---
'plist': patch
---

`parseOpenStep()` now accepts strings in single quotes, like `{ key = 'hello world'; }`, as keys, values, a top-level string or in a `.strings` file, as macOS `plutil` does. They take the same escapes as double-quoted strings, and each kind of quote can hold the other (`('a"b', "a'b")`).
