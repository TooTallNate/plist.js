---
'plist': patch
---

The Node `build()` writes empty data as `<data></data>`. macOS rejected the whole file for `<data/>` ("Encountered empty <data>").
