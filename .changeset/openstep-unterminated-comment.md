---
'plist': patch
---

`parseOpenStep()` now accepts a `/*` comment left open at the end of the input, like `{ a = b; } /* note`, as macOS `plutil` does. The comment runs to the end of the input, so it's still an error if something was missing, like the `}` in `{ a = b; /* note`.
