---
"plist": minor
---

Add pluggable build operations. `build()` and `buildBinary()` take an `operations` option: a partial `BuildOperations` object (`typeOf`, `toPrimitive`, `kindOf`, `timeOf`, `bytesOf`, `lengthOf`, `keysOf`, `get`). The builders inspect their input only through it. Members you leave out fall back to the new `defaultBuildOperations` export, which keeps the existing behavior.

Use it to serialize without running user code, for example by reading properties through descriptors, or to build a plist from values in another JavaScript runtime through handles. `buildBinary()` now takes an options argument too.
