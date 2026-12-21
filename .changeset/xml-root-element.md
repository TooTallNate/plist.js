---
'plist': patch
---

`parse()` reads an XML document whose root is a plist element other than `<plist>` (e.g. a bare `<dict>`), and skips processing instructions inside containers, like CoreFoundation.
