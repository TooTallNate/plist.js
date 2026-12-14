export function parseXmlDate(text: string): Date {
  const value = text.trim();
  const timestamp = /^(?:\d{4}|[+-]\d{6})-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;
  if (!timestamp.test(value)) throw new Error('Invalid plist date');

  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) {
    throw new Error('Invalid plist date');
  }
  return date;
}
