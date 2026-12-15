/**
 * If `value` is a `{ UID: n }` object, the form `parseBinary()` returns for a
 * binary plist UID, return `n`. Only integers from 0 to `UINT32_MAX` count,
 * like CoreFoundation's 32-bit UIDs.
 */
export function plistUid(value: object): number | undefined {
  const keys = Object.keys(value);
  if (keys.length !== 1 || keys[0] !== 'UID') return undefined;
  const uid = (value as { UID: unknown }).UID;
  return typeof uid === 'number' && Number.isInteger(uid) && uid >= 0 && uid <= 0xffffffff
    ? uid
    : undefined;
}
