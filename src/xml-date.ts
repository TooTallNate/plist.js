// CoreFoundation's `parseDateTag()` grammar: an optionally negative year of
// any length, then two digits for each other field, and nothing else.
const CF_DATE = /^(-)?(\d+)-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)Z$/;

// Forms plist.js has always read that CoreFoundation doesn't: surrounding
// whitespace, fractional seconds (`build()` with `dateMilliseconds`) and
// ISO 8601 extended years (`+010000`)
const LEGACY_DATE = /^(?:\d{4}|[+-]\d{6})-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;

/** Parse the text of an XML plist `<date>` into a time value (ms since the epoch) */
export function parseXmlDate(text: string): number {
  const match = CF_DATE.exec(text);
  let time: number;
  if (match) {
    // Like CoreFoundation, out-of-range fields roll over (a leap second
    // `23:59:60` is midnight, month 13 is January of the next year)
    const [, minus, year, month, day, hours, minutes, seconds] = match;
    const date = new Date(0);
    date.setUTCFullYear((minus ? -1 : 1) * Number(year), Number(month) - 1, Number(day));
    time = date.setUTCHours(Number(hours), Number(minutes), Number(seconds), 0);
  } else {
    const value = text.trim();
    time = LEGACY_DATE.test(value) ? Date.parse(value) : NaN;
  }
  if (!Number.isFinite(time)) {
    throw new Error('Invalid plist date');
  }
  return time;
}

/**
 * Format the time value of a `Date` for an XML plist `<date>` element.
 *
 * Apple's XML date format is `YYYY-MM-DDTHH:MM:SSZ` with no fractional
 * seconds: `plutil`, CoreFoundation and Python's `plistlib` refuse to read a
 * `<date>` with a fraction, and they drop it themselves when writing XML. So
 * by default the time is rounded down to the whole second. Pass
 * `keepMilliseconds` to write the milliseconds anyway (only this library
 * and other lenient parsers can read those).
 *
 * The year is written like CoreFoundation (`%04d`): `10000`, `0099` and
 * `-100`, not ISO 8601's `+010000` and `-000100`, which macOS can't read.
 */
export function formatXmlDate(time: number, keepMilliseconds = false): string {
  if (!keepMilliseconds) time = Math.floor(time / 1000) * 1000;
  const date = new Date(time);
  const iso = date.toISOString();
  const year = date.getUTCFullYear();
  const cfYear = year < 0 ? `-${String(-year).padStart(3, '0')}` : String(year).padStart(4, '0');
  return (cfYear + iso.slice(iso.indexOf('-', 1))).replace(/\.000Z$/, 'Z');
}
