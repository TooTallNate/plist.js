/**
 * Decode the bytes of a text plist (XML or OpenStep) like CoreFoundation's
 * `encodingForXMLData()`: a byte order mark wins, then UTF-16 without a BOM
 * (a zero in the first two bytes), then the `encoding` of an XML declaration,
 * and UTF-8 otherwise. An encoding no decoder knows throws, like
 * CoreFoundation's "Encountered unknown encoding".
 */
export function decodeText(bytes: Uint8Array): string {
  const [b0, b1, b2] = bytes;
  if (b0 === 0xef && b1 === 0xbb && b2 === 0xbf) return decode('utf-8', bytes);
  if (b0 === 0xfe && b1 === 0xff) return decode('utf-16be', bytes);
  if (b0 === 0xff && b1 === 0xfe) return decode('utf-16le', bytes);
  if (bytes.length >= 2 && b0 === 0) return decode('utf-16be', bytes);
  if (bytes.length >= 2 && b1 === 0) return decode('utf-16le', bytes);
  return decode(declaredEncoding(bytes) ?? 'utf-8', bytes);
}

/** The `encoding` of an XML declaration at the start of `bytes`, if any */
function declaredEncoding(bytes: Uint8Array): string | undefined {
  // The declaration is ASCII in every encoding this can apply to, and short
  let head = '';
  for (let i = 0; i < bytes.length && i < 256; i++) head += String.fromCharCode(bytes[i]);
  const match = /^\s*<\?xml[^>]*?\sencoding\s*=\s*(["'])([^"']*)\1/.exec(head);
  return match?.[2];
}

function decode(encoding: string, bytes: Uint8Array): string {
  let decoder: TextDecoder;
  try {
    decoder = new TextDecoder(encoding);
  } catch {
    throw new Error(`Encountered unknown encoding (${encoding})`);
  }
  return decoder.decode(bytes);
}
