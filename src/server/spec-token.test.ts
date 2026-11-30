import assert from 'node:assert/strict';
import test from 'node:test';
import { signSpecToken, verifySpecToken } from './spec-token.ts';

const TEST_SECRET = 'test-signing-secret-at-least-32-chars-long';

const SAMPLE_PAYLOAD = {
  fields: {
    subject: 'Hand-carved linocut fig branch centered on warm linen',
    composition: 'Asymmetric Swiss grid with wide margins',
    materials: 'Uncoated cotton rag paper and matte black ink',
    lighting: 'Even archival studio daylight',
  },
  energy: 'warm' as const,
  palette: ['#FDF3E7', '#2B1810', '#C4532D'],
  onImageText: {
    headline: 'Maya Turns 30',
    dateLine: 'Saturday, November 28',
    venue: 'Greenhouse Studio',
  },
  lockedSeed: 482914,
  uid: 'user-a',
};

test('signSpecToken and verifySpecToken round-trip validly for matching uid', () => {
  const now = 1_700_000_000_000;
  const token = signSpecToken(SAMPLE_PAYLOAD, { secret: TEST_SECRET, nowMs: now });
  const verified = verifySpecToken(token, 'user-a', { secret: TEST_SECRET, nowMs: now + 1000 });
  assert.equal(verified.ok, true);
  if (verified.ok) {
    assert.equal(verified.payload.lockedSeed, 482914);
    assert.equal(verified.payload.uid, 'user-a');
    assert.equal(verified.payload.onImageText.headline, 'Maya Turns 30');
  }
});

test('verifySpecToken rejects tampered payload, wrong uid, and expired tokens', () => {
  const now = 1_700_000_000_000;
  const token = signSpecToken(SAMPLE_PAYLOAD, { secret: TEST_SECRET, nowMs: now });

  const [body, sig] = token.split('.');
  const tamperedBody = Buffer.from(
    JSON.stringify({ ...SAMPLE_PAYLOAD, lockedSeed: 999999, exp: now + 60_000 }),
    'utf-8',
  ).toString('base64url');
  assert.deepEqual(
    verifySpecToken(`${tamperedBody}.${sig}`, 'user-a', { secret: TEST_SECRET, nowMs: now }),
    { ok: false, reason: 'invalid_signature' },
  );

  assert.deepEqual(verifySpecToken(token, 'user-b', { secret: TEST_SECRET, nowMs: now }), {
    ok: false,
    reason: 'uid_mismatch',
  });

  assert.deepEqual(
    verifySpecToken(token, 'user-a', { secret: TEST_SECRET, nowMs: now + 25 * 60 * 60 * 1000 }),
    { ok: false, reason: 'expired' },
  );

  assert.deepEqual(verifySpecToken('not-a-valid-token', 'user-a', { secret: TEST_SECRET }), {
    ok: false,
    reason: 'malformed',
  });

  assert.deepEqual(
    verifySpecToken(`${body}.wrongsig`, 'user-a', { secret: TEST_SECRET, nowMs: now }),
    { ok: false, reason: 'invalid_signature' },
  );
});
