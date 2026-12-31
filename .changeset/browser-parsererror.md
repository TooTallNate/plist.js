---
'plist': patch
---

The browser `parse()` now notices when the browser's `DOMParser` reports broken XML, which it does with a `<parsererror>` element instead of an exception. A cut-off `<string>abc` was read without an error in Chrome and Safari and now throws, and broken XML throws the parser's message with the line and column instead of "Invalid PLIST tag parsererror". OpenStep `<data>` at the top level, like `<0fbd77>`, is read like in Node.js instead of throwing "malformed document".
