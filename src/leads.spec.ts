import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';

import {
  ATTRIBUTION_STORAGE_KEY,
  FETCH_TIMEOUT_MS,
  LEAD_INTAKE_URL,
  UTM_FIELD_MAX,
} from './constants.js';
import { capture } from './attribution.js';
import {
  configureFaroReporting,
  flushFaroReportingForTests,
  resetFaroReportingForTests,
  setFaroSdkLoaderForTests,
} from './faro.js';
import {
  SAMPLE_CAPTURED_AT,
  SAMPLE_DOCUMENT_REFERRER,
  SAMPLE_FIRST_TOUCH_HREF,
  SAMPLE_FIRST_TOUCH_HREF_WITHOUT_TERM,
  SAMPLE_LEAD_CALLER,
  SAMPLE_LEAD_POST_BODY,
} from './fixtures.js';
import {
  buildLeadRequest,
  mapLeadHttpError,
  submitLead,
  type LeadInput,
  type LeadRequestBody,
  type LeadSubmitFailure,
} from './leads.js';
import { memoryStorage } from './memory-storage.js';

function hideAbortSignalTimeout(): typeof AbortSignal.timeout {
  const original = AbortSignal.timeout;
  Object.defineProperty(AbortSignal, 'timeout', {
    configurable: true,
    writable: true,
    value: undefined,
  });
  return original;
}

function restoreAbortSignalTimeout(original: typeof AbortSignal.timeout): void {
  Object.defineProperty(AbortSignal, 'timeout', {
    configurable: true,
    writable: true,
    value: original,
  });
}

function jsonResponse(status: number, body: unknown = { id: 'job-1' }): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/** Unpaired UTF-16 surrogate: high not followed by low, or low not preceded by high. */
const UNPAIRED_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

function assertNoUnpairedSurrogates(body: LeadRequestBody): void {
  for (const value of Object.values(body)) {
    if (typeof value === 'string') {
      assert.equal(UNPAIRED_SURROGATE.test(value), false, JSON.stringify(value));
    }
  }
  const json = JSON.stringify(body);
  assert.equal(new TextDecoder().decode(new TextEncoder().encode(json)), json);
  assert.deepEqual(JSON.parse(json), body);
}

describe('lead-intake client', () => {
  it('builds the sample POST body without capturedAt or v', () => {
    const storage = memoryStorage();
    capture({
      storage,
      now: new Date(SAMPLE_CAPTURED_AT),
      href: SAMPLE_FIRST_TOUCH_HREF,
      referrer: SAMPLE_DOCUMENT_REFERRER,
    });
    const body = buildLeadRequest(SAMPLE_LEAD_CALLER, {
      storage,
      now: new Date(SAMPLE_CAPTURED_AT),
    });
    assert.deepEqual(body, SAMPLE_LEAD_POST_BODY);
    assert.equal('capturedAt' in body, false);
    assert.equal('v' in body, false);
    const raw = storage.getItem(ATTRIBUTION_STORAGE_KEY);
    assert.ok(raw);
    const stored = JSON.parse(raw) as { v: number; capturedAt: string };
    assert.equal(stored.v, 1);
    assert.equal(stored.capturedAt, SAMPLE_CAPTURED_AT);
  });

  it('omits utmTerm from the POST body when the URL has no utm_term', () => {
    const storage = memoryStorage();
    capture({
      storage,
      now: new Date(SAMPLE_CAPTURED_AT),
      href: SAMPLE_FIRST_TOUCH_HREF_WITHOUT_TERM,
      referrer: SAMPLE_DOCUMENT_REFERRER,
    });
    const body = buildLeadRequest(SAMPLE_LEAD_CALLER, {
      storage,
      now: new Date(SAMPLE_CAPTURED_AT),
    });
    assert.equal('utmTerm' in body, false);
    assert.equal(body.utmSource, 'instagram');
    assert.equal(body.utmMedium, 'social');
    assert.equal(body.utmCampaign, 'waitlist-launch');
    assert.equal(body.utmContent, 'bio');
    assert.ok(body.landingPage);
    assert.equal(body.referrer, 'https://www.instagram.com/p/AbC123');
  });

  it('attaches the seven attribution fields plus consent, Turnstile and honeypot', () => {
    const storage = memoryStorage();
    capture({
      storage,
      now: new Date(SAMPLE_CAPTURED_AT),
      href: SAMPLE_FIRST_TOUCH_HREF,
      referrer: SAMPLE_DOCUMENT_REFERRER,
    });
    const body = buildLeadRequest(SAMPLE_LEAD_CALLER, {
      storage,
      now: new Date(SAMPLE_CAPTURED_AT),
    });
    for (const key of [
      'utmSource',
      'utmMedium',
      'utmCampaign',
      'utmContent',
      'utmTerm',
      'landingPage',
      'referrer',
      'consent',
      'consentTextVersion',
      'turnstileToken',
      'website',
    ] as const) {
      assert.ok(key in body, `missing ${key}`);
    }
    assert.equal(body.consent, true);
    assert.equal(body.turnstileToken, 'test-turnstile-token');
    assert.equal(body.website, '');
    assert.equal('source' in body, false);
    assert.equal('cf-turnstile-response' in body, false);
  });

  it('does not hardcode a product; the caller supplies it', () => {
    const storage = memoryStorage();
    const other: LeadInput = {
      ...SAMPLE_LEAD_CALLER,
      sourceSite: 'https://www.singletonsd.com',
      sourcePage: '/contact',
      formType: 'contact',
      product: 'singleton_sd',
      feature: 'contact',
      message: 'Hello',
    };
    const body = buildLeadRequest(other, { storage, href: 'https://www.singletonsd.com/contact' });
    assert.equal(body.product, 'singleton_sd');
    assert.equal(body.sourceSite, 'https://www.singletonsd.com');
    assert.notEqual(body.product, SAMPLE_LEAD_CALLER.product);
  });

  it('POSTs JSON with credentials omit and treats 202 as success', async () => {
    const storage = memoryStorage();
    capture({
      storage,
      now: new Date(SAMPLE_CAPTURED_AT),
      href: SAMPLE_FIRST_TOUCH_HREF,
      referrer: SAMPLE_DOCUMENT_REFERRER,
    });
    let posted: { url: string; init: RequestInit } | undefined;
    const fetchImpl: typeof fetch = async (url, init) => {
      posted = { url: String(url), init: init ?? {} };
      return jsonResponse(202, { id: 'accepted-id' });
    };
    const result = await submitLead(SAMPLE_LEAD_CALLER, fetchImpl, {
      storage,
      now: new Date(SAMPLE_CAPTURED_AT),
    });
    assert.deepEqual(result, { ok: true, id: 'accepted-id' });
    assert.equal(posted?.url, LEAD_INTAKE_URL);
    assert.equal(posted?.init.method, 'POST');
    assert.equal(posted?.init.credentials, 'omit');
    const headers = new Headers(posted?.init.headers);
    assert.equal(headers.get('content-type'), 'application/json');
    const parsed = JSON.parse(String(posted?.init.body)) as LeadRequestBody;
    assert.deepEqual(parsed, SAMPLE_LEAD_POST_BODY);
  });

  it('emits no unpaired surrogates in buildLeadRequest JSON', () => {
    const poisonedUtm = `${'s'.repeat(UTM_FIELD_MAX - 1)}\uD83D`;
    const storage = memoryStorage({
      [ATTRIBUTION_STORAGE_KEY]: JSON.stringify({
        v: 1,
        capturedAt: SAMPLE_CAPTURED_AT,
        utmSource: poisonedUtm,
        landingPage: 'https://www.example.com/signup',
      }),
    });
    const body = buildLeadRequest(
      {
        ...SAMPLE_LEAD_CALLER,
        name: `Alex\uD83D`,
        message: `hello\uDE00`,
      },
      { storage, now: new Date(SAMPLE_CAPTURED_AT) },
    );
    assert.ok(body.utmSource);
    assert.equal(body.utmSource.startsWith('s'.repeat(UTM_FIELD_MAX - 1)), true);
    assert.equal(body.name.startsWith('Alex'), true);
    assertNoUnpairedSurrogates(body);
  });

  it('maps generic HTTP and network failures', async () => {
    assert.equal(mapLeadHttpError(400, { fields: ['email'] }).kind, 'validation');
    assert.equal(mapLeadHttpError(413, {}).kind, 'validation');
    assert.equal(mapLeadHttpError(415, {}).kind, 'retry');
    assert.equal(mapLeadHttpError(403, {}).kind, 'retry');
    assert.equal(mapLeadHttpError(429, {}).kind, 'retry');
    assert.equal(mapLeadHttpError(500, {}).kind, 'retry');
    assert.equal(mapLeadHttpError(404, {}).kind, 'unavailable');

    const abort = await submitLead(SAMPLE_LEAD_CALLER, async () => {
      throw new DOMException('aborted', 'AbortError');
    });
    assert.equal(abort.ok, false);
    if (!abort.ok) {
      assert.equal(abort.kind, 'unavailable');
      assert.equal(
        abort.message,
        'Lead intake is temporarily unavailable. Please try again later.',
      );
    }

    const network = await submitLead(SAMPLE_LEAD_CALLER, async () => {
      throw new TypeError('Failed to fetch');
    });
    assert.equal(network.ok, false);
    if (!network.ok) {
      assert.equal(network.kind, 'unavailable');
      assert.equal(
        network.message,
        'We could not reach the server. Check your connection and try again.',
      );
    }
  });

  it('maps a TimeoutError rejection to the unavailable timeout message', async () => {
    const timeout = new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    const result = await submitLead(SAMPLE_LEAD_CALLER, async (_url, init) => {
      assert.ok(init?.signal, 'timeout signal should be passed to fetch');
      throw timeout;
    });
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.kind, 'unavailable');
      assert.equal(
        result.message,
        'Lead intake is temporarily unavailable. Please try again later.',
      );
      assert.deepEqual(result.fields, []);
    }
  });

  it('passes AbortSignal.timeout(FETCH_TIMEOUT_MS) to fetch', async () => {
    const original = AbortSignal.timeout.bind(AbortSignal);
    const delays: number[] = [];
    AbortSignal.timeout = (milliseconds: number): AbortSignal => {
      delays.push(milliseconds);
      return original(milliseconds);
    };
    try {
      const result = await submitLead(SAMPLE_LEAD_CALLER, async (_url, init) => {
        assert.ok(init?.signal, 'timeout signal should be passed to fetch');
        return jsonResponse(202, { id: 'job-1' });
      });
      assert.deepEqual(delays, [FETCH_TIMEOUT_MS]);
      assert.equal(result.ok, true);
    } finally {
      AbortSignal.timeout = original;
    }
  });

  it('still posts once when AbortSignal.timeout is missing', async () => {
    const original = hideAbortSignalTimeout();
    try {
      let calls = 0;
      const result = await submitLead(SAMPLE_LEAD_CALLER, async (_url, init) => {
        calls += 1;
        assert.ok(init?.signal, 'fallback timeout signal should be passed to fetch');
        return jsonResponse(202, { id: 'job-1' });
      });
      assert.equal(calls, 1);
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal(result.id, 'job-1');
      }
    } finally {
      restoreAbortSignalTimeout(original);
    }
  });

  it('times out with a TimeoutError reason when AbortSignal.timeout is missing', async () => {
    const original = hideAbortSignalTimeout();
    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      let abortName: string | undefined;
      const fetchImpl: typeof fetch = async (_url, init) => {
        const signal = init?.signal;
        assert.ok(signal);
        return await new Promise<Response>((_, reject) => {
          const fail = (): void => {
            const reason = signal.reason;
            abortName =
              typeof reason === 'object' && reason !== null && 'name' in reason
                ? String((reason as { name?: unknown }).name)
                : undefined;
            reject(reason ?? new DOMException('Aborted', 'AbortError'));
          };
          if (signal.aborted) {
            fail();
            return;
          }
          signal.addEventListener('abort', fail, { once: true });
        });
      };
      const resultPromise = submitLead(SAMPLE_LEAD_CALLER, fetchImpl);
      mock.timers.tick(FETCH_TIMEOUT_MS);
      const result = await resultPromise;
      assert.equal(abortName, 'TimeoutError');
      assert.equal(result.ok, false);
      if (!result.ok) {
        assert.equal(result.kind, 'unavailable');
        assert.equal(
          result.message,
          'Lead intake is temporarily unavailable. Please try again later.',
        );
        assert.deepEqual(result.fields, []);
      }
    } finally {
      mock.timers.reset();
      restoreAbortSignalTimeout(original);
    }
  });

  it('resolves with a failure, without posting, when creating the timeout throws', async () => {
    const original = hideAbortSignalTimeout();
    AbortSignal.timeout = () => {
      throw new TypeError('timeout is not supported');
    };
    try {
      let calls = 0;
      const result = await submitLead(SAMPLE_LEAD_CALLER, async () => {
        calls += 1;
        return jsonResponse(202);
      });
      assert.equal(calls, 0);
      assert.equal(result.ok, false);
      if (!result.ok) {
        assert.equal(result.kind, 'unavailable');
        assert.equal(
          result.message,
          'Lead intake is temporarily unavailable. Please try again later.',
        );
        assert.deepEqual(result.fields, []);
      }
    } finally {
      restoreAbortSignalTimeout(original);
    }
  });
});

describe('oversized lead body', () => {
  // A control character is six bytes in JSON, so 4000 of them pass the message cap and exceed 16 KB.
  const longMessage = '\u0001'.repeat(4000);
  const longValue = 'x'.repeat(17_000);

  for (const [field, input, message] of [
    ['message', { message: longMessage }, 'Please shorten the message and try again.'],
    ['sourceSite', { sourceSite: `https://${longValue}` }, 'Please check: Source site.'],
    ['submissionId', { submissionId: longValue }, 'Please check: Submission.'],
    ['product', { product: longValue }, 'Please check: Product.'],
    ['product', { product: longValue, message: 'm'.repeat(4000) }, 'Please check: Product.'],
  ] as const) {
    it(`blames ${field} when it is the largest of ${Object.keys(input).join(' and ')}`, async () => {
      let calls = 0;
      const result = await submitLead({ ...SAMPLE_LEAD_CALLER, ...input }, async () => {
        calls += 1;
        return jsonResponse(202);
      });
      assert.equal(calls, 0);
      assert.deepEqual(result, { ok: false, kind: 'validation', message, fields: [field] });
    });
  }

  it('compares bytes, not characters', async () => {
    // 4000 characters but 12,000 UTF-8 bytes, against 5000 one-byte characters.
    const result = await submitLead(
      { ...SAMPLE_LEAD_CALLER, message: '\u6F22'.repeat(4000), product: 'x'.repeat(5000) },
      async () => jsonResponse(202),
    );
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.deepEqual(result.fields, ['message']);
    }
  });

  it('never shortens an identifier, so a wrong one cannot turn into a valid one', () => {
    const submissionId = `${SAMPLE_LEAD_CALLER.submissionId}-2`;
    const body = buildLeadRequest({ ...SAMPLE_LEAD_CALLER, submissionId });
    assert.equal(body.submissionId, submissionId);
  });
});

function reply(status: number, body: unknown, headers: Record<string, string> = {}): typeof fetch {
  return async () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json', ...headers },
    });
}

async function submitFailure(...args: Parameters<typeof submitLead>): Promise<LeadSubmitFailure> {
  const result = await submitLead(...args);
  assert.ok(!result.ok);
  return result;
}

describe('submitLead failure details', () => {
  for (const [status, code, needsNew] of [
    [400, 'validation_failed', undefined],
    [403, 'turnstile_failed', true],
    [403, 'origin_not_allowed', undefined],
    [404, 'function_disabled', undefined],
    [409, 'conflict', true],
    [429, 'rate_limited', undefined],
    [500, 'internal', undefined],
    [503, 'unavailable', undefined],
  ] as const) {
    it(`returns the status and code for ${status} ${code}`, async () => {
      const result = await submitFailure(SAMPLE_LEAD_CALLER, reply(status, { error: code }));
      assert.equal(result.status, status);
      assert.equal(result.code, code);
      assert.equal(result.needsNewSubmissionId, needsNew);
      assert.equal(result.retryAfterSeconds, undefined);
    });
  }

  it('asks for a new submission ID on a 409 without a JSON body', async () => {
    const result = await submitFailure(
      SAMPLE_LEAD_CALLER,
      async () => new Response('conflict', { status: 409 }),
    );
    assert.equal(result.needsNewSubmissionId, true);
    assert.equal('code' in result, false);
  });

  it('asks for a new submission ID on a 403 whose body cannot be read', async () => {
    const body = new ReadableStream({
      start(controller) {
        controller.error(new TypeError('connection lost'));
      },
    });
    const result = await submitFailure(
      SAMPLE_LEAD_CALLER,
      async () =>
        new Response(body, { status: 403, headers: { 'content-type': 'application/json' } }),
    );
    assert.equal(result.status, 403);
    assert.equal(result.needsNewSubmissionId, true);
  });

  it('has no status when no response arrived', async () => {
    const result = await submitFailure(SAMPLE_LEAD_CALLER, async () => {
      throw new TypeError('Failed to fetch');
    });
    assert.equal('status' in result, false);
  });

  it('reads Retry-After on a 429 and a 503 only', async () => {
    const now = Date.parse('2026-12-22T10:00:00Z');
    mock.timers.enable({ apis: ['Date'], now });
    try {
      for (const [status, header, expected] of [
        [429, '30', 30],
        [503, ' 0 ', 0],
        [429, 'Tue, 22 Dec 2026 10:01:30 GMT', 90],
        [429, 'Tue, 22 Dec 2026 09:00:00 GMT', 0],
        [429, 'soon', undefined],
        [429, 'soon 5', undefined],
        [429, '-5', undefined],
        [429, '1.5', undefined],
        [500, '30', undefined],
      ] as const) {
        const result = await submitFailure(
          SAMPLE_LEAD_CALLER,
          reply(status, {}, { 'retry-after': header }),
        );
        assert.equal(result.retryAfterSeconds, expected, `${status} ${header}`);
      }
    } finally {
      mock.timers.reset();
    }
  });

  it('keeps 0.3.5 usage compiling', () => {
    const failure: LeadSubmitFailure = { ok: false, kind: 'retry', message: '', fields: [] };
    assert.equal(mapLeadHttpError(500, null).kind, failure.kind);
    const send: (
      input: LeadInput,
      fetchImpl?: typeof fetch,
      options?: { now?: Date },
    ) => ReturnType<typeof submitLead> = submitLead;
    assert.equal(send, submitLead);
  });
});

describe('submitLead failure reporting', () => {
  let events: Array<{ name: string; attributes: Record<string, string> | undefined }> = [];

  beforeEach(() => {
    events = [];
    Object.defineProperty(globalThis, 'window', { configurable: true, value: {} });
    setFaroSdkLoaderForTests(async () => ({
      createFaroClient: () => ({
        api: { pushEvent: (name, attributes) => void events.push({ name, attributes }) },
      }),
    }));
    configureFaroReporting({
      collectorUrl: 'https://faro.example.invalid/collect/test',
      appName: 'example-app',
      productionHostnames: [],
      defaultPage: 'default-page',
    });
  });

  afterEach(() => {
    resetFaroReportingForTests();
    Reflect.deleteProperty(globalThis, 'window');
  });

  const flow = { flow: 'contact_submit', page: 'contact' };

  for (const [name, fetchImpl, kind, status] of [
    ['a rejected token', reply(403, { error: 'turnstile_failed' }), 'turnstile', '403'],
    ['a rate limit', reply(429, {}), 'rate_limit', '429'],
    [
      'a network error',
      async () => {
        throw new TypeError('Failed to fetch');
      },
      'network',
      '0',
    ],
    [
      'a timeout',
      async () => {
        throw new DOMException('Timeout', 'TimeoutError');
      },
      'network',
      '0',
    ],
  ] as const) {
    it(`sends one flow event without form data for ${name}`, async () => {
      await submitFailure(SAMPLE_LEAD_CALLER, fetchImpl, flow);
      await flushFaroReportingForTests();
      assert.deepEqual(events, [
        { name: 'contact_submit_failed', attributes: { kind, page: 'contact', status } },
      ]);
    });
  }

  it('uses the configured page when none is passed', async () => {
    await submitFailure(SAMPLE_LEAD_CALLER, reply(500, {}), { flow: 'contact_submit' });
    await flushFaroReportingForTests();
    assert.equal(events[0]?.attributes?.page, 'default-page');
  });

  it('sends nothing on success, without a flow, or when nothing was sent', async () => {
    assert.ok((await submitLead(SAMPLE_LEAD_CALLER, reply(202, { id: 'a' }), flow)).ok);
    await submitFailure(SAMPLE_LEAD_CALLER, reply(500, {}));
    // Six bytes each in JSON, so the body is over the limit and is not sent.
    await submitFailure(
      { ...SAMPLE_LEAD_CALLER, message: '\u0001'.repeat(4000) },
      reply(500, {}),
      flow,
    );
    await flushFaroReportingForTests();
    assert.deepEqual(events, []);
  });
});
