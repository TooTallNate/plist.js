---
'plist': patch
---

`parseBinary()` no longer moves some dates by a millisecond. `1966-04-01T12:00:00.002Z` written by `buildBinary()` was read back as `1966-04-01T12:00:00.003Z`, because the seconds in the file times 1000 are not always a whole number and `Date` drops the fraction. This happened to about 1 in 120 dates with milliseconds before 1970, and to some up to 1983.
