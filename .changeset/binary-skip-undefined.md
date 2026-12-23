---
'plist': patch
---

`buildBinary()` now skips `undefined` inside objects and arrays, like `build()` does. Before, an object with an unset optional property, like `{ name: 'App', icon: undefined }`, threw "Cannot convert undefined or null to object". Functions and symbols are skipped by both builders too. In an object, `build()` used to write only their `<key>`, which made a file that no parser can read, and `buildBinary()` wrote them as an empty dictionary.
