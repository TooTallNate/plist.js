---
"plist": patch
---

`parseOpenStep()` rejects malformed `<...>` data instead of silently returning wrong bytes. A non-hex character used to parse as a `0` byte, so `<zzzz>` came back as two zero bytes and `<a3 qq ff>` as `a3 00 ff`. An uneven number of digits dropped the trailing half byte, so `<a3f>` came back as just `a3` and `<f>` as empty data. CoreFoundation reports both as a malformed data byte group, and now they throw.
