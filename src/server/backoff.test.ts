import assert from 'node:assert/strict';
import test from 'node:test';
import { jitter, MAX_RETRY_AFTER_MS, MIN_RETRY_AFTER_MS, parseRetryAfter } from './backoff.ts';

test('jitter stays strictly within [0.8x, 1.2x] bounds', () => {
  assert.equal(jitter(10_000, () => 0), 8_000);
  assert.equal(jitter(10_000, () => 0.5), 10_000);
  assert.equal(jitter(10_000, () => 1), 12_000);
  assert.equal(jitter(0), 0);
  assert.equal(jitter(-500), 0);

  for (let i = 0; i < 50; i += 1) {
    const val = jitter(30_000);
    assert.ok(val >= 24_000 && val <= 36_000, `jittered value ${val} out of bounds`);
  }
});

test('parseRetryAfter supports delta-seconds and clamps to [1s, 120s]', () => {
  assert.equal(parseRetryAfter('12'), 12_000);
  assert.equal(parseRetryAfter(' 0 '), MIN_RETRY_AFTER_MS);
  assert.equal(parseRetryAfter('0.2'), MIN_RETRY_AFTER_MS);
  assert.equal(parseRetryAfter('999'), MAX_RETRY_AFTER_MS);
});

test('parseRetryAfter supports HTTP-date and clamps to [1s, 120s]', () => {
  const now = Date.UTC(2026, 10, 27, 12, 0, 0);
  const plus45s = new Date(now + 45_000).toUTCString();
  const plus10m = new Date(now + 600_000).toUTCString();
  const past = new Date(now - 30_000).toUTCString();

  assert.equal(parseRetryAfter(plus45s, now), 45_000);
  assert.equal(parseRetryAfter(plus10m, now), MAX_RETRY_AFTER_MS);
  assert.equal(parseRetryAfter(past, now), MIN_RETRY_AFTER_MS);
});

test('parseRetryAfter returns null for missing or invalid values', () => {
  assert.equal(parseRetryAfter(null), null);
  assert.equal(parseRetryAfter(undefined), null);
  assert.equal(parseRetryAfter(''), null);
  assert.equal(parseRetryAfter('   '), null);
  assert.equal(parseRetryAfter('-5'), null);
  assert.equal(parseRetryAfter('not-a-date'), null);
});
