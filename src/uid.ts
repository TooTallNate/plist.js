/**
 * If `value` is a legacy `{ UID: n }` object, the form `parseBinary()` returned
 * for a binary plist UID before v6, return `n`. Only integers from 0 to
 * `UINT32_MAX` count, like CoreFoundation's 32-bit UIDs.
 *
 * @deprecated `parseBinary()` now returns `{ "CF$UID": n }`, which needs no
 * special handling. `{ UID: n }` is still accepted when building.
 */
export function plistUid(value: object): number | undefined {
  const keys = Object.keys(value);
  if (keys.length !== 1 || keys[0] !== 'UID') return undefined;
  const uid = (value as { UID: unknown }).UID;
  return typeof uid === 'number' && Number.isInteger(uid) && uid >= 0 && uid <= 0xffffffff
    ? uid
    : undefined;
}
