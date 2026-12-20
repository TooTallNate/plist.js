---
"plist": patch
---

`parseOpenStep()` reads `.strings` files (`"key" = "value";` entries without braces, and the `"key";` shorthand) like CoreFoundation, and a file of only comments as an empty dictionary. Before, it returned the first key as a string and ignored the rest. Input after a top-level dictionary, array or data value is now an error ("Junk after plist") instead of being ignored.
