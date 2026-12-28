import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';

import { JSDOM } from 'jsdom';

import { FORBIDDEN_BODY_TIMEOUT_MS, fetchWithFailureReporting } from './faro-fetch.js';
import {
  configureFaroReporting,
  flushFaroReportingForTests,
  resetFaroReportingForTests,
  setFaroSdkLoaderForTests,
  type FaroClientLike,
  type FaroSdkModule,
} from './faro.js';

type FakePush = { name: string; attributes: Record<string, string> };

const PAGE = 'example-form';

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

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
const originalLocation = Object.getOwnPropertyDescriptor(globalThis, 'location');
let activeDom: JSDOM | undefined;

function restoreDom(): void {
  activeDom?.window.close();
  activeDom = undefined;
  for (const [key, descriptor] of [
    ['window', originalWindow],
    ['document', originalDocument],
    ['location', originalLocation],
  ] as const) {
    if (descriptor === undefined) {
      Reflect.deleteProperty(globalThis, key);
    } else {
      Object.defineProperty(globalThis, key, descriptor);
    }
  }
}

function installWindow(): void {
  restoreDom();
  const dom = new JSDOM('<!doctype html><html></html>', { url: 'http://localhost/' });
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
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function waitUntilAborted(signal: AbortSignal): Promise<void> {
  if (signal.aborted) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    // AbortSignal.timeout() unrefs its timer; keep a ref'd fallback so the
    // test runner does not drain the event loop before abort fires.
    const fallback = setTimeout(() => {
      reject(new Error('AbortSignal.timeout did not abort'));
    }, 100);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(fallback);
        resolve();
      },
      { once: true },
    );
  });
}

async function configureAndLoad(pushes: FakePush[]): Promise<void> {
  setFaroSdkLoaderForTests(async () => fakeSdk(pushes));
  installWindow();
  configureFaroReporting({
    collectorUrl: 'https://faro.example.invalid/collect/test',
    appName: 'example-app',
    productionHostnames: [],
    defaultPage: PAGE,
  });
}

afterEach(async () => {
  await flushFaroReportingForTests();
  resetFaroReportingForTests();
  restoreDom();
});

describe('fetchWithFailureReporting', () => {
  it('returns the identical Response on success', async () => {
    const pushes: FakePush[] = [];
    await configureAndLoad(pushes);
    const response = new Response('', { status: 200 });
    const result = await fetchWithFailureReporting('https://api.example.invalid/v1/x', undefined, {
      endpoint: '/v1/x',
      fetchImpl: async () => response,
    });
    assert.equal(result, response);
    await flushFaroReportingForTests();
    assert.equal(pushes.length, 0);
  });

  it('rethrows the identical error on rejection and reports once', async () => {
    const pushes: FakePush[] = [];
    await configureAndLoad(pushes);
    const error = new TypeError('Failed to fetch');
    await assert.rejects(
      () =>
        fetchWithFailureReporting('https://api.example.invalid/v1/x', undefined, {
          endpoint: '/v1/x',
          page: PAGE,
          fetchImpl: async () => {
            throw error;
          },
        }),
      (thrown) => thrown === error,
    );
    await flushFaroReportingForTests();
    assert.equal(pushes.length, 1);
    assert.deepEqual(pushes[0], {
      name: 'api_call_failed',
      attributes: { kind: 'network', page: PAGE, status: '0', endpoint: '/v1/x' },
    });
  });

  it('does not report a caller-initiated AbortError', async () => {
    const pushes: FakePush[] = [];
    await configureAndLoad(pushes);
    const error = new DOMException('Aborted', 'AbortError');
    await assert.rejects(
      () =>
        fetchWithFailureReporting('https://api.example.invalid/v1/x', undefined, {
          endpoint: '/v1/x',
          fetchImpl: async () => {
            throw error;
          },
        }),
      (thrown) => thrown === error,
    );
    await flushFaroReportingForTests();
    assert.equal(pushes.length, 0);
  });

  it('does not report a plain AbortController.abort with no timeout marker', async () => {
    const pushes: FakePush[] = [];
    await configureAndLoad(pushes);
    const controller = new AbortController();
    controller.abort();
    const error = controller.signal.reason;
    await assert.rejects(
      () =>
        fetchWithFailureReporting(
          'https://api.example.invalid/v1/x',
          { signal: controller.signal },
          {
            endpoint: '/v1/x',
            fetchImpl: async () => {
              throw error;
            },
          },
        ),
      (thrown) => thrown === error,
    );
    await flushFaroReportingForTests();
    assert.equal(pushes.length, 0);
  });

  it('reports AbortSignal.timeout as network/0 without flow', async () => {
    const pushes: FakePush[] = [];
    await configureAndLoad(pushes);
    const signal = AbortSignal.timeout(1);
    await waitUntilAborted(signal);
    const error = new DOMException('Aborted', 'AbortError');
    await assert.rejects(
      () =>
        fetchWithFailureReporting(
          'https://api.example.invalid/v1/x',
          { signal },
          {
            endpoint: '/v1/x',
            page: PAGE,
            fetchImpl: async () => {
              throw error;
            },
          },
        ),
      (thrown) => thrown === error,
    );
    await flushFaroReportingForTests();
    assert.equal(pushes.length, 1);
    assert.equal(pushes[0]?.name, 'api_call_failed');
    assert.deepEqual(pushes[0]?.attributes, {
      kind: 'network',
      page: PAGE,
      status: '0',
      endpoint: '/v1/x',
    });
  });

  it('reports AbortSignal.timeout as waitlist_submit_failed only when a flow is given', async () => {
    const pushes: FakePush[] = [];
    await configureAndLoad(pushes);
    const signal = AbortSignal.timeout(1);
    await waitUntilAborted(signal);
    const error = new DOMException('Aborted', 'AbortError');
    await assert.rejects(
      () =>
        fetchWithFailureReporting(
          'https://api.example.invalid/v1/x',
          { signal },
          {
            endpoint: '/v1/x',
            page: PAGE,
            flow: 'waitlist_submit',
            fetchImpl: async () => {
              throw error;
            },
          },
        ),
      (thrown) => thrown === error,
    );
    await flushFaroReportingForTests();
    assert.equal(pushes.length, 1);
    assert.equal(pushes[0]?.name, 'waitlist_submit_failed');
    assert.deepEqual(pushes[0]?.attributes, { kind: 'network', page: PAGE, status: '0' });
    assert.equal(
      pushes.some((push) => push.name === 'api_call_failed'),
      false,
    );
  });

  it('reports an explicit TimeoutError abort reason as network/0', async () => {
    const pushes: FakePush[] = [];
    await configureAndLoad(pushes);
    const controller = new AbortController();
    controller.abort(new DOMException('Timeout', 'TimeoutError'));
    const error = controller.signal.reason;
    await assert.rejects(
      () =>
        fetchWithFailureReporting(
          'https://api.example.invalid/v1/x',
          { signal: controller.signal },
          {
            endpoint: '/v1/x',
            page: PAGE,
            fetchImpl: async () => {
              throw error;
            },
          },
        ),
      (thrown) => thrown === error,
    );
    await flushFaroReportingForTests();
    assert.equal(pushes.length, 1);
    assert.equal(pushes[0]?.name, 'api_call_failed');
    assert.equal(pushes[0]?.attributes.kind, 'network');
    assert.equal(pushes[0]?.attributes.status, '0');
  });

  it('reports AbortSignal.timeout on a Request when init has no signal', async () => {
    const pushes: FakePush[] = [];
    await configureAndLoad(pushes);
    const signal = AbortSignal.timeout(1);
    await waitUntilAborted(signal);
    const request = new Request('https://api.example.invalid/v1/x', { signal });
    const error = new DOMException('Aborted', 'AbortError');
    await assert.rejects(
      () =>
        fetchWithFailureReporting(request, undefined, {
          endpoint: '/v1/x',
          page: PAGE,
          fetchImpl: async () => {
            throw error;
          },
        }),
      (thrown) => thrown === error,
    );
    await flushFaroReportingForTests();
    assert.equal(pushes.length, 1);
    assert.equal(pushes[0]?.name, 'api_call_failed');
    assert.equal(pushes[0]?.attributes.kind, 'network');
    assert.equal(pushes[0]?.attributes.status, '0');
  });

  it('does not use a Request signal when init.signal is explicitly null', async () => {
    const pushes: FakePush[] = [];
    await configureAndLoad(pushes);
    const signal = AbortSignal.timeout(1);
    await waitUntilAborted(signal);
    const request = new Request('https://api.example.invalid/v1/x', { signal });
    const error = new DOMException('Aborted', 'AbortError');
    await assert.rejects(
      () =>
        fetchWithFailureReporting(
          request,
          { signal: null },
          {
            endpoint: '/v1/x',
            page: PAGE,
            fetchImpl: async () => {
              throw error;
            },
          },
        ),
      (thrown) => thrown === error,
    );
    await flushFaroReportingForTests();
    assert.equal(pushes.length, 0);
  });

  it('maps 429 to rate_limit', async () => {
    const pushes: FakePush[] = [];
    await configureAndLoad(pushes);
    await fetchWithFailureReporting('https://api.example.invalid/v1/x', undefined, {
      endpoint: '/v1/x',
      page: PAGE,
      fetchImpl: async () => new Response('', { status: 429 }),
    });
    await flushFaroReportingForTests();
    assert.equal(pushes[0]?.attributes.kind, 'rate_limit');
    assert.equal(pushes[0]?.attributes.status, '429');
  });

  it('maps 400, 413 and 422 to validation', async () => {
    const pushes: FakePush[] = [];
    await configureAndLoad(pushes);
    for (const status of [400, 413, 422]) {
      await fetchWithFailureReporting('https://api.example.invalid/v1/x', undefined, {
        endpoint: '/v1/x',
        page: PAGE,
        fetchImpl: async () => new Response('', { status }),
      });
    }
    await flushFaroReportingForTests();
    assert.deepEqual(
      pushes.map((push) => [push.attributes.kind, push.attributes.status]),
      [
        ['validation', '400'],
        ['validation', '413'],
        ['validation', '422'],
      ],
    );
  });

  it('maps 500 to server', async () => {
    const pushes: FakePush[] = [];
    await configureAndLoad(pushes);
    await fetchWithFailureReporting('https://api.example.invalid/v1/x', undefined, {
      endpoint: '/v1/x',
      page: PAGE,
      fetchImpl: async () => new Response('', { status: 500 }),
    });
    await flushFaroReportingForTests();
    assert.equal(pushes[0]?.attributes.kind, 'server');
    assert.equal(pushes[0]?.attributes.status, '500');
  });

  it('maps 403 turnstile_failed and still lets the caller read the body', async () => {
    const pushes: FakePush[] = [];
    await configureAndLoad(pushes);
    const response = jsonResponse(403, { error: 'turnstile_failed' });
    const result = await fetchWithFailureReporting('https://api.example.invalid/v1/x', undefined, {
      endpoint: '/v1/x',
      page: PAGE,
      fetchImpl: async () => response,
    });
    assert.deepEqual(await result.json(), { error: 'turnstile_failed' });
    await flushFaroReportingForTests();
    assert.equal(pushes[0]?.attributes.kind, 'turnstile');
    assert.equal(pushes[0]?.attributes.status, '403');
  });

  it('returns a 403 before its body arrives and reports the code once it does', async () => {
    const pushes: FakePush[] = [];
    await configureAndLoad(pushes);
    let body: ReadableStreamDefaultController<Uint8Array> | undefined;
    const response = new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          body = controller;
        },
      }),
      { status: 403 },
    );
    const pending = fetchWithFailureReporting('https://api.example.invalid/v1/x', undefined, {
      endpoint: '/v1/x',
      page: PAGE,
      fetchImpl: async () => response,
    });
    const first = await Promise.race([
      pending,
      new Promise((resolve) => {
        setTimeout(resolve, 200, 'still waiting');
      }),
    ]);
    body?.enqueue(new TextEncoder().encode('{"error":"turnstile_failed"}'));
    body?.close();
    assert.equal(first, response);
    assert.deepEqual(await response.json(), { error: 'turnstile_failed' });
    await flushFaroReportingForTests();
    assert.deepEqual(
      pushes.map((push) => push.attributes.kind),
      ['turnstile'],
    );
  });

  it('still reports a 403 whose body never arrives', async () => {
    const pushes: FakePush[] = [];
    await configureAndLoad(pushes);
    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      await fetchWithFailureReporting('https://api.example.invalid/v1/x', undefined, {
        endpoint: '/v1/x',
        page: PAGE,
        fetchImpl: async () => new Response(new ReadableStream(), { status: 403 }),
      });
      mock.timers.tick(FORBIDDEN_BODY_TIMEOUT_MS);
    } finally {
      mock.timers.reset();
    }
    await flushFaroReportingForTests();
    assert.deepEqual(pushes, [
      {
        name: 'api_call_failed',
        attributes: { kind: 'server', page: PAGE, status: '403', endpoint: '/v1/x' },
      },
    ]);
  });

  for (const reason of [undefined, 'unmounted', new Error('unmounted')]) {
    it(`does not report a 403 as server when the caller aborts with ${reason}`, async () => {
      assert.deepEqual(await pushesAfterAbort(reason), []);
    });
  }

  it('reports a 403 that is not JSON when the caller aborts after reading it', async () => {
    const pushes: FakePush[] = [];
    await configureAndLoad(pushes);
    const controller = new AbortController();
    const response = await fetchWithFailureReporting(
      'https://api.example.invalid/v1/x',
      { signal: controller.signal },
      { endpoint: '/v1/x', fetchImpl: async () => new Response('<h1>No</h1>', { status: 403 }) },
    );
    await response.text();
    controller.abort();
    await flushFaroReportingForTests();
    assert.deepEqual(
      pushes.map((push) => [push.attributes.kind, push.attributes.status]),
      [['server', '403']],
    );
  });

  it('reports a 403 when a timeout stops its body', async () => {
    const pushes = await pushesAfterAbort(new DOMException('Timeout', 'TimeoutError'));
    assert.deepEqual(
      pushes.map((push) => [push.attributes.kind, push.attributes.status]),
      [['server', '403']],
    );
  });

  async function pushesAfterAbort(reason: unknown): Promise<FakePush[]> {
    const pushes: FakePush[] = [];
    await configureAndLoad(pushes);
    const controller = new AbortController();
    const body = new ReadableStream({
      start(stream) {
        controller.signal.addEventListener('abort', () => stream.error(controller.signal.reason));
      },
    });
    const response = await fetchWithFailureReporting(
      'https://api.example.invalid/v1/x',
      { signal: controller.signal },
      { endpoint: '/v1/x', fetchImpl: async () => new Response(body, { status: 403 }) },
    );
    controller.abort(reason);
    await response.text().catch(() => undefined);
    await flushFaroReportingForTests();
    return pushes;
  }

  it('reports nothing for a 304 or another 3xx', async () => {
    const pushes: FakePush[] = [];
    await configureAndLoad(pushes);
    for (const status of [300, 302, 304]) {
      await fetchWithFailureReporting('https://api.example.invalid/v1/x', undefined, {
        endpoint: '/v1/x',
        flow: 'waitlist_submit',
        fetchImpl: async () => new Response(null, { status }),
      });
    }
    await flushFaroReportingForTests();
    assert.deepEqual(pushes, []);
  });

  it('maps 403 origin_not_allowed to server', async () => {
    const pushes: FakePush[] = [];
    await configureAndLoad(pushes);
    await fetchWithFailureReporting('https://api.example.invalid/v1/x', undefined, {
      endpoint: '/v1/x',
      page: PAGE,
      fetchImpl: async () => jsonResponse(403, { error: 'origin_not_allowed' }),
    });
    await flushFaroReportingForTests();
    assert.equal(pushes[0]?.attributes.kind, 'server');
  });

  it('reports nothing for opaque responses and 202', async () => {
    const pushes: FakePush[] = [];
    await configureAndLoad(pushes);
    const opaque = {
      ok: false,
      status: 0,
      type: 'opaque',
      clone() {
        return this;
      },
    } as unknown as Response;
    await fetchWithFailureReporting('https://api.example.invalid/v1/x', undefined, {
      endpoint: '/v1/x',
      fetchImpl: async () => opaque,
    });
    await fetchWithFailureReporting('https://api.example.invalid/v1/x', undefined, {
      endpoint: '/v1/x',
      fetchImpl: async () => new Response('', { status: 202 }),
    });
    await flushFaroReportingForTests();
    assert.equal(pushes.length, 0);
  });

  it('emits exactly one api_call_failed when no flow is given', async () => {
    const pushes: FakePush[] = [];
    await configureAndLoad(pushes);
    await fetchWithFailureReporting('https://api.example.invalid/v1/x', undefined, {
      endpoint: '/v1/x',
      page: PAGE,
      fetchImpl: async () => new Response('', { status: 500 }),
    });
    await flushFaroReportingForTests();
    assert.equal(pushes.length, 1);
    assert.equal(pushes[0]?.name, 'api_call_failed');
    assert.deepEqual(pushes[0]?.attributes, {
      kind: 'server',
      page: PAGE,
      status: '500',
      endpoint: '/v1/x',
    });
  });

  it('emits exactly one <flow>_failed and no api_call_failed when a flow is given', async () => {
    const pushes: FakePush[] = [];
    await configureAndLoad(pushes);
    await fetchWithFailureReporting('https://api.example.invalid/v1/x', undefined, {
      endpoint: '/v1/x',
      page: PAGE,
      flow: 'waitlist_submit',
      fetchImpl: async () => new Response('', { status: 500 }),
    });
    await flushFaroReportingForTests();
    assert.equal(pushes.length, 1);
    assert.equal(pushes[0]?.name, 'waitlist_submit_failed');
    assert.deepEqual(pushes[0]?.attributes, {
      kind: 'server',
      page: PAGE,
      status: '500',
    });
    assert.equal(
      pushes.some((push) => push.name === 'api_call_failed'),
      false,
    );
  });

  it('reports one event per attempt so a retry is a second event', async () => {
    const pushes: FakePush[] = [];
    await configureAndLoad(pushes);
    const fetchImpl: typeof fetch = async () => new Response('', { status: 500 });
    await fetchWithFailureReporting('https://api.example.invalid/v1/x', undefined, {
      endpoint: '/v1/x',
      page: PAGE,
      fetchImpl,
    });
    await fetchWithFailureReporting('https://api.example.invalid/v1/x', undefined, {
      endpoint: '/v1/x',
      page: PAGE,
      fetchImpl,
    });
    await flushFaroReportingForTests();
    assert.equal(pushes.length, 2);
  });

  it('emits only <flow>_failed when fetch rejects and a flow is given', async () => {
    const pushes: FakePush[] = [];
    await configureAndLoad(pushes);
    const failure = new TypeError('Failed to fetch');
    await assert.rejects(
      fetchWithFailureReporting('https://api.example.invalid/v1/x', undefined, {
        endpoint: '/v1/x',
        page: PAGE,
        flow: 'waitlist_submit',
        fetchImpl: async () => {
          throw failure;
        },
      }),
      (error) => error === failure,
    );
    await flushFaroReportingForTests();
    assert.equal(pushes.length, 1);
    assert.equal(pushes[0]?.name, 'waitlist_submit_failed');
    assert.deepEqual(pushes[0]?.attributes, { kind: 'network', page: PAGE, status: '0' });
    assert.equal(
      pushes.some((push) => push.name === 'api_call_failed'),
      false,
    );
  });
});
