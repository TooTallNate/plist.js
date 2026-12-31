---
'plist': patch
---

`parseBinary()` now rejects a truncated integer or date, like it already does for a real, string or UID. Before, it read on into the offset table and returned a wrong value: a file ending in a 4-byte integer with only one byte, `01`, was read as `17301504`. CoreFoundation rejects such files too.
