---
'plist': patch
---

`<date>` reads everything CoreFoundation does: years of any length and negative years (`12020-…`, `-0001-…`), and out-of-range fields roll over like a leap second (`23:59:60`, month 13). The forms plist.js already read still work.
