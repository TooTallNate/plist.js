---
'plist': patch
---

Read and write XML plists more like CoreFoundation (`plutil`):

- `parse()` detects the format like CoreFoundation: binary, then XML, then OpenStep. XML or OpenStep given as a `Uint8Array`, `ArrayBuffer` or `Buffer` (e.g. `fs.readFileSync('Info.plist')`) is decoded and parsed, instead of throwing "bad magic". Bytes are decoded by byte order mark, then UTF-16 without one, then the XML declaration's `encoding` (an unknown one throws, like CoreFoundation). OpenStep that doesn't start with `{` or `(`, like a `.strings` file, a leading comment or a bare string, is read too, and so is OpenStep `<data>` at the top level.
- A byte order mark or whitespace before `<?xml` is skipped.
- A document whose root is a plist element other than `<plist>` (e.g. a bare `<dict>`) is read, and processing instructions inside containers are skipped.
- A `<key>` is all of its text and CDATA, like `<string>`. Before, only its first part was read: `<key>a<![CDATA[b]]>c</key>` was `"a"` instead of `"abc"`, and a comment's text could become the key or the value of an `<integer>`.
- `<date>` reads everything CoreFoundation does: years of any length and negative years (`12020-…`, `-0001-…`), and out-of-range fields roll over like a leap second (`23:59:60`, month 13). The forms plist.js already read still work.
- The Node `build()` writes empty data as `<data></data>`: macOS rejected the whole file for `<data/>` ("Encountered empty <data>").
- `build()` writes years like CoreFoundation: `10000-01-01T…` instead of `+010000-01-01T…`, which macOS couldn't read, and `-100-…` instead of `-000100-…`.
