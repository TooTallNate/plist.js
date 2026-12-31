---
'plist': patch
---

`parseBinary()` now rejects a `__proto__` dictionary key in every case, as 5.x did. A key that used the same string object as a value read earlier in the file skipped the check, so the parsed dictionary got an own `__proto__` property.
