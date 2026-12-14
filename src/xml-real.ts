export function parseXmlReal(text: string): number {
  const value = text.trim();
  if (/^nan$/i.test(value)) return NaN;
  if (/^[+-]?inf(?:inity)?$/i.test(value)) {
    return value.startsWith('-') ? -Infinity : Infinity;
  }
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value)) {
    throw new Error('Invalid plist real');
  }
  return Number(value);
}
