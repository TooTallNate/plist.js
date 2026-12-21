---
'plist': patch
---

`parseOpenStep()` now accepts the `key;` shorthand for `key = key;` in any dict, like `{ a; b = c; }` or `{ x = { y; }; }`, as macOS `plutil` does. Before, it only worked at the top level of a `.strings` file.
