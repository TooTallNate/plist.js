import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { DOMParser } from '@xmldom/xmldom';
import { build, buildBinary, parse, parseBinary, parseOpenStep } from '../src/index.js';
import { build as buildBrowser, parse as parseBrowser } from '../src/index.browser.js';
import type { PlistValue } from '../src/index.js';

const builders = [
  ['build()', (v: PlistValue) => parse(build(v, { pretty: false }))],
  ['browser build()', (v: PlistValue) => parse(buildBrowser(v, { pretty: false }))],
  ['buildBinary()', (v: PlistValue) => parseBinary(buildBinary(v))],
] as const;

/** A Proxy that records every trap */
function spy<T extends object>(target: T, log: string[]): T {
  return new Proxy(target, {
    get(t, k, r) {
      log.push(`get ${String(k)}`);
      return Reflect.get(t, k, r);
    },
    has(t, k) {
      log.push(`has ${String(k)}`);
      return Reflect.has(t, k);
    },
    ownKeys(t) {
      log.push('ownKeys');
      return Reflect.ownKeys(t);
    },
    getOwnPropertyDescriptor(t, k) {
      log.push(`getOwnPropertyDescriptor ${String(k)}`);
      return Reflect.getOwnPropertyDescriptor(t, k);
    },
  });
}

describe('builders', () => {
  for (const [name, roundTrip] of builders) {
    it(`${name} reads each dict value once`, () => {
      const log: string[] = [];
      expect(roundTrip({ d: spy({ a: 1, b: 'x' }, log) })).toEqual({ d: { a: 1, b: 'x' } });
      expect(log.filter((l) => l.startsWith('get ')).sort()).toEqual(['get a', 'get b']);
    });

    it(`${name} reads an array's length once`, () => {
      const log: string[] = [];
      expect(roundTrip({ a: spy([1, 'x'], log) })).toEqual({ a: [1, 'x'] });
      expect(log.filter((l) => l.startsWith('get ')).sort()).toEqual(['get 0', 'get 1', 'get length']);
    });

    it(`${name} doesn't read Symbol.toStringTag`, () => {
      class Thing {
        a = 1;
        get [Symbol.toStringTag](): string {
          throw new Error('read Symbol.toStringTag');
        }
      }
      expect(roundTrip({ t: new Thing() as unknown as PlistValue })).toEqual({ t: { a: 1 } });
    });
  }

  it('buildBinary() reads a CF$UID value once', () => {
    let reads = 0;
    const notUid = {
      get CF$UID() {
        reads++;
        return 'not a number';
      },
    };
    expect(parseBinary(buildBinary(notUid as unknown as PlistValue))).toEqual({ CF$UID: 'not a number' });
    expect(reads).toBe(1);
  });
});

describe('parsers create dict keys without Object.prototype', () => {
  beforeAll(() => vi.stubGlobal('DOMParser', DOMParser));
  afterAll(() => vi.unstubAllGlobals());

  const xml =
    '<plist><dict><key>polluted</key><string>1</string><key>hasOwnProperty</key><string>2</string>' +
    '</dict></plist>';
  // built before Object.prototype is modified
  const binary = buildBinary({ polluted: '1', hasOwnProperty: '2' } as PlistValue);
  const parsers = [
    ['parse() XML', () => parse(xml)],
    ['browser parse() XML', () => parseBrowser(xml)],
    ['parse() OpenStep', () => parseOpenStep('{ polluted = 1; hasOwnProperty = 2; }')],
    ['parseBinary()', () => parseBinary(binary)],
  ] as const;

  for (const [name, fn] of parsers) {
    it(`${name}: no inherited setter runs, frozen built-ins can be shadowed`, () => {
      const called: string[] = [];
      const setter = (key: string) => ({
        configurable: true,
        set() {
          called.push(key);
        },
      });
      const hasOwnProperty = Object.getOwnPropertyDescriptor(Object.prototype, 'hasOwnProperty')!;
      let result: Record<string, unknown>;
      try {
        Object.defineProperty(Object.prototype, 'polluted', setter('polluted'));
        Object.defineProperty(Object.prototype, 'hasOwnProperty', { ...hasOwnProperty, writable: false });
        result = fn() as Record<string, unknown>;
      } finally {
        delete (Object.prototype as Record<string, unknown>).polluted;
        Object.defineProperty(Object.prototype, 'hasOwnProperty', hasOwnProperty);
      }
      expect(called).toEqual([]);
      expect(Object.getOwnPropertyDescriptor(result, 'polluted')?.value).toBe('1');
      expect(Object.getOwnPropertyDescriptor(result, 'hasOwnProperty')?.value).toBe('2');
    });
  }
});
