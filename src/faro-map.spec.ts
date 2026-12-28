import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { mapFetchErrorToFailure, mapStatusToKind, sanitiseEndpointTemplate } from './faro-map.js';

describe('mapStatusToKind', () => {
  const cases: Array<[number, string | undefined, ReturnType<typeof mapStatusToKind>]> = [
    [0, undefined, 'network'],
    [429, undefined, 'rate_limit'],
    [400, undefined, 'validation'],
    [413, undefined, 'validation'],
    [422, undefined, 'validation'],
    [403, 'turnstile_failed', 'turnstile'],
    [403, 'origin_not_allowed', 'server'],
    [403, undefined, 'server'],
    [401, undefined, 'server'],
    [404, undefined, 'server'],
    [415, undefined, 'server'],
    [500, undefined, 'server'],
    [502, undefined, 'server'],
    [503, undefined, 'server'],
    [301, undefined, 'server'],
  ];

  for (const [status, code, kind] of cases) {
    it(`maps ${status}${code ? ` ${code}` : ''} to ${kind}`, () => {
      assert.equal(mapStatusToKind(status, code), kind);
    });
  }

  it('maps 401, 404, 415 and 403 origin_not_allowed to server so they alert', () => {
    assert.equal(mapStatusToKind(401), 'server');
    assert.equal(mapStatusToKind(404), 'server');
    assert.equal(mapStatusToKind(415), 'server');
    assert.equal(mapStatusToKind(403, 'origin_not_allowed'), 'server');
    assert.notEqual(mapStatusToKind(401), 'validation');
    assert.notEqual(mapStatusToKind(404), 'validation');
    assert.notEqual(mapStatusToKind(415), 'validation');
  });

  it('keeps validation strictly for user-input 400, 413 and 422', () => {
    assert.equal(mapStatusToKind(400), 'validation');
    assert.equal(mapStatusToKind(413), 'validation');
    assert.equal(mapStatusToKind(422), 'validation');
  });
});

describe('mapFetchErrorToFailure', () => {
  it('maps TypeError to network/0', () => {
    assert.deepEqual(mapFetchErrorToFailure(new TypeError('Failed to fetch')), {
      kind: 'network',
      status: 0,
    });
  });

  it('maps an arbitrary value to network/0', () => {
    assert.deepEqual(mapFetchErrorToFailure('offline'), { kind: 'network', status: 0 });
  });

  it('does not report a caller-initiated AbortError', () => {
    assert.equal(mapFetchErrorToFailure(new DOMException('Aborted', 'AbortError')), null);
  });

  it('maps TimeoutError to network/0', () => {
    assert.deepEqual(mapFetchErrorToFailure(new DOMException('Timeout', 'TimeoutError')), {
      kind: 'network',
      status: 0,
    });
  });

  it('maps timedOut: true to network/0 even when the error is AbortError', () => {
    assert.deepEqual(
      mapFetchErrorToFailure(new DOMException('Aborted', 'AbortError'), { timedOut: true }),
      { kind: 'network', status: 0 },
    );
  });

  it('maps AbortError caused by TimeoutError to network/0', () => {
    const error = new DOMException('Aborted', 'AbortError');
    Object.defineProperty(error, 'cause', {
      value: new DOMException('Timeout', 'TimeoutError'),
    });
    assert.deepEqual(mapFetchErrorToFailure(error), { kind: 'network', status: 0 });
  });
});

describe('sanitiseEndpointTemplate', () => {
  it('drops origin, query, fragment and numeric ids', () => {
    assert.equal(
      sanitiseEndpointTemplate('/v1/leads/123456?email=a@example.com#x'),
      '/v1/leads/:id',
    );
  });

  it('sanitises a full URL with a UUID segment', () => {
    assert.equal(
      sanitiseEndpointTemplate(
        'https://api.example.invalid/v1/users/7f9c2b1e-3d4a-4e5f-8a9b-0c1d2e3f4a5b/orders?token=abc',
      ),
      '/v1/users/:id/orders',
    );
  });

  it('replaces encoded email segments', () => {
    assert.equal(sanitiseEndpointTemplate('/v1/users/a%40example.com'), '/v1/users/:id');
  });

  it('replaces emails that were encoded more than once', () => {
    assert.equal(sanitiseEndpointTemplate('/v1/users/a%2540example.com'), '/v1/users/:id');
    assert.equal(sanitiseEndpointTemplate('/v1/users/a%252540example.com/x'), '/v1/users/:id/x');
  });

  it('drops path parameters after a semicolon', () => {
    assert.equal(sanitiseEndpointTemplate('/v1/leads;jsessionid=abc/list'), '/v1/leads/list');
    assert.equal(sanitiseEndpointTemplate('/v1/leads%3Bjsessionid=abc'), '/v1/leads');
    assert.equal(sanitiseEndpointTemplate('/v1/users/:id;jsessionid=abc'), '/v1/users/:id');
    assert.equal(sanitiseEndpointTemplate('/v1/users/123456;v=1'), '/v1/users/:id');
  });

  it('replaces the whole segment when an email follows a semicolon', () => {
    assert.equal(sanitiseEndpointTemplate('/v1/users/jane.doe;jane@example.com'), '/v1/users/:id');
    assert.equal(sanitiseEndpointTemplate('/v1/users/jane%3Bjane%40example.com'), '/v1/users/:id');
  });

  it('replaces tokens with dots or padding, and encoded ids', () => {
    for (const token of [
      'eyJhbGciOiJub25lIn0.eyJzdWIiOiJ4In0.abc123',
      'dGVzdHRlc3R0ZXN0dGVzdDEyMw==',
      '%31%32%33456',
    ]) {
      assert.equal(sanitiseEndpointTemplate(`/v1/verify/${token}`), '/v1/verify/:id');
    }
  });

  it('keeps hyphenated, long and dotted route names', () => {
    for (const route of [
      '/v1/password-reset-confirmation/organisationpreferences',
      '/example.v1.UserService/GetUser',
      '/v1/openid-configuration.v2.json',
    ]) {
      assert.equal(sanitiseEndpointTemplate(route), route);
    }
  });

  it('keeps :param and {param} placeholders', () => {
    assert.equal(sanitiseEndpointTemplate('/v1/users/:id/orders'), '/v1/users/:id/orders');
    assert.equal(sanitiseEndpointTemplate('/v1/users/{id}/orders'), '/v1/users/{id}/orders');
  });

  it('returns / for unparseable input', () => {
    assert.equal(sanitiseEndpointTemplate('https://['), '/');
    assert.equal(sanitiseEndpointTemplate(''), '/');
  });

  it('clips to 100 characters', () => {
    const long = `/v1/${'a'.repeat(120)}`;
    const sanitised = sanitiseEndpointTemplate(long);
    assert.ok(sanitised.length <= 100);
  });
});
