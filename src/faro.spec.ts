import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';

import { JSDOM } from 'jsdom';

import { fetchWithFailureReporting } from './faro-fetch.js';
import {
  configureFaroReporting,
  flushFaroReportingForTests,
  isFaroTestRuntime,
  reportApiCallFailed,
  reportFlowFailed,
  reportFormSubmitFailed,
  resetFaroReportingForTests,
  setFaroSdkLoaderForTests,
  type FaroClientLike,
  type FaroSdkModule,
} from './faro.js';

const COLLECTOR_URL = 'https://faro.example.invalid/collect/test';
const APP_NAME = 'example-app';
const PAGE = 'example-form';
const FARO_SESSION_KEY = 'com.grafana.faro.session';

type CollectorPost = {
  url: string;
  body: {
    events?: Array<{ name?: string; attributes?: Record<string, string> }>;
    meta?: {
      app?: { name?: string; environment?: string };
      session?: { id?: string };
      page?: { url?: string };
    };
    logs?: unknown;
    exceptions?: unknown;
    traces?: unknown;
    measurements?: unknown;
  };
  raw: string;
};

const originalDescriptors = {
  window: Object.getOwnPropertyDescriptor(globalThis, 'window'),
  document: Object.getOwnPropertyDescriptor(globalThis, 'document'),
  location: Object.getOwnPropertyDescriptor(globalThis, 'location'),
  fetch: Object.getOwnPropertyDescriptor(globalThis, 'fetch'),
  localStorage: Object.getOwnPropertyDescriptor(globalThis, 'localStorage'),
  sessionStorage: Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage'),
  faro: Object.getOwnPropertyDescriptor(globalThis, 'faro'),
};

let activeDom: JSDOM | undefined;
let collectorPosts: CollectorPost[] = [];
let importCount = 0;

function restoreGlobals(): void {
  activeDom?.window.close();
  activeDom = undefined;
  for (const [key, descriptor] of Object.entries(originalDescriptors)) {
    if (descriptor === undefined) {
      Reflect.deleteProperty(globalThis, key);
    } else {
      Object.defineProperty(globalThis, key, descriptor);
    }
  }
}

function installDom(url = 'http://localhost/'): { dom: JSDOM; posts: CollectorPost[] } {
  restoreGlobals();
  collectorPosts = [];
  const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { url });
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
  Object.defineProperty(globalThis, 'location', {
    value: dom.window.location,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'localStorage', {
    value: dom.window.localStorage,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'sessionStorage', {
    value: dom.window.sessionStorage,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'fetch', {
    value: async (input: RequestInfo | URL, init?: RequestInit) => {
      const requestUrl = String(input);
      const raw =
        typeof init?.body === 'string'
          ? init.body
          : init?.body
            ? await new Response(init.body).text()
            : '{}';
      collectorPosts.push({
        url: requestUrl,
        body: JSON.parse(raw) as CollectorPost['body'],
        raw,
      });
      return new Response('', { status: 202 });
    },
    configurable: true,
    writable: true,
  });
  return { dom, posts: collectorPosts };
}

function configureExample(): void {
  configureFaroReporting({
    collectorUrl: COLLECTOR_URL,
    appName: APP_NAME,
    productionHostnames: ['app.example.invalid'],
    defaultPage: PAGE,
  });
}

function eventsNamed(name: string): Array<{ name?: string; attributes?: Record<string, string> }> {
  return collectorPosts.flatMap((post) =>
    (post.body.events ?? []).filter((event) => event.name === name),
  );
}

function allEvents(): Array<{ name?: string; attributes?: Record<string, string> }> {
  return collectorPosts.flatMap((post) => post.body.events ?? []);
}

async function waitForEvents(name: string, min = 1, timeoutMs = 2000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (eventsNamed(name).length >= min) {
      await new Promise((resolve) => {
        setTimeout(resolve, 50);
      });
      return;
    }
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
  }
  throw new Error(
    `timed out waiting for ${min} ${name} event(s); got ${JSON.stringify(allEvents())}`,
  );
}

type FakePush = { name: string; attributes: Record<string, string> };

function fakeSdk(pushes: FakePush[]): FaroSdkModule {
  return {
    createFaroClient: (): FaroClientLike => ({
      api: {
        pushEvent(name, attributes) {
          pushes.push({ name, attributes: attributes ?? {} });
        },
      },
    }),
  };
}

afterEach(async () => {
  await flushFaroReportingForTests();
  resetFaroReportingForTests();
  restoreGlobals();
  importCount = 0;
});

describe('Faro collector payload', () => {
  it('posts api_call_failed with the contract attributes and no PII', async () => {
    installDom();
    configureExample();
    reportApiCallFailed(
      'server',
      500,
      '/v1/things/9f9c2b1e-3d4a-4e5f-8a9b-0c1d2e3f4a5b?email=a@example.com#x',
      PAGE,
    );
    await waitForEvents('api_call_failed');
    assert.equal(collectorPosts.length > 0, true);
    assert.equal(collectorPosts[0]?.url, COLLECTOR_URL);
    const apiEvents = eventsNamed('api_call_failed');
    assert.equal(apiEvents.length, 1);
    assert.deepEqual(apiEvents[0]?.attributes, {
      kind: 'server',
      page: PAGE,
      status: '500',
      endpoint: '/v1/things/:id',
    });
    for (const value of Object.values(apiEvents[0]?.attributes ?? {})) {
      assert.equal(typeof value, 'string');
    }
    const payload = collectorPosts[0]?.body;
    assert.equal(payload?.meta?.app?.name, APP_NAME);
    assert.notEqual(payload?.meta?.app?.environment, 'production');
    assert.equal(typeof payload?.meta?.session?.id, 'string');
    assert.ok(payload?.meta?.session?.id);
    const pageUrl = payload?.meta?.page?.url ?? '';
    assert.equal(pageUrl.includes('?'), false);
    assert.equal(pageUrl.includes('#'), false);
    assert.equal(pageUrl, `${globalThis.location.origin}${globalThis.location.pathname}`);
    assert.equal('logs' in (payload ?? {}), false);
    assert.equal('exceptions' in (payload ?? {}), false);
    assert.equal('traces' in (payload ?? {}), false);
    assert.equal('measurements' in (payload ?? {}), false);
    const raw = collectorPosts.map((post) => post.raw).join('\n');
    assert.equal(raw.includes('a@example.com'), false);
    assert.equal(raw.includes('9f9c2b1e'), false);
  });

  it('posts waitlist_submit_failed with exactly three attribute keys', async () => {
    installDom();
    configureExample();
    reportFormSubmitFailed('waitlist', { kind: 'server', page: PAGE, status: 500 });
    await waitForEvents('waitlist_submit_failed');
    const events = eventsNamed('waitlist_submit_failed');
    assert.equal(events.length, 1);
    assert.deepEqual(events[0]?.attributes, { kind: 'server', page: PAGE, status: '500' });
    assert.deepEqual(Object.keys(events[0]?.attributes ?? {}).sort(), ['kind', 'page', 'status']);
  });

  it('posts contact_submit_failed with exactly three attribute keys', async () => {
    installDom();
    configureExample();
    reportFormSubmitFailed('contact', { kind: 'validation', page: PAGE, status: 422 });
    await waitForEvents('contact_submit_failed');
    const events = eventsNamed('contact_submit_failed');
    assert.equal(events.length, 1);
    assert.deepEqual(events[0]?.attributes, { kind: 'validation', page: PAGE, status: '422' });
  });

  it('records at most one session_start from SessionInstrumentation', async () => {
    installDom();
    configureExample();
    reportApiCallFailed('server', 500, '/v1/things/:id', PAGE);
    await waitForEvents('api_call_failed');
    const sessionStarts = eventsNamed('session_start');
    assert.ok(sessionStarts.length <= 1, `session_start count was ${sessionStarts.length}`);
    assert.equal(sessionStarts.length, 1);
  });

  it('sanitises leaked ids, emails and tokens out of the captured payload', async () => {
    installDom();
    configureExample();
    reportApiCallFailed('server', 500, '/v1/leads/123456?email=a@example.com#x', PAGE);
    reportApiCallFailed(
      'server',
      500,
      'https://api.example.invalid/v1/users/7f9c2b1e-3d4a-4e5f-8a9b-0c1d2e3f4a5b/orders?token=abc',
      PAGE,
    );
    reportApiCallFailed('server', 500, '/v1/users/a%40example.com', PAGE);
    await waitForEvents('api_call_failed', 3);
    const endpoints = eventsNamed('api_call_failed').map((event) => event.attributes?.endpoint);
    assert.deepEqual(endpoints, ['/v1/leads/:id', '/v1/users/:id/orders', '/v1/users/:id']);
    const raw = collectorPosts.map((post) => post.raw).join('\n');
    for (const marker of [
      '123456',
      'a@example.com',
      'a%40example.com',
      '7f9c2b1e',
      'token=',
      '?',
      '#',
    ]) {
      assert.equal(raw.includes(marker), false, `payload leaked ${marker}`);
    }
  });

  it('never copies extra caller keys into event attributes', async () => {
    installDom();
    configureExample();
    reportFlowFailed('waitlist_submit', {
      kind: 'server',
      page: PAGE,
      status: 500,
      email: 'a@example.com',
      token: 'secret',
      submissionId: 'sub-1',
    } as { kind: 'server'; page: string; status: number });
    await waitForEvents('waitlist_submit_failed');
    const raw = collectorPosts.map((post) => post.raw).join('\n');
    assert.equal(raw.includes('a@example.com'), false);
    assert.equal(raw.includes('secret'), false);
    assert.equal(raw.includes('sub-1'), false);
    assert.deepEqual(
      Object.keys(eventsNamed('waitlist_submit_failed')[0]?.attributes ?? {}).sort(),
      ['kind', 'page', 'status'],
    );
  });

  it('keeps three identical api_call_failed events when dedupe is off', async () => {
    installDom();
    configureExample();
    reportApiCallFailed('server', 500, '/v1/things/:id', PAGE);
    reportApiCallFailed('server', 500, '/v1/things/:id', PAGE);
    reportApiCallFailed('server', 500, '/v1/things/:id', PAGE);
    await waitForEvents('api_call_failed', 3);
    assert.equal(eventsNamed('api_call_failed').length, 3);
  });

  it('keeps three identical flow events when dedupe is off', async () => {
    installDom();
    configureExample();
    reportFlowFailed('waitlist_submit', { kind: 'server', page: PAGE, status: 500 });
    reportFlowFailed('waitlist_submit', { kind: 'server', page: PAGE, status: 500 });
    reportFlowFailed('waitlist_submit', { kind: 'server', page: PAGE, status: 500 });
    await waitForEvents('waitlist_submit_failed', 3);
    assert.equal(eventsNamed('waitlist_submit_failed').length, 3);
  });

  it('does not expose window.faro and does not persist a Faro session in localStorage', async () => {
    installDom();
    configureExample();
    reportApiCallFailed('server', 500, '/v1/things/:id', PAGE);
    await waitForEvents('api_call_failed');
    assert.equal('faro' in globalThis, false);
    assert.equal((globalThis as { faro?: unknown }).faro, undefined);
    assert.equal((globalThis.window as Window & { faro?: unknown }).faro, undefined);
    assert.equal(globalThis.localStorage.getItem(FARO_SESSION_KEY), null);
  });

  it('uses a non-production environment on localhost even with production hostnames configured', async () => {
    installDom('http://localhost/');
    configureExample();
    reportApiCallFailed('server', 500, '/v1/things/:id', PAGE);
    await waitForEvents('api_call_failed');
    assert.notEqual(collectorPosts[0]?.body.meta?.app?.environment, 'production');
  });

  it('never reports production from the node test runner', async () => {
    assert.equal(isFaroTestRuntime(), true);
    installDom('https://app.example.invalid/app');
    configureFaroReporting({
      collectorUrl: COLLECTOR_URL,
      appName: APP_NAME,
      productionHostnames: ['app.example.invalid'],
      isProductionBuild: true,
    });
    reportApiCallFailed('server', 500, '/v1/things/:id', PAGE);
    await waitForEvents('api_call_failed');
    assert.notEqual(collectorPosts[0]?.body.meta?.app?.environment, 'production');
  });

  it('emits only api_call_failed when reportApiCallFailed has no flow', async () => {
    installDom();
    configureExample();
    reportApiCallFailed('server', 500, '/v1/things/:id', PAGE);
    await waitForEvents('api_call_failed');
    assert.equal(eventsNamed('api_call_failed').length, 1);
    assert.deepEqual(eventsNamed('api_call_failed')[0]?.attributes, {
      kind: 'server',
      page: PAGE,
      status: '500',
      endpoint: '/v1/things/:id',
    });
    assert.equal(eventsNamed('waitlist_submit_failed').length, 0);
  });

  it('emits only <flow>_failed when reportApiCallFailed is given a flow', async () => {
    installDom();
    configureExample();
    reportApiCallFailed('server', 500, '/v1/things/:id', PAGE, 'waitlist_submit');
    await waitForEvents('waitlist_submit_failed');
    const flowEvents = eventsNamed('waitlist_submit_failed');
    assert.equal(flowEvents.length, 1);
    assert.deepEqual(flowEvents[0]?.attributes, {
      kind: 'server',
      page: PAGE,
      status: '500',
    });
    assert.deepEqual(Object.keys(flowEvents[0]?.attributes ?? {}).sort(), [
      'kind',
      'page',
      'status',
    ]);
    assert.equal(eventsNamed('api_call_failed').length, 0);
  });

  it('emits only <flow>_failed from fetchWithFailureReporting when a flow is given', async () => {
    installDom();
    configureExample();
    await fetchWithFailureReporting('https://api.example.invalid/v1/things', undefined, {
      endpoint: '/v1/things/:id',
      page: PAGE,
      flow: 'waitlist_submit',
      fetchImpl: async () => new Response('', { status: 500 }),
    });
    await waitForEvents('waitlist_submit_failed');
    assert.equal(eventsNamed('waitlist_submit_failed').length, 1);
    assert.deepEqual(eventsNamed('waitlist_submit_failed')[0]?.attributes, {
      kind: 'server',
      page: PAGE,
      status: '500',
    });
    assert.equal(eventsNamed('api_call_failed').length, 0);
  });

  it('sends status "0" for a fetch reject through fetchWithFailureReporting', async () => {
    installDom();
    configureExample();
    const networkError = new TypeError('Failed to fetch');
    await assert.rejects(
      () =>
        fetchWithFailureReporting('https://api.example.invalid/v1/things', undefined, {
          endpoint: '/v1/things/:id',
          page: PAGE,
          fetchImpl: async () => {
            throw networkError;
          },
        }),
      (error) => error === networkError,
    );
    await waitForEvents('api_call_failed');
    assert.deepEqual(eventsNamed('api_call_failed')[0]?.attributes, {
      kind: 'network',
      page: PAGE,
      status: '0',
      endpoint: '/v1/things/:id',
    });
  });
});

describe('init config', () => {
  it('initialises a minimal SessionInstrumentation-only Faro config', async () => {
    installDom();
    configureExample();
    reportApiCallFailed('server', 500, '/v1/things/:id', PAGE);
    await waitForEvents('api_call_failed');
    const { getLastFaroInitializeConfig } = await import('./faro-sdk.js');
    const config = getLastFaroInitializeConfig();
    assert.ok(config);
    assert.equal(config.dedupe, false);
    assert.equal(config.preventGlobalExposure, true);
    assert.equal(config.isolate, true);
    assert.deepEqual(config.sessionTracking, {
      enabled: true,
      persistent: false,
      samplingRate: 1,
    });
    assert.equal(config.instrumentations.length, 1);
    const instrumentation = config.instrumentations[0] as { name?: string };
    assert.equal(instrumentation.name, '@grafana/faro-web-sdk:instrumentation-session');
    assert.equal(Object.hasOwn(config, 'getWebInstrumentations'), false);
    assert.equal(
      config.instrumentations.some(
        (item) =>
          typeof item === 'function' &&
          (item as { name?: string }).name === 'getWebInstrumentations',
      ),
      false,
    );
  });
});

describe('invalid flow names', () => {
  it('ignores spaces around a valid flow in both reporters', async () => {
    const pushes: FakePush[] = [];
    setFaroSdkLoaderForTests(async () => fakeSdk(pushes));
    installDom();
    configureExample();
    reportApiCallFailed('server', 500, '/v1/x', PAGE, ' waitlist_submit ');
    reportFlowFailed(' waitlist_submit ', { kind: 'server', page: PAGE, status: 500 });
    await flushFaroReportingForTests();
    assert.deepEqual(
      pushes.map((push) => push.name),
      ['waitlist_submit_failed', 'waitlist_submit_failed'],
    );
  });

  for (const flow of ['Waitlist Submit', 'waitlist_submit_failed', '1st_step']) {
    it(`reports api_call_failed instead of losing the failure for "${flow}"`, async () => {
      const pushes: FakePush[] = [];
      setFaroSdkLoaderForTests(async () => fakeSdk(pushes));
      installDom();
      configureExample();
      reportApiCallFailed('server', 500, '/v1/things/:id', PAGE, flow);
      reportFlowFailed(flow, { kind: 'network', page: PAGE, status: 0 });
      await flushFaroReportingForTests();
      assert.deepEqual(pushes, [
        {
          name: 'api_call_failed',
          attributes: { kind: 'server', page: PAGE, status: '500', endpoint: '/v1/things/:id' },
        },
        {
          name: 'api_call_failed',
          attributes: { kind: 'network', page: PAGE, status: '0', endpoint: '/' },
        },
      ]);
    });
  }
});

describe('never throws', () => {
  it('swallows initializeFaro throwing', async () => {
    installDom();
    setFaroSdkLoaderForTests(async () => ({
      createFaroClient: () => {
        throw new Error('init failed');
      },
    }));
    configureExample();
    assert.doesNotThrow(() => {
      reportApiCallFailed('server', 500, '/v1/x', PAGE);
    });
    await flushFaroReportingForTests();
  });

  it('retries after a rejected SDK import', async () => {
    const pushes: FakePush[] = [];
    let shouldFail = true;
    setFaroSdkLoaderForTests(async () => {
      importCount += 1;
      if (shouldFail) {
        shouldFail = false;
        throw new Error('import failed');
      }
      return fakeSdk(pushes);
    });
    installDom();
    configureExample();
    reportApiCallFailed('server', 500, '/v1/x', PAGE);
    await flushFaroReportingForTests();
    assert.equal(pushes.length, 0);
    reportApiCallFailed('server', 500, '/v1/x', PAGE);
    await flushFaroReportingForTests();
    assert.equal(importCount, 2);
    assert.equal(pushes.length, 1);
  });

  it('does not throw when configureFaroReporting receives junk', () => {
    assert.doesNotThrow(() => {
      configureFaroReporting(undefined as unknown as Parameters<typeof configureFaroReporting>[0]);
    });
    assert.doesNotThrow(() => {
      configureFaroReporting({} as Parameters<typeof configureFaroReporting>[0]);
    });
  });

  it('is a no-op before configuration and for a blank collector URL', async () => {
    const pushes: FakePush[] = [];
    setFaroSdkLoaderForTests(async () => {
      importCount += 1;
      return fakeSdk(pushes);
    });
    assert.doesNotThrow(() => {
      reportApiCallFailed('server', 500, '/v1/x', PAGE);
    });
    configureFaroReporting({
      collectorUrl: '   ',
      appName: APP_NAME,
      productionHostnames: [],
    });
    reportApiCallFailed('server', 500, '/v1/x', PAGE);
    await flushFaroReportingForTests();
    assert.equal(importCount, 0);
    assert.equal(pushes.length, 0);
  });

  it('is a no-op without window', async () => {
    restoreGlobals();
    const pushes: FakePush[] = [];
    // no loader: SSR must not import
    configureExample();
    assert.doesNotThrow(() => {
      reportApiCallFailed('server', 500, '/v1/x', PAGE);
    });
    await flushFaroReportingForTests();
    assert.equal(pushes.length, 0);
  });

  it('does not queue events without window so a later browser init does not flush them', async () => {
    restoreGlobals();
    configureExample();
    for (let index = 0; index < 5; index += 1) {
      reportApiCallFailed('server', 500, '/v1/x', PAGE);
    }
    const pushes: FakePush[] = [];
    setFaroSdkLoaderForTests(async () => fakeSdk(pushes));
    installDom();
    reportApiCallFailed('server', 500, '/v1/x', PAGE);
    await flushFaroReportingForTests();
    assert.equal(pushes.length, 1);
    assert.equal(pushes[0]?.name, 'api_call_failed');
  });

  it('does not reject unhandled when the transport fetch rejects', async () => {
    const rejections: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      rejections.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);
    try {
      installDom();
      Object.defineProperty(globalThis, 'fetch', {
        value: async () => {
          throw new Error('collector down');
        },
        configurable: true,
        writable: true,
      });
      configureExample();
      reportApiCallFailed('server', 500, '/v1/x', PAGE);
      await flushFaroReportingForTests();
      const ok = await fetchWithFailureReporting('https://api.example.invalid/v1/ok', undefined, {
        endpoint: '/v1/ok',
        fetchImpl: async () => new Response('', { status: 200 }),
      });
      assert.equal(ok.status, 200);
      assert.deepEqual(rejections, []);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });
});

describe('lazy loading', () => {
  it('does not import the SDK until the first failure', async () => {
    const pushes: FakePush[] = [];
    setFaroSdkLoaderForTests(async () => {
      importCount += 1;
      return fakeSdk(pushes);
    });
    installDom();
    configureExample();
    assert.equal(importCount, 0);
    reportApiCallFailed('server', 500, '/v1/x', PAGE);
    await flushFaroReportingForTests();
    assert.equal(importCount, 1);
    assert.equal(pushes.length, 1);
  });

  it('does not import on a 200 or 202 response', async () => {
    const pushes: FakePush[] = [];
    setFaroSdkLoaderForTests(async () => {
      importCount += 1;
      return fakeSdk(pushes);
    });
    installDom();
    configureExample();
    const ok = new Response('', { status: 200 });
    const accepted = new Response('', { status: 202 });
    assert.equal(
      await fetchWithFailureReporting('https://api.example.invalid/v1/x', undefined, {
        endpoint: '/v1/x',
        fetchImpl: async () => ok,
      }),
      ok,
    );
    assert.equal(
      await fetchWithFailureReporting('https://api.example.invalid/v1/x', undefined, {
        endpoint: '/v1/x',
        fetchImpl: async () => accepted,
      }),
      accepted,
    );
    await flushFaroReportingForTests();
    assert.equal(importCount, 0);
    assert.equal(pushes.length, 0);
  });

  it('shares one import across three concurrent failures and preserves order', async () => {
    const pushes: FakePush[] = [];
    let resolveImport: ((module: FaroSdkModule) => void) | undefined;
    setFaroSdkLoaderForTests(
      () =>
        new Promise<FaroSdkModule>((resolve) => {
          importCount += 1;
          resolveImport = resolve;
        }),
    );
    installDom();
    configureExample();
    reportApiCallFailed('server', 500, '/v1/a', PAGE);
    reportApiCallFailed('server', 502, '/v1/b', PAGE);
    reportApiCallFailed('server', 503, '/v1/c', PAGE);
    assert.equal(importCount, 1);
    assert.ok(resolveImport);
    resolveImport(fakeSdk(pushes));
    await flushFaroReportingForTests();
    assert.deepEqual(
      pushes.map((push) => push.attributes.status),
      ['500', '502', '503'],
    );
  });
});
