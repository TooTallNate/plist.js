export function parseXmlDate(text: string): Date {
  const value = text.trim();
  const match = /^((?:\d{4}|[+-]\d{6})-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.\d+)?Z$/.exec(value);
  if (!match) throw new Error('Invalid plist date');

  const date = new Date(value);
  if (!Number.isFinite(date.getTime()) || !date.toISOString().startsWith(match[1] + '.')) {
    throw new Error('Invalid plist date');
  }
  return date;
}
