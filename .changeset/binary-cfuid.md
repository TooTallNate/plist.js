---
"plist": patch
---

Write a single-key `{ "CF$UID": n }` dictionary as a binary UID in `buildBinary()`, the way `plutil -convert binary1` does. This is how XML plists (such as `NSKeyedArchiver` archives) store UIDs, so `buildBinary(parse(xml))` now produces a valid keyed archive. Only integers from 0 to `UINT32_MAX` are converted. Other `CF$UID` values, and dictionaries with more keys, are still written as dictionaries.
