---
'plist': patch
---

Write numbers in `build()` the way `buildBinary()` does: integers from -2^63 up to 2^64 - 1 as `<integer>` with all their digits, and integers outside that range as `<real>`. macOS `plutil` rejected `<integer>` values beyond 64 bits (like `1e20`) and `-2^63` (written as `-9223372036854776000`), and `2^63` was written as `9223372036854776000`.
