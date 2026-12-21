---
'plist': patch
---

`parse()` detects the format like CoreFoundation (macOS `plutil`): binary, then XML, then OpenStep. XML or OpenStep given as a `Uint8Array`, `ArrayBuffer` or `Buffer` (e.g. `fs.readFileSync('Info.plist')`) is decoded and parsed, instead of throwing "bad magic". Bytes are decoded by byte order mark, then UTF-16 without one, then the XML declaration's `encoding` (an unknown one throws, like CoreFoundation). OpenStep that doesn't start with `{` or `(`, like a `.strings` file, a leading comment or a bare string, is read too, and so is OpenStep `<data>` at the top level.
