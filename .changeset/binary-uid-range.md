---
"plist": patch
---

Reject binary plist UIDs above `UINT32_MAX` in `parseBinary()`, as CoreFoundation does. UIDs that fit in 32 bits but are stored with leading zero bytes are still accepted.
