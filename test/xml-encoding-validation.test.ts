import { DOMParser } from '@xmldom/xmldom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parse as parseNode } from '../src/parse.js';
import { parse as parseBrowser } from '../src/parse.browser.js';

describe.each([
  ['Node', parseNode],
  ['browser', parseBrowser],
] as const)('%s XML validation', (_, parse) => {
  beforeEach(() => vi.stubGlobal('DOMParser', DOMParser));
  afterEach(() => vi.unstubAllGlobals());

  it('rejects XML declaring an unknown encoding', () => {
    expect(() => parse('<?xml version="1.0" encoding="BogusEncoding"?><plist></plist>'))
      .toThrow();
  });

  it.each(['UTF-8', 'UTF-16', 'UTF-32'])('accepts XML declaring %s', encoding => {
    expect(parse(`<?xml version="1.0" encoding="${encoding}"?><plist><true/></plist>`))
      .toBe(true);
  });
});
