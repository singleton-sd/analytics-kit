import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { initAnalytics } from './init.js';

const srcDir = path.dirname(fileURLToPath(import.meta.url));

describe('initAnalytics', () => {
  it('is a no-op: no script tag and no network', () => {
    const fetchCalls: unknown[][] = [];
    const createElementCalls: string[] = [];
    const appendCalls: unknown[] = [];
    const originalFetch = globalThis.fetch;

    const documentStub = {
      createElement(tag: string) {
        createElementCalls.push(tag);
        return { src: '', async: false };
      },
      head: {
        appendChild(node: unknown) {
          appendCalls.push(node);
          return node;
        },
      },
      body: {
        appendChild(node: unknown) {
          appendCalls.push(node);
          return node;
        },
      },
      querySelector() {
        return null;
      },
      getElementsByTagName() {
        return [];
      },
    };

    Object.defineProperty(globalThis, 'document', {
      value: documentStub,
      configurable: true,
      writable: true,
    });
    globalThis.fetch = ((...args: unknown[]) => {
      fetchCalls.push(args);
      return Promise.reject(new Error('network should not be used'));
    }) as typeof fetch;

    try {
      assert.doesNotThrow(() => initAnalytics({ websiteId: 'test-website-id' }));
      assert.deepEqual(createElementCalls, []);
      assert.deepEqual(appendCalls, []);
      assert.deepEqual(fetchCalls, []);
    } finally {
      globalThis.fetch = originalFetch;
      Reflect.deleteProperty(globalThis, 'document');
    }
  });

  it('does not mention a tracker host or script injection in source', () => {
    const source = readFileSync(path.join(srcDir, 'init.js'), 'utf8');
    assert.doesNotMatch(source, /createElement/);
    assert.doesNotMatch(source, /\bfetch\s*\(/);
    assert.doesNotMatch(source, /umami/i);
  });
});
