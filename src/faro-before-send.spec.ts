import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { faroBeforeSend } from './faro-before-send.js';

describe('faroBeforeSend', () => {
  it('strips query and fragment from meta.page.url', () => {
    const item = {
      meta: { page: { url: 'https://x.example/a/b?email=a@b.c#frag' } },
    };
    assert.equal(faroBeforeSend(item).meta.page.url, 'https://x.example/a/b');
  });

  it('sets unparseable URLs to an empty string', () => {
    const item = { meta: { page: { url: 'not a url' } } };
    assert.equal(faroBeforeSend(item).meta.page.url, '');
  });

  it('passes through items without meta.page', () => {
    const item = { meta: { app: { name: 'example-app' } } };
    assert.equal(faroBeforeSend(item), item);
  });
});
