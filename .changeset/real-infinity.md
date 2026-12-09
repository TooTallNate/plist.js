---
"plist": patch
---

Parse `<real>+infinity</real>` and `<real>-infinity</real>` (as written by Apple's plist serializer) as `Infinity` and `-Infinity` instead of `NaN`.
