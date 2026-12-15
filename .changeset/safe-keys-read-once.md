---
"plist": patch
---

Parsers no longer use plain assignment to create dict keys. A setter on a polluted `Object.prototype` used to run, and a key like `hasOwnProperty` threw when `Object.prototype` was frozen (for example under SES `lockdown()`).

The builders read each dict value exactly once and an array's `length` once, so getters run once. That includes the `CF$UID` value in `buildBinary()`. Dicts are walked with `Object.keys()`. The type checks no longer read `Symbol.toStringTag`.
