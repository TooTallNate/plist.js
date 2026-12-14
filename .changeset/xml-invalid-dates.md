---
"plist": patch
---

Reject malformed `<date>` values in XML plists instead of returning an `Invalid Date` (or a local-time date for strings without a `Z`). Dates must now be UTC ISO 8601 timestamps like `2024-01-01T00:00:00Z`, as CoreFoundation requires. Fractional seconds and the expanded `±YYYYYY` years that `build()` writes are still accepted.
