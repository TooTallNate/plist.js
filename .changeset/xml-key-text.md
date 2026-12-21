---
'plist': patch
---

A `<key>` or `<integer>` is now all of its text and CDATA, like `<string>`. Before, only its first part was read: `<key>a<![CDATA[b]]>c</key>` was `"a"` instead of `"abc"`, and a comment's text could become the key or the value of an `<integer>`.
