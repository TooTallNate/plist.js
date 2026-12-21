---
'plist': major
---

`parse()` now throws when a `<key>` in an XML `<dict>` has no value, like CoreFoundation ("Value missing for key inside <dict>"). Before, `<dict><key>a</key></dict>` parsed as `{ a: '' }` and `<dict><key/></dict>` as `{ '': '' }`.
