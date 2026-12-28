import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  ATTRIBUTION_MAX_AGE_MS,
  ATTRIBUTION_STORAGE_KEY,
  LANDING_PAGE_MAX,
  REFERRER_MAX,
  UTM_FIELD_MAX,
} from './constants.js';
import { capture, get } from './attribution.js';
import {
  SAMPLE_CAPTURED_AT,
  SAMPLE_DOCUMENT_REFERRER,
  SAMPLE_FIRST_TOUCH_HREF,
  SAMPLE_STORED_ATTRIBUTION,
} from './fixtures.js';
import { memoryStorage } from './memory-storage.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Unpaired UTF-16 surrogate: high not followed by low, or low not preceded by high. */
const UNPAIRED_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

describe('attribution capture/get', () => {
  it('stores the first-touch sample under ssd:attribution', () => {
    const storage = memoryStorage();
    const now = new Date(SAMPLE_CAPTURED_AT);
    const stored = capture({
      storage,
      now,
      href: SAMPLE_FIRST_TOUCH_HREF,
      referrer: SAMPLE_DOCUMENT_REFERRER,
    });
    assert.deepEqual(stored, SAMPLE_STORED_ATTRIBUTION);
    assert.equal(
      storage.getItem(ATTRIBUTION_STORAGE_KEY),
      JSON.stringify(SAMPLE_STORED_ATTRIBUTION),
    );
    const record = JSON.parse(storage.getItem(ATTRIBUTION_STORAGE_KEY) ?? 'null') as {
      v: number;
      capturedAt: string;
    };
    assert.equal(record.v, 1);
    assert.equal(record.capturedAt, '2026-11-28T02:11:00.000Z');
    assert.match(record.capturedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });

  it('keeps first touch 89 days later when a later URL has different UTMs', () => {
    const storage = memoryStorage();
    const now = new Date(SAMPLE_CAPTURED_AT);
    capture({
      storage,
      now,
      href: SAMPLE_FIRST_TOUCH_HREF,
      referrer: SAMPLE_DOCUMENT_REFERRER,
    });
    const later = new Date(now.getTime() + 89 * DAY_MS);
    const second = capture({
      storage,
      now: later,
      href: 'https://www.singletonsd.com/other/?utm_source=later&utm_medium=cpc',
      referrer: 'https://example.com/ref/?q=1#x',
    });
    assert.deepEqual(second, SAMPLE_STORED_ATTRIBUTION);
    assert.deepEqual(get({ storage, now: later }), SAMPLE_STORED_ATTRIBUTION);
  });

  it('overwrites when capturedAt is older than 90 days', () => {
    const storage = memoryStorage();
    const now = new Date(SAMPLE_CAPTURED_AT);
    capture({
      storage,
      now,
      href: SAMPLE_FIRST_TOUCH_HREF,
      referrer: SAMPLE_DOCUMENT_REFERRER,
    });
    const expired = new Date(now.getTime() + ATTRIBUTION_MAX_AGE_MS + 1000);
    const next = capture({
      storage,
      now: expired,
      href: 'https://www.singletonsd.com/other/?utm_source=later&utm_medium=cpc',
      referrer: 'https://example.com/ref/?q=1#x',
    });
    assert.equal(next?.utmSource, 'later');
    assert.equal(next?.utmMedium, 'cpc');
    assert.equal(next?.capturedAt, expired.toISOString());
    assert.equal(next?.v, 1);
  });

  it('trims then truncates utm* to 150 and landingPage/referrer to 500', () => {
    const storage = memoryStorage();
    const utm = `  ${'u'.repeat(UTM_FIELD_MAX + 20)}  `;
    const stored = capture({
      storage,
      href: `https://www.singletonsd.com/x?utm_source=${encodeURIComponent(utm)}&utm_medium=${encodeURIComponent(utm)}&utm_campaign=${encodeURIComponent(utm)}&utm_content=${encodeURIComponent(utm)}&utm_term=${encodeURIComponent(utm)}`,
    });
    assert.equal(stored?.utmSource?.length, UTM_FIELD_MAX);
    assert.equal(stored?.utmMedium?.length, UTM_FIELD_MAX);
    assert.equal(stored?.utmCampaign?.length, UTM_FIELD_MAX);
    assert.equal(stored?.utmContent?.length, UTM_FIELD_MAX);
    assert.equal(stored?.utmTerm?.length, UTM_FIELD_MAX);

    const longLanding = capture({
      storage: memoryStorage(),
      href: `https://www.singletonsd.com/${'p'.repeat(LANDING_PAGE_MAX + 20)}`,
    });
    assert.equal(longLanding?.landingPage?.length, LANDING_PAGE_MAX);

    const longReferrer = capture({
      storage: memoryStorage(),
      href: 'https://www.singletonsd.com/x',
      referrer: `https://example.com/${'r'.repeat(REFERRER_MAX + 20)}?q=1#frag`,
    });
    assert.equal(longReferrer?.referrer?.length, REFERRER_MAX);
  });

  it('omits empty utmTerm from storage', () => {
    const storage = memoryStorage();
    const stored = capture({
      storage,
      href: 'https://www.singletonsd.com/x/?utm_source=newsletter&utm_term=%20',
    });
    assert.equal(stored?.utmSource, 'newsletter');
    assert.equal(stored && 'utmTerm' in stored, false);
  });

  it('re-sanitises a stored landingPage with userinfo and PII params on get', () => {
    const now = new Date(SAMPLE_CAPTURED_AT);
    const storage = memoryStorage({
      [ATTRIBUTION_STORAGE_KEY]: JSON.stringify({
        v: 1,
        capturedAt: SAMPLE_CAPTURED_AT,
        utmSource: 'newsletter',
        landingPage:
          'https://user:secret@www.example.com/signup/?utm_source=newsletter&email=alex.taylor@example.com',
      }),
    });
    const record = get({ storage, now });
    assert.equal(record?.landingPage, 'https://www.example.com/signup/?utm_source=newsletter');
    assert.equal(record?.utmSource, 'newsletter');
    assert.equal(record?.capturedAt, SAMPLE_CAPTURED_AT);
  });

  it('writes the cleaned record back to storage on get', () => {
    const now = new Date(SAMPLE_CAPTURED_AT);
    const storage = memoryStorage({
      [ATTRIBUTION_STORAGE_KEY]: JSON.stringify({
        v: 1,
        capturedAt: SAMPLE_CAPTURED_AT,
        landingPage: 'https://user:secret@www.example.com/?utm_source=n&user_email=alex',
        referrer: 'https://user:secret@www.example.org/from?email=alex#x',
      }),
    });
    const record = get({ storage, now });
    const raw = storage.getItem(ATTRIBUTION_STORAGE_KEY);
    assert.ok(raw);
    assert.deepEqual(JSON.parse(raw), {
      v: 1,
      capturedAt: SAMPLE_CAPTURED_AT,
      landingPage: 'https://www.example.com/?utm_source=n',
      referrer: 'https://www.example.org/from',
    });
    assert.deepEqual(JSON.parse(raw), record);
  });

  it('does not write on get when the stored record is already clean', () => {
    let writes = 0;
    const inner = memoryStorage();
    const storage = {
      ...inner,
      setItem(key: string, value: string): void {
        writes += 1;
        inner.setItem(key, value);
      },
    };
    const options = {
      storage,
      now: new Date(SAMPLE_CAPTURED_AT),
      href: SAMPLE_FIRST_TOUCH_HREF,
      referrer: SAMPLE_DOCUMENT_REFERRER,
    };
    capture(options);
    assert.equal(writes, 1);
    assert.deepEqual(get(options), SAMPLE_STORED_ATTRIBUTION);
    assert.equal(writes, 1);
  });

  it('returns the cleaned record when writing it back throws', () => {
    const stored = JSON.stringify({
      v: 1,
      capturedAt: SAMPLE_CAPTURED_AT,
      landingPage: 'https://www.example.com/?email=alex',
    });
    const storage = {
      getItem: (): string => stored,
      setItem(): void {
        throw new Error('quota');
      },
      removeItem: (): void => undefined,
    };
    assert.equal(
      get({ storage, now: new Date(SAMPLE_CAPTURED_AT) })?.landingPage,
      'https://www.example.com/',
    );
  });

  it('heals a stored utmSource that ends on a lone high surrogate', () => {
    const now = new Date(SAMPLE_CAPTURED_AT);
    const poisoned = `${'n'.repeat(UTM_FIELD_MAX - 1)}\uD83D`;
    assert.equal(UNPAIRED_SURROGATE.test(poisoned), true);
    const storage = memoryStorage({
      [ATTRIBUTION_STORAGE_KEY]: JSON.stringify({
        v: 1,
        capturedAt: SAMPLE_CAPTURED_AT,
        utmSource: poisoned,
        landingPage: 'https://www.example.com/signup',
      }),
    });
    const record = get({ storage, now });
    assert.ok(record?.utmSource);
    assert.equal(UNPAIRED_SURROGATE.test(record.utmSource), false);
    assert.ok(record.utmSource.length <= UTM_FIELD_MAX);
    assert.equal(record.utmSource.startsWith('n'.repeat(UTM_FIELD_MAX - 1)), true);
    assert.equal(record.capturedAt, SAMPLE_CAPTURED_AT);
    assert.equal(record.landingPage, 'https://www.example.com/signup');
  });

  it('omits a stored javascript: landingPage on get and keeps other fields', () => {
    const now = new Date(SAMPLE_CAPTURED_AT);
    const storage = memoryStorage({
      [ATTRIBUTION_STORAGE_KEY]: JSON.stringify({
        v: 1,
        capturedAt: SAMPLE_CAPTURED_AT,
        utmSource: 'newsletter',
        landingPage: 'javascript:alert(1)',
        referrer: 'https://www.example.com/from',
      }),
    });
    const record = get({ storage, now });
    assert.ok(record);
    assert.equal('landingPage' in record, false);
    assert.equal(record.referrer, 'https://www.example.com/from');
    assert.equal(record.utmSource, 'newsletter');
  });

  it('does not throw and get() is null without window or storage', () => {
    assert.doesNotThrow(() => capture());
    assert.doesNotThrow(() => get());
    assert.equal(get(), null);
    assert.equal(capture({ storage: null, href: 'https://www.singletonsd.com/' }), null);
    assert.equal(get({ storage: null }), null);
  });

  it('does not throw when localStorage is missing or throwing', () => {
    const throwing = {
      getItem(): string {
        throw new Error('blocked');
      },
      setItem(): void {
        throw new Error('blocked');
      },
      removeItem(): void {
        throw new Error('blocked');
      },
    };
    assert.doesNotThrow(() =>
      capture({ storage: throwing, href: 'https://www.singletonsd.com/x' }),
    );
    assert.equal(get({ storage: throwing }), null);
    assert.equal(get({ storage: memoryStorage({ [ATTRIBUTION_STORAGE_KEY]: 'not-json' }) }), null);
  });

  it('treats unsupported or invalid metadata as unreadable and replaceable', () => {
    const now = new Date(SAMPLE_CAPTURED_AT);
    const href = 'https://www.singletonsd.com/x/?utm_source=fresh';
    const invalidRecords = [
      { v: 2, capturedAt: SAMPLE_CAPTURED_AT, utmSource: 'stale' },
      { v: 1, utmSource: 'stale' },
      { v: 1, capturedAt: 'not-a-date', utmSource: 'stale' },
    ];
    for (const invalid of invalidRecords) {
      const storage = memoryStorage({
        [ATTRIBUTION_STORAGE_KEY]: JSON.stringify(invalid),
      });
      assert.equal(get({ storage, now }), null);
      const next = capture({ storage, now, href });
      assert.equal(next?.utmSource, 'fresh');
      assert.equal(next?.v, 1);
      assert.equal(next?.capturedAt, SAMPLE_CAPTURED_AT);
    }
  });

  it('ignores server-global localStorage when window is missing', () => {
    const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    const storage = memoryStorage({
      [ATTRIBUTION_STORAGE_KEY]: JSON.stringify(SAMPLE_STORED_ATTRIBUTION),
    });
    Reflect.deleteProperty(globalThis, 'window');
    Object.defineProperty(globalThis, 'localStorage', {
      value: storage,
      configurable: true,
      writable: true,
    });
    try {
      assert.equal(get(), null);
      assert.equal(
        capture({ href: 'https://www.singletonsd.com/x', now: new Date(SAMPLE_CAPTURED_AT) }),
        null,
      );
      assert.equal(
        storage.getItem(ATTRIBUTION_STORAGE_KEY),
        JSON.stringify(SAMPLE_STORED_ATTRIBUTION),
      );
    } finally {
      if (previousWindow) {
        Object.defineProperty(globalThis, 'window', previousWindow);
      } else {
        Reflect.deleteProperty(globalThis, 'window');
      }
      if (previousStorage) {
        Object.defineProperty(globalThis, 'localStorage', previousStorage);
      } else {
        Reflect.deleteProperty(globalThis, 'localStorage');
      }
    }
  });
});
