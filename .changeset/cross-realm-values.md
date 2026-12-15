---
"plist": patch
---

Handle values from another realm (an iframe, a `vm` context, a worker) the same as local ones:

- **`buildBinary()`** writes a foreign `Date` as a date, where it used to write an empty dictionary.
- **`build()`, `buildBinary()` and the browser `build()`** write a foreign `ArrayBuffer` as `<data>`, where they used to write an empty dictionary.
- **`parse()` and the browser `parse()`** accept a binary plist in a foreign `Uint8Array` or `ArrayBuffer`. They used to try to parse it as XML and throw "source is not a string".

The checks now use built-in brand checks instead of `instanceof`. An object that only *claims* to be a `Date` or `ArrayBuffer`, through `Symbol.toStringTag` or by inheriting the prototype, is now written as a dictionary instead of being treated as one.
