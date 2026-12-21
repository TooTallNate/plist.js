---
'plist': major
---

XML `<integer>` values are now parsed like CoreFoundation: an optionally signed decimal or `0x` hexadecimal integer, with nothing after the digits. Before, `parse()` read the leading number like `parseInt()` and ignored the rest, so `1_0`, `1.5`, `1e3` and `0x1g` all silently became `1`, and `0x` became `0`. These now throw. Whitespace is still allowed before the sign and between the sign and the digits (`+ 5`), using CoreFoundation's set of whitespace characters, but no longer after the digits.

With `{ bigint: false }`, integers outside the 64-bit range (`-2^63`..`2^64 - 1`) now throw too, like they already did by default. The option now only changes the type of the result: every integer is a `number`, rounded outside the safe integer range.
