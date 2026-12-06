import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { PII_QUERY_PARAM_STRIP_LIST } from './constants.js';
import { sanitiseLandingPage, sanitiseReferrer, stripPiiQueryParams } from './pii.js';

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

  it('clears username and password from the stored URL', () => {
    assert.equal(
      sanitiseLandingPage(
        'https://user:secret@www.example.com/signup/?utm_source=newsletter&email=alex.taylor@example.com',
      ),
      'https://www.example.com/signup/?utm_source=newsletter',
    );
  });

  it('keeps http and https URLs', () => {
    assert.equal(
      sanitiseLandingPage('http://www.example.com/signup/?utm_source=newsletter'),
      'http://www.example.com/signup/?utm_source=newsletter',
    );
    assert.equal(
      sanitiseLandingPage('https://www.example.com/signup/?utm_source=newsletter'),
      'https://www.example.com/signup/?utm_source=newsletter',
    );
  });

  it('drops javascript: and data: URLs', () => {
    assert.equal(sanitiseLandingPage('javascript:alert(1)'), undefined);
    assert.equal(sanitiseLandingPage('data:text/html,hello'), undefined);
  });

  it('drops non-http(s) schemes such as ftp', () => {
    assert.equal(sanitiseLandingPage('ftp://files.example.com/signup'), undefined);
  });
});

describe('stripPiiQueryParams', () => {
  it('drops a fragment that carries access_token and email', () => {
    assert.equal(
      stripPiiQueryParams(
        'https://www.example.com/signup?utm_source=newsletter#access_token=secret&email=a@b.com',
      ),
      'https://www.example.com/signup?utm_source=newsletter',
    );
    assert.equal(
      stripPiiQueryParams('/signup?utm_source=newsletter#access_token=secret&email=a@b.com'),
      '/signup?utm_source=newsletter',
    );
  });

  it('clears username and password from an absolute pageview URL', () => {
    assert.equal(
      stripPiiQueryParams('https://u:pw@www.example.com/signup?utm_source=newsletter'),
      'https://www.example.com/signup?utm_source=newsletter',
    );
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
