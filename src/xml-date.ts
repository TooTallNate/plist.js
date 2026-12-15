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

/**
 * Format a `Date` for an XML plist `<date>` element.
 *
 * Apple's XML date format is `YYYY-MM-DDTHH:MM:SSZ` with no fractional
 * seconds: `plutil`, CoreFoundation and Python's `plistlib` refuse to read a
 * `<date>` with a fraction, and they drop it themselves when writing XML. So
 * by default the time is rounded down to the whole second. Pass
 * `keepMilliseconds` to write the milliseconds anyway (only this library
 * and other lenient parsers can read those).
 */
export function formatXmlDate(date: Date, keepMilliseconds = false): string {
  let time = date.getTime();
  if (!keepMilliseconds) time = Math.floor(time / 1000) * 1000;
  return new Date(time).toISOString().replace(/\.000Z$/, 'Z');
}

/**
 * Whether `value` is a `Date`. Unlike `instanceof Date`, this also matches a
 * `Date` from another realm (an iframe, a `vm` context, a worker).
 */
export function isDate(value: unknown): value is Date {
  return Object.prototype.toString.call(value) === '[object Date]';
}
