---
"plist": minor
---

Add `jsonReplacer` and `createJsonReplacer()`, replacers for `JSON.stringify()` that can write any parsed plist. A `bigint` becomes a decimal string (or an exact JSON number with `createJsonReplacer({ bigint: 'number' })`, using `JSON.rawJSON()`), and `<data>` becomes a base64 string instead of `{"0":222,"1":173,…}`.

```ts
JSON.stringify(parse(xml), jsonReplacer);
```
