import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { PII_QUERY_PARAM_STRIP_LIST, REFERRER_MAX } from './constants.js';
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
      'user_email',
      'phone_number',
      'full_name',
      'username',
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

  for (const key of [
    'user_email',
    'e-mail',
    'phone_number',
    'firstName',
    'full_name',
    'username',
    'email[]',
    'email[0]',
    'email%5B%5D',
    'userEmail',
    'last-name',
    'accessToken',
  ]) {
    it(`drops the variant ${key}`, () => {
      assert.equal(
        sanitiseLandingPage(`https://www.example.com/?utm_source=n&${key}=alex&keep=ok`),
        'https://www.example.com/?utm_source=n&keep=ok',
      );
    });
  }

  it('drops an email used as the parameter name, or encoded twice next to a bare %', () => {
    for (const query of ['alex@example.com', 'alex%40example.com=1', 'q=100%25%20alex%2540x.com']) {
      assert.equal(
        sanitiseLandingPage(`https://www.example.com/?utm_source=n&${query}`),
        'https://www.example.com/?utm_source=n',
      );
    }
  });

  it('keeps UTMs, click ids and names that only contain a listed name', () => {
    const href =
      'https://www.example.com/?utm_source=a&utm_medium=b&utm_campaign=c&utm_content=d&utm_term=e&gclid=f&fbclid=g&keyword=h&postcode=i&filter[]=j';
    assert.equal(sanitiseLandingPage(href), href);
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

describe('stripPiiQueryParams without URL.canParse', () => {
  const original = Object.getOwnPropertyDescriptor(URL, 'canParse');

  beforeEach(() => {
    Object.defineProperty(URL, 'canParse', {
      configurable: true,
      writable: true,
      value: undefined,
    });
  });

  afterEach(() => {
    if (original) {
      Object.defineProperty(URL, 'canParse', original);
    }
  });

  it('clears userinfo and keeps safe params', () => {
    assert.equal(
      stripPiiQueryParams('https://u:pw@x.example/p?utm_source=n&email=a@b.com#email=a@b.com'),
      'https://x.example/p?utm_source=n',
    );
    assert.equal(stripPiiQueryParams('/p?utm_source=n&token=t#x'), '/p?utm_source=n');
  });

  it('clears userinfo, the query and the fragment of a URL that cannot be parsed', () => {
    assert.equal(stripPiiQueryParams('https://u:pw@[bad/p?email=a@b.com#x'), 'https://[bad/p');
    assert.equal(stripPiiQueryParams('//u:pw@[bad/p#x'), '//[bad/p');
    assert.equal(stripPiiQueryParams('https://u:p@w@[bad/p'), 'https://[bad/p');
  });

  it('does not take an @ in the path of such a URL for userinfo', () => {
    assert.equal(
      stripPiiQueryParams('http://x.example:99999/@handle/p?a=1'),
      'http://x.example:99999/@handle/p',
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

  it('gives the same result when it runs on its own output', () => {
    for (const referrer of [
      'https://www.example.com/p//',
      'https://www.example.com//',
      `https://www.example.com/${'p'.repeat(REFERRER_MAX - 25)}/rest`,
    ]) {
      const once = sanitiseReferrer(referrer);
      assert.ok(once);
      assert.equal(once.endsWith('/'), false);
      assert.equal(sanitiseReferrer(once), once);
    }
  });

  it('drops a referrer that is not http or https', () => {
    assert.equal(sanitiseReferrer('android-app://com.example.app/'), undefined);
  });
});
