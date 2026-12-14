---
"plist": patch
---

Write every `ArrayBuffer` view (`Uint16Array`, `DataView`, …) as binary `<data>` in `buildBinary()`, matching `build()`. Non-`Uint8Array` views used to be serialized as dicts of numeric indices.
