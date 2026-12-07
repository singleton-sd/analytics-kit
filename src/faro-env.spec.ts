import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { resolveFaroEnvironment } from './faro-env.js';

const PRODUCTION_HOSTS = ['app.example.invalid', 'www.example.invalid'] as const;

describe('resolveFaroEnvironment', () => {
  it('maps a production hostname to production', () => {
    assert.equal(
      resolveFaroEnvironment({
        hostname: 'app.example.invalid',
        productionHostnames: PRODUCTION_HOSTS,
      }),
      'production',
    );
  });

  it('maps a second production hostname to production', () => {
    assert.equal(
      resolveFaroEnvironment({
        hostname: 'www.example.invalid',
        productionHostnames: PRODUCTION_HOSTS,
      }),
      'production',
    );
  });

  it('matches production hostnames case-insensitively', () => {
    assert.equal(
      resolveFaroEnvironment({
        hostname: 'APP.Example.INVALID.',
        productionHostnames: PRODUCTION_HOSTS,
      }),
      'production',
    );
  });

  it('maps a hostname that is not in the list to preview', () => {
    assert.equal(
      resolveFaroEnvironment({
        hostname: 'example.pages.dev',
        productionHostnames: PRODUCTION_HOSTS,
      }),
      'preview',
    );
  });

  it('maps a production hostname under /pr-preview/ to preview', () => {
    assert.equal(
      resolveFaroEnvironment({
        hostname: 'app.example.invalid',
        pathname: '/pr-preview/42/',
        productionHostnames: PRODUCTION_HOSTS,
      }),
      'preview',
    );
  });

  it('maps localhost to dev', () => {
    assert.equal(
      resolveFaroEnvironment({
        hostname: 'localhost',
        productionHostnames: PRODUCTION_HOSTS,
      }),
      'dev',
    );
  });

  it('maps 127.0.0.1 to dev', () => {
    assert.equal(
      resolveFaroEnvironment({
        hostname: '127.0.0.1',
        productionHostnames: PRODUCTION_HOSTS,
      }),
      'dev',
    );
  });

  it('maps [::1] and ::1 to dev', () => {
    assert.equal(
      resolveFaroEnvironment({
        hostname: '[::1]',
        productionHostnames: PRODUCTION_HOSTS,
      }),
      'dev',
    );
    assert.equal(
      resolveFaroEnvironment({
        hostname: '::1',
        productionHostnames: PRODUCTION_HOSTS,
      }),
      'dev',
    );
  });

  it('maps *.localhost to dev', () => {
    assert.equal(
      resolveFaroEnvironment({
        hostname: 'preview.localhost',
        productionHostnames: PRODUCTION_HOSTS,
      }),
      'dev',
    );
  });

  it('never returns production when the allowlist is empty', () => {
    assert.equal(
      resolveFaroEnvironment({
        hostname: 'app.example.invalid',
        productionHostnames: [],
      }),
      'preview',
    );
  });

  it('maps a production hostname to dev when isProductionBuild is false', () => {
    assert.equal(
      resolveFaroEnvironment({
        hostname: 'app.example.invalid',
        productionHostnames: PRODUCTION_HOSTS,
        isProductionBuild: false,
      }),
      'dev',
    );
  });

  it('maps a missing hostname to dev', () => {
    assert.equal(
      resolveFaroEnvironment({
        productionHostnames: PRODUCTION_HOSTS,
      }),
      'dev',
    );
  });
});
