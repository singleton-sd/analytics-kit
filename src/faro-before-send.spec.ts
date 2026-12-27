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

  for (const url of [
    'about:blank',
    'file:///home/alex/page.html',
    'data:text/html,hello',
    'blob:https://x.example/7f9c2b1e-3d4a-4e5f-8a9b-0c1d2e3f4a5b',
  ]) {
    it(`sets ${url.split(':')[0]}: URLs to an empty string`, () => {
      assert.equal(faroBeforeSend({ meta: { page: { url } } }).meta.page.url, '');
    });
  }

  it('passes through items without meta.page', () => {
    const item = { meta: { app: { name: 'example-app' } } };
    assert.equal(faroBeforeSend(item), item);
  });
});
