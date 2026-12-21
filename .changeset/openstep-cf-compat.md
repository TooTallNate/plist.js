---
'plist': patch
---

`parseOpenStep()` now accepts three things that macOS `plutil` accepts and it used to reject:

- Strings in single quotes, like `{ key = 'hello world'; }`, as keys, values, a top-level string or in a `.strings` file. They take the same escapes as double-quoted strings, and each kind of quote can hold the other (`('a"b', "a'b")`).
- The `key;` shorthand for `key = key;` in any dict, like `{ a; b = c; }` or `{ x = { y; }; }`. Before, it only worked at the top level of a `.strings` file.
- A `/*` comment left open at the end of the input, like `{ a = b; } /* note`. The comment runs to the end of the input, so it's still an error if something was missing, like the `}` in `{ a = b; /* note`.
