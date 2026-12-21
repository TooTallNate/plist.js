---
'plist': patch
---

`parseBinary()` now keeps the first value of a duplicate dict key, not the last, like CoreFoundation: macOS `plutil` reads `{A: 1, A: 2}` as `{"A":1}`. No real writer produces duplicate keys, so this only changes hand-made files, but plist.js and Apple's parser now see the same value for them.
