import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';

import { JSDOM } from 'jsdom';

import { createTurnstileFailureGate } from './faro-turnstile.js';

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
let activeDom: JSDOM | undefined;

function restoreDom(): void {
  activeDom?.window.close();
  activeDom = undefined;
  if (originalWindow === undefined) {
    Reflect.deleteProperty(globalThis, 'window');
  } else {
    Object.defineProperty(globalThis, 'window', originalWindow);
  }
  if (originalDocument === undefined) {
    Reflect.deleteProperty(globalThis, 'document');
  } else {
    Object.defineProperty(globalThis, 'document', originalDocument);
  }
}

function installDom(): JSDOM {
  restoreDom();
  const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    url: 'http://localhost/',
  });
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
  return dom;
}

afterEach(() => {
  restoreDom();
});

describe('createTurnstileFailureGate', () => {
  it('reports nothing when the widget expires before beginAttempt', () => {
    const failures: unknown[] = [];
    const gate = createTurnstileFailureGate({
      onFailure: (failure) => {
        failures.push(failure);
      },
    });
    gate.onWidgetExpired();
    gate.onWidgetError();
    assert.deepEqual(failures, []);
  });

  it('reports turnstile/0 once after beginAttempt and ignores a second callback', () => {
    const failures: unknown[] = [];
    const gate = createTurnstileFailureGate({
      onFailure: (failure) => {
        failures.push(failure);
      },
    });
    assert.equal(gate.beginAttempt(), true);
    gate.onWidgetExpired();
    gate.onWidgetError();
    assert.deepEqual(failures, [{ kind: 'turnstile', status: 0 }]);
  });

  it('does not report widget expiry after settle', () => {
    const failures: unknown[] = [];
    const gate = createTurnstileFailureGate({
      onFailure: (failure) => {
        failures.push(failure);
      },
    });
    assert.equal(gate.beginAttempt(), true);
    gate.settle();
    gate.onWidgetExpired();
    assert.deepEqual(failures, []);
  });

  it('does not report a script load error until beginAttempt, then reports once', () => {
    const failures: unknown[] = [];
    const gate = createTurnstileFailureGate({
      onFailure: (failure) => {
        failures.push(failure);
      },
    });
    const dom = installDom();
    const script = dom.window.document.createElement('script');
    const dispose = gate.watchScript(script);
    script.dispatchEvent(new dom.window.Event('error'));
    assert.deepEqual(failures, []);
    assert.equal(gate.beginAttempt(), false);
    assert.deepEqual(failures, [{ kind: 'turnstile', status: 0 }]);
    assert.equal(gate.beginAttempt(), false);
    assert.equal(failures.length, 1);
    gate.settle();
    assert.equal(gate.beginAttempt(), false);
    assert.equal(failures.length, 2);
    dispose();
  });

  it('never propagates onFailure throwing', () => {
    const gate = createTurnstileFailureGate({
      onFailure: () => {
        throw new Error('reporter failed');
      },
    });
    assert.equal(gate.beginAttempt(), true);
    assert.doesNotThrow(() => {
      gate.onWidgetError();
    });
  });
});
