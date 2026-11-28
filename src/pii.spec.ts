import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { PII_QUERY_PARAM_STRIP_LIST } from './constants.js';
import { sanitiseLandingPage, sanitiseReferrer } from './pii.js';

describe('PII_QUERY_PARAM_STRIP_LIST', () => {
  it('is the exact exported strip list', () => {
    assert.deepEqual(PII_QUERY_PARAM_STRIP_LIST, [
      'email',
      'e',
      'mail',
      'token',
      'access_token',
      'id_token',
      'refresh_token',
      'code',
      'state',
      'password',
      'pass',
      'pwd',
      'auth',
      'key',
      'apikey',
      'api_key',
      'session',
      'sid',
      'phone',
      'tel',
      'mobile',
      'name',
      'first_name',
      'last_name',
      'fname',
      'lname',
    ]);
  });
});

describe('sanitiseLandingPage', () => {
  it('drops the fragment, strip-list keys, and values containing @', () => {
    const href =
      'https://www.singletonsd.com/signup/?utm_source=newsletter&EMAIL=alex.taylor@example.com&utm_term=hello%40there&keep=ok#section';
    assert.equal(
      sanitiseLandingPage(href),
      'https://www.singletonsd.com/signup/?utm_source=newsletter&keep=ok',
    );
  });

  it('matches strip-list keys case-insensitively', () => {
    const href = 'https://www.singletonsd.com/?Api_Key=secret&utm_medium=social';
    assert.equal(sanitiseLandingPage(href), 'https://www.singletonsd.com/?utm_medium=social');
  });
});

describe('sanitiseReferrer', () => {
  it('persists origin + path only', () => {
    assert.equal(
      sanitiseReferrer('https://www.instagram.com/p/AbC123/?igsh=xyz#comments'),
      'https://www.instagram.com/p/AbC123',
    );
  });
});
