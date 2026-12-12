export function parseXmlReal(text: string): number {
  const value = text.trim();
  if (/^nan$/i.test(value)) return NaN;
  if (/^[+-]?inf(?:inity)?$/i.test(value)) {
    return value.startsWith('-') ? -Infinity : Infinity;
  }
  return parseFloat(value);
}
