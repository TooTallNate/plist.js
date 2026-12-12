export function parseXmlInteger(text: string): number | bigint {
  const digits = text.trimStart().match(/^[+-]?\d+/)?.[0];
  if (digits === undefined) return NaN;

  const value = Number(digits);
  return Number.isSafeInteger(value) ? value : BigInt(digits);
}
