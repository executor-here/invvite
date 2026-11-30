import assert from 'node:assert/strict';
import test from 'node:test';
import { Hono } from 'hono';
import {
  createSlidingWindowStore,
  createTieredWorkerRateLimiters,
  getWorkerIpKey,
  LIMITS,
  type WorkerAuthInfo,
} from './worker-rate-limit.ts';

test('getWorkerIpKey prioritizes cf-connecting-ip over x-forwarded-for', async () => {
  const app = new Hono();
  let observed = '';
  app.get('/ip', (c) => {
    observed = getWorkerIpKey(c);
    return c.text(observed);
  });

  await app.request('/ip', {
    headers: {
      'cf-connecting-ip': '203.0.113.42',
      'x-forwarded-for': '198.51.100.1',
    },
  });
  assert.equal(observed, '203.0.113.42');

  await app.request('/ip', {
    headers: { 'x-forwarded-for': '198.51.100.7, 10.0.0.1' },
  });
  assert.equal(observed, '198.51.100.7');
});

test('sliding window store enforces limits and respects bounded bucket cap', () => {
  let now = 1_000_000;
  const store = createSlidingWindowStore(60_000, () => now, 3);

  assert.equal(store.check('a', 2).allowed, true);
  assert.equal(store.check('a', 2).allowed, true);
  const blocked = store.check('a', 2);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec >= 1);

  // Adding 3 more distinct keys keeps bucket count <= 3
  store.check('b', 2);
  store.check('c', 2);
  store.check('d', 2);
  assert.ok(store.size() <= 3);

  now += 61_000;
  assert.equal(store.check('a', 2).allowed, true);
});

test('tiered Worker rate limiters enforce anonymous UID cap with 429 rate_limited and Retry-After', async () => {
  const now = 1_700_000_000_000;
  const { aiRateLimit } = createTieredWorkerRateLimiters(() => now);
  const app = new Hono<{ Variables: { auth: WorkerAuthInfo } }>();

  app.use('*', async (c, next) => {
    c.set('auth', { uid: 'anon-1', email: '', isAnonymous: true });
    await next();
  });
  app.post('/ai', aiRateLimit, (c) => c.json({ ok: true }));

  for (let i = 0; i < LIMITS.anonymous.aiPer5m; i += 1) {
    const res = await app.request('/ai', {
      method: 'POST',
      headers: { 'cf-connecting-ip': `198.51.100.${i + 1}` },
    });
    assert.equal(res.status, 200);
  }

  const denied = await app.request('/ai', {
    method: 'POST',
    headers: { 'cf-connecting-ip': '198.51.100.250' },
  });
  assert.equal(denied.status, 429);
  assert.ok(Number(denied.headers.get('retry-after')) >= 1);
  const body = (await denied.json()) as { error: string; retryAfterSec: number };
  assert.equal(body.error, 'rate_limited');
  assert.ok(body.retryAfterSec >= 1);
});
