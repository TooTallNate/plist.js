---
"plist": minor
---

Add pluggable parse operations. `parse()`, `parseBinary()` and `parseOpenStep()` take an `operations` option: a partial `ParseOperations` object (`fromPrimitive`, `createDate`, `createData`, `createArray`, `createDict`, `set`). Every value a parser returns is created through it, and the parsers never inspect the values they create. Members you leave out fall back to the new `defaultParseOperations` export, which keeps the existing behavior.

Use it to create values with the intrinsics of another realm (a `node:vm` context), or as handles to values in another JavaScript runtime. With `operations`, the return type is `unknown`.
