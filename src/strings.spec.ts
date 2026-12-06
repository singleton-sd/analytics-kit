import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { UTM_FIELD_MAX } from './constants.js';
import { clip } from './strings.js';

/** Unpaired UTF-16 surrogate: high not followed by low, or low not preceded by high. */
const UNPAIRED_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

const GRIN = '\uD83D\uDE00';
const HIGH = '\uD83D';
const LOW = '\uDE00';
const REPLACEMENT = '\uFFFD';

describe('clip', () => {
  it('does not leave a lone high surrogate when a 150-unit cut lands mid-emoji', () => {
    assert.equal(GRIN.length, 2);
    const value = `${'a'.repeat(UTM_FIELD_MAX - 1)}${GRIN}`;
    assert.equal(value.length, UTM_FIELD_MAX + 1);
    const clipped = clip(value, UTM_FIELD_MAX);
    assert.ok(clipped);
    assert.ok(clipped.length <= UTM_FIELD_MAX);
    assert.equal(UNPAIRED_SURROGATE.test(clipped), false);
    assert.equal(clipped, `${'a'.repeat(UTM_FIELD_MAX - 1)}${REPLACEMENT}`);
  });

  it('replaces lone surrogates in the input with U+FFFD', () => {
    assert.equal(clip(HIGH, UTM_FIELD_MAX), REPLACEMENT);
    assert.equal(clip(LOW, UTM_FIELD_MAX), REPLACEMENT);
    assert.equal(clip(`ok${HIGH}more`, UTM_FIELD_MAX), `ok${REPLACEMENT}more`);
    assert.equal(clip(`${LOW}lead`, UTM_FIELD_MAX), `${REPLACEMENT}lead`);
    assert.equal(clip(`pair${GRIN}ok`, UTM_FIELD_MAX), `pair${GRIN}ok`);
    const twoHighs = clip(`x${HIGH}${HIGH}y`, UTM_FIELD_MAX);
    assert.equal(twoHighs, `x${REPLACEMENT}${REPLACEMENT}y`);
    assert.equal(UNPAIRED_SURROGATE.test(twoHighs ?? ''), false);
  });
});
