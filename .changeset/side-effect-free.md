---
"plist": patch
---

Observe input without running user code, and keep working when built-ins are patched after load.

- **Building** (`build()`, browser `build()`, `buildBinary()`): a `Date`, `ArrayBuffer`, typed array or `DataView` is now read through captured built-ins and the value's internal slots. Own properties that shadow `getTime`, `buffer`, `byteOffset`, `byteLength`, `length` or `map`, and `Symbol.toStringTag`/`Symbol.species` getters, are no longer consulted. Dictionaries are walked with `Object.keys()` instead of `for...in`, and each value is read exactly once. `buildBinary()` used to read a single `CF$UID` value twice.
- **Parsing**:
  - `parseBinary()` reads its input through internal slots as well, with no `subarray()`, species lookup or iterator.
  - All parsers create dictionary keys as own data properties, so a setter on a polluted `Object.prototype` never runs.
  - A key like `hasOwnProperty` still works when `Object.prototype` is frozen.
