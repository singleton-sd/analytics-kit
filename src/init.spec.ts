import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { JSDOM } from 'jsdom';

import { ANALYTICS_HOST_URL, ATTRIBUTION_STORAGE_KEY } from './constants.js';
import { initAnalytics, trackEvent } from './init.js';

const srcDir = path.dirname(fileURLToPath(import.meta.url));
const WEBSITE_ID = 'test-website-id';
const DEFAULT_SCRIPT_SRC = `${ANALYTICS_HOST_URL}/script.js`;

const installedKeys = ['window', 'document', 'fetch'] as const;

function snapshotGlobals(): Map<string, PropertyDescriptor | undefined> {
  return new Map(
    installedKeys.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]),
  );
}

const originalGlobals = snapshotGlobals();
let fetchCalls: unknown[][] = [];
let activeDom: JSDOM | undefined;

function restoreGlobals(): void {
  activeDom?.window.close();
  activeDom = undefined;
  for (const key of installedKeys) {
    const descriptor = originalGlobals.get(key);
    if (descriptor === undefined) {
      Reflect.deleteProperty(globalThis, key);
    } else {
      Object.defineProperty(globalThis, key, descriptor);
    }
  }
}

function installDom(html = '<!doctype html><html><head></head><body></body></html>'): JSDOM {
  restoreGlobals();
  fetchCalls = [];
  const dom = new JSDOM(html, {
    url: 'https://www.example.com/',
  });
  activeDom = dom;
  Object.defineProperty(globalThis, 'window', {
    value: dom.window,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'document', {
    value: dom.window.document,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'fetch', {
    value: (...args: unknown[]) => {
      fetchCalls.push(args);
      return Promise.reject(new Error('tests must not fetch'));
    },
    configurable: true,
    writable: true,
  });
  return dom;
}

function trackerScripts(doc: Document): HTMLScriptElement[] {
  return [...doc.getElementsByTagName('script')].filter((script) =>
    script.hasAttribute('data-website-id'),
  );
}

afterEach(() => {
  restoreGlobals();
  fetchCalls = [];
});

describe('initAnalytics', () => {
  it('injects one deferred tracker script with the default host and website id', () => {
    const dom = installDom();
    assert.doesNotThrow(() => initAnalytics({ websiteId: WEBSITE_ID }));
    const scripts = trackerScripts(dom.window.document);
    assert.equal(scripts.length, 1);
    const script = scripts[0]!;
    assert.equal(script.getAttribute('src'), DEFAULT_SCRIPT_SRC);
    assert.equal(script.getAttribute('data-website-id'), WEBSITE_ID);
    assert.equal(script.defer, true);
    assert.equal(script.hasAttribute('data-domains'), false);
    assert.equal(script.hasAttribute('data-auto-track'), false);
    assert.equal(script.parentNode, dom.window.document.head);
    assert.deepEqual(fetchCalls, []);
  });

  it('adds data-domains and data-auto-track only when those options are passed', () => {
    const dom = installDom();
    initAnalytics({
      websiteId: WEBSITE_ID,
      hostUrl: 'https://tracker.test/',
      domains: 'www.example.com,example.com',
      autoTrack: false,
    });
    const script = trackerScripts(dom.window.document)[0]!;
    assert.equal(script.getAttribute('src'), 'https://tracker.test/script.js');
    assert.equal(script.getAttribute('data-website-id'), WEBSITE_ID);
    assert.equal(script.getAttribute('data-domains'), 'www.example.com,example.com');
    assert.equal(script.getAttribute('data-auto-track'), 'false');
    assert.equal(script.defer, true);
    assert.deepEqual(fetchCalls, []);
  });

  it('sets data-auto-track true when that option is given', () => {
    const dom = installDom();
    initAnalytics({ websiteId: WEBSITE_ID, autoTrack: true });
    const script = trackerScripts(dom.window.document)[0]!;
    assert.equal(script.getAttribute('data-auto-track'), 'true');
    assert.equal(script.hasAttribute('data-domains'), false);
  });

  it('is idempotent: a second call does not add a second tag', () => {
    const dom = installDom();
    initAnalytics({ websiteId: WEBSITE_ID });
    initAnalytics({ websiteId: 'another-website-id', autoTrack: false, domains: 'example.com' });
    const scripts = trackerScripts(dom.window.document);
    assert.equal(scripts.length, 1);
    assert.equal(scripts[0]!.getAttribute('data-website-id'), WEBSITE_ID);
    assert.equal(scripts[0]!.hasAttribute('data-auto-track'), false);
    assert.equal(scripts[0]!.hasAttribute('data-domains'), false);
  });

  it('is a no-op when websiteId is empty or missing', () => {
    const dom = installDom();
    assert.doesNotThrow(() => initAnalytics({ websiteId: '' }));
    assert.doesNotThrow(() => initAnalytics({ websiteId: '   ' }));
    assert.doesNotThrow(() =>
      initAnalytics({ websiteId: undefined as unknown as string, hostUrl: ANALYTICS_HOST_URL }),
    );
    assert.equal(trackerScripts(dom.window.document).length, 0);
    assert.deepEqual(fetchCalls, []);
  });

  it('is a no-op without window or document and never throws', () => {
    restoreGlobals();
    assert.equal(globalThis.window, undefined);
    assert.doesNotThrow(() => initAnalytics({ websiteId: WEBSITE_ID }));

    Object.defineProperty(globalThis, 'window', {
      value: {},
      configurable: true,
      writable: true,
    });
    assert.doesNotThrow(() => initAnalytics({ websiteId: WEBSITE_ID }));
  });

  it('strips PII query params from payload url and referrer and keeps utm_source', () => {
    const dom = installDom();
    initAnalytics({ websiteId: WEBSITE_ID });
    const script = trackerScripts(dom.window.document)[0]!;
    const hookName = script.getAttribute('data-before-send');
    assert.ok(hookName);
    assert.equal(script.hasAttribute('data-exclude-search'), false);
    const hook = (dom.window as unknown as Record<string, unknown>)[hookName];
    assert.equal(typeof hook, 'function');
    const result = (
      hook as (type: string, payload: Record<string, unknown>) => Record<string, unknown>
    )('event', {
      website: WEBSITE_ID,
      hostname: 'www.example.com',
      url: 'https://www.example.com/signup?email=alex.taylor@example.com&name=Alex&phone=%2B15555550100&utm_source=newsletter',
      referrer:
        'https://ads.example.com/c?email=sam.lee@example.com&name=Sam&phone=5550100&utm_source=newsletter',
    });
    assert.equal(result.url, 'https://www.example.com/signup?utm_source=newsletter');
    assert.equal(result.referrer, 'https://ads.example.com/c?utm_source=newsletter');
    assert.equal(result.website, WEBSITE_ID);
    assert.equal(result.hostname, 'www.example.com');
    assert.deepEqual(fetchCalls, []);
  });

  it('drops fragment PII from payload url and from the next pageview referrer', () => {
    const dom = installDom();
    initAnalytics({ websiteId: WEBSITE_ID });
    const script = trackerScripts(dom.window.document)[0]!;
    const hookName = script.getAttribute('data-before-send');
    assert.ok(hookName);
    const hook = (dom.window as unknown as Record<string, unknown>)[hookName] as (
      type: string,
      payload: Record<string, unknown>,
    ) => Record<string, unknown>;
    const result = hook('event', {
      url: 'https://www.example.com/signup?utm_source=newsletter#access_token=secret&email=a@b.com',
      referrer: '/prev?utm_source=newsletter#access_token=secret&email=a@b.com',
    });
    assert.equal(result.url, 'https://www.example.com/signup?utm_source=newsletter');
    assert.equal(result.referrer, '/prev?utm_source=newsletter');
    assert.deepEqual(fetchCalls, []);
  });

  it('clears userinfo from the pageview url', () => {
    const dom = installDom();
    initAnalytics({ websiteId: WEBSITE_ID });
    const script = trackerScripts(dom.window.document)[0]!;
    const hookName = script.getAttribute('data-before-send');
    assert.ok(hookName);
    const hook = (dom.window as unknown as Record<string, unknown>)[hookName] as (
      type: string,
      payload: Record<string, unknown>,
    ) => Record<string, unknown>;
    const result = hook('event', {
      url: 'https://u:pw@www.example.com/signup?utm_source=newsletter',
    });
    assert.equal(result.url, 'https://www.example.com/signup?utm_source=newsletter');
    assert.deepEqual(fetchCalls, []);
  });

  it('registers the before-send hook before the tracker script is appended', () => {
    const dom = installDom();
    const head = dom.window.document.head;
    const originalAppend = head.appendChild.bind(head);
    let hookAtAppend: unknown;
    let hookNameAtAppend: string | null = null;
    head.appendChild = ((node: Node) => {
      if (
        node.nodeName === 'SCRIPT' &&
        (node as HTMLScriptElement).hasAttribute('data-website-id')
      ) {
        hookNameAtAppend = (node as HTMLScriptElement).getAttribute('data-before-send');
        hookAtAppend =
          hookNameAtAppend === null
            ? undefined
            : (dom.window as unknown as Record<string, unknown>)[hookNameAtAppend];
      }
      return originalAppend(node);
    }) as typeof head.appendChild;
    initAnalytics({ websiteId: WEBSITE_ID });
    assert.ok(hookNameAtAppend);
    assert.equal(typeof hookAtAppend, 'function');
    assert.deepEqual(fetchCalls, []);
  });

  it('falls back to data-exclude-search and data-exclude-hash when the before-send hook cannot be installed', () => {
    const dom = installDom();
    Object.preventExtensions(dom.window);
    initAnalytics({ websiteId: WEBSITE_ID });
    const script = trackerScripts(dom.window.document)[0]!;
    assert.equal(script.getAttribute('data-exclude-search'), 'true');
    assert.equal(script.getAttribute('data-exclude-hash'), 'true');
    assert.equal(script.hasAttribute('data-before-send'), false);
    assert.deepEqual(fetchCalls, []);
  });

  it('does not read or write first-touch attribution', () => {
    const dom = installDom();
    const stored = JSON.stringify({ v: 1, utmSource: 'keep' });
    dom.window.localStorage.setItem(ATTRIBUTION_STORAGE_KEY, stored);
    initAnalytics({ websiteId: WEBSITE_ID });
    assert.equal(dom.window.localStorage.getItem(ATTRIBUTION_STORAGE_KEY), stored);
    assert.equal(dom.window.localStorage.length, 1);
  });

  it('does not throw when the document rejects script injection', () => {
    installDom();
    Object.defineProperty(globalThis.window.document, 'createElement', {
      value() {
        throw new Error('blocked');
      },
    });
    assert.doesNotThrow(() => initAnalytics({ websiteId: WEBSITE_ID }));
  });

  it('does not import attribution or fetch the tracker from source', () => {
    const source = readFileSync(path.join(srcDir, 'init.js'), 'utf8');
    const constants = readFileSync(path.join(srcDir, 'constants.js'), 'utf8');
    assert.doesNotMatch(source, /from '\.\/attribution\.js'/);
    assert.doesNotMatch(source, /\bfetch\s*\(/);
    assert.match(source, /ANALYTICS_SCRIPT_PATH/);
    assert.match(source, /data-website-id/);
    assert.match(constants, /\/script\.js/);
  });
});

describe('trackEvent', () => {
  it('calls window.umami.track when it exists', () => {
    const dom = installDom();
    const calls: unknown[][] = [];
    Object.defineProperty(dom.window, 'umami', {
      value: {
        track: (...args: unknown[]) => {
          calls.push(args);
        },
      },
      configurable: true,
    });
    assert.doesNotThrow(() => trackEvent('signup-click', { plan: 'waitlist' }));
    assert.doesNotThrow(() => trackEvent('page-ready'));
    assert.deepEqual(calls, [['signup-click', { plan: 'waitlist' }], ['page-ready']]);
  });

  it('is a no-op without window.umami and never throws', () => {
    installDom();
    assert.doesNotThrow(() => trackEvent('signup-click', { plan: 'waitlist' }));

    restoreGlobals();
    assert.equal(globalThis.window, undefined);
    assert.doesNotThrow(() => trackEvent('signup-click'));
  });

  it('is a no-op when umami.track throws', () => {
    const dom = installDom();
    Object.defineProperty(dom.window, 'umami', {
      value: {
        track() {
          throw new Error('tracker failed');
        },
      },
      configurable: true,
    });
    assert.doesNotThrow(() => trackEvent('signup-click'));
  });
});
