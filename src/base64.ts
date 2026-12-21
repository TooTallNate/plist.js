// Captured at load, so built-ins patched later are never called
const fromCharCode = String.fromCharCode;
const apply = Reflect.apply;

const CHUNK_SIZE = 0x8000;

/**
 * Encode bytes as base64. The bytes are copied in chunks into a buffer of
 * our own, so no method of the input is called, and large data doesn't build
 * the binary string one character at a time or overflow the argument limit.
 */
export function encodeBase64(bytes: Uint8Array): string {
  const length = bytes.length;
  let binary = '';
  let chunk = new Uint16Array(Math.min(CHUNK_SIZE, length));
  for (let start = 0; start < length; start += CHUNK_SIZE) {
    const size = Math.min(CHUNK_SIZE, length - start);
    if (size !== chunk.length) chunk = new Uint16Array(size);
    for (let i = 0; i < size; i++) chunk[i] = bytes[start + i];
    binary += apply(fromCharCode, null, chunk as unknown as number[]);
  }
  return btoa(binary);
}

/** Decode a base64 string into bytes */
export function decodeBase64(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}
