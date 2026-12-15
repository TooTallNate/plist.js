---
"plist": major
---

Binary plist UIDs are now `{ "CF$UID": n }` instead of `{ UID: n }`.

- **Parsing:** `parseBinary()` (and `parse()` with binary input) returns a UID as `{ "CF$UID": n }`. That's the one-key dictionary CoreFoundation uses for UIDs in XML, and what `parse()` already returns for XML keyed archives (`NSKeyedArchiver`). Binary and XML archives now parse to the same value and round-trip between formats without conversion.
- **Building:** `buildBinary()` no longer treats `{ UID: n }` as a UID. It is written as an ordinary dictionary with a `UID` key, like any other object, so it no longer throws for out-of-range values. To write a UID, pass `{ "CF$UID": n }` (an integer from 0 to `UINT32_MAX`).

To migrate, replace `value.UID` with `value["CF$UID"]` when reading, and `{ UID: n }` with `{ "CF$UID": n }` when building.
