---
'plist': patch
---

`parseOpenStep()` throws again when an unquoted value has a space, like `{ CFBundleName = My App; }`. Since 6.0.1 the rest of the value was read as a `key;` shorthand, so this returned `{ CFBundleName: 'My', App: 'App' }`. The shorthand now needs a `;` before it (or the start of the dict), like in macOS `plutil`.
