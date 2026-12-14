---
"plist": minor
---

`build()` writes `<date>` values without fractional seconds again, rounding down to the whole second, so the output opens in `plutil`, CoreFoundation and Python's `plistlib`. Apple's XML date format is `YYYY-MM-DDTHH:MM:SSZ`, and those tools reject a `<date>` with milliseconds. Pass `{ dateMilliseconds: true }` to keep the milliseconds when only this library will read the file. `parse()` still accepts fractional seconds, and `buildBinary()` is unchanged (always exact).
