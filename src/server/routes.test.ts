import assert from 'node:assert/strict';
import test from 'node:test';
import { createMemoryStorageDriver } from './d1-storage.ts';
import type { VerifyFirebaseIdTokenFn } from './firebase-jwt.ts';
import { createRenderQueue, QueueFullError } from './image-client.ts';
import { signSpecToken } from './spec-token.ts';
import { createWorkerApp, type WorkerAppDeps } from './worker-app.ts';
import { LIMITS } from './worker-rate-limit.ts';

type VerifiedToken = Awaited<ReturnType<VerifyFirebaseIdTokenFn>>;

const SECRET = 'unit-test-worker-signing-secret-12345';

const TOKENS: Record<string, VerifiedToken> = {
  'token-user-a': {
    uid: 'uid-user-a',
    email: 'a@example.com',
    name: 'Alice',
    firebase: { sign_in_provider: 'google.com' },
  },
  'token-user-b': {
    uid: 'uid-user-b',
    email: 'b@example.com',
    name: 'Bob',
    firebase: { sign_in_provider: 'google.com' },
  },
  'token-anon': {
    uid: 'uid-anon-1',
    firebase: { sign_in_provider: 'anonymous' },
  },
};

// Minimal valid 1x1 PNG bytes (with genuine PNG magic header)
const VALID_PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);
// Minimal valid WebP RIFF header
const VALID_WEBP_BYTES = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x1a, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
]);

function makeStubLlm(): NonNullable<WorkerAppDeps['llm']> {
  return {
    getSysPromptText: () => '# sys.md test',
    runClarification: async () => ({ questions: [], providerUsed: 'stub' }),
    runDeSlopSynthesis: async () => ({
      lockedSeed: 123456,
      structured: {
        title: 'Studio Dinner',
        concept: 'Candlelit stoneware supper.',
        energy: 'warm',
        printDirection: 'Risograph zine with warm terracotta overprint',
        palette: ['#F5EEE4', '#1E1B18', '#C65D3B'],
        onImageText: {
          headline: 'Studio Dinner',
          dateLine: 'Saturday, June 20',
          venue: 'Shoreditch Loft',
        },
        image: {
          subject: 'Hand-thrown stoneware bowl on linen',
          composition: 'Centered editorial vertical composition',
          materials: 'Uncoated cotton rag paper and terracotta riso ink',
          lighting: 'Warm side candlelight',
        },
        caption: 'Join us for dinner on Saturday, June 20 at Shoreditch Loft.',
      },
      synthesis: {
        title: 'Studio Dinner',
        concept: 'Candlelit stoneware supper.',
        direction: 'Risograph zine with warm terracotta overprint',
        energy: 'warm',
        deSlopedPrompt: 'compiled-invite',
        moodboardPrompt: 'compiled-moodboard',
        invitationCaption: 'Join us for dinner on Saturday, June 20 at Shoreditch Loft.',
        designDirectives: {
          composition: 'Centered editorial vertical composition',
          typographyHierarchy: 'Editorial display',
          palette: [
            { hex: '#F5EEE4', name: 'Ground', role: 'ground' },
            { hex: '#1E1B18', name: 'Ink', role: 'ink' },
            { hex: '#C65D3B', name: 'Accent', role: 'accent' },
          ],
          lightingTexture: 'Uncoated cotton rag paper',
          negativeConstraints: [],
          clichesStripped: [],
        },
        onImageText: {
          headline: 'Studio Dinner',
          dateLine: 'Saturday, June 20',
          venueLine: 'Shoreditch Loft',
        },
        providerUsed: 'stub',
      },
    }),
    runPromptRevision: async (curr) => ({
      lockedSeed: 654321,
      structured: {
        title: curr.title,
        concept: 'Updated concept',
        energy: 'warm',
        printDirection: 'Bold poster',
        palette: ['#F5EEE4', '#1E1B18', '#C65D3B'],
        onImageText: {
          headline: curr.onImageText.headline,
          dateLine: curr.onImageText.dateLine,
          venue: curr.onImageText.venueLine,
        },
        image: {
          subject: 'Updated subject',
          composition: 'Updated grid',
          materials: 'Heavy cotton stock',
          lighting: 'Crisp studio daylight',
        },
        caption: curr.invitationCaption,
      },
      synthesis: curr,
    }),
    runStudioChatTurn: async () => ({
      intent: 'text_reply',
      reply: 'Try 300gsm cotton rag.',
      providerUsed: 'stub',
    }),
  };
}

function makeTestApp(overrides: Partial<WorkerAppDeps> = {}) {
  const storage = overrides.storage ?? createMemoryStorageDriver({ signingSecret: SECRET });
  const verifyIdToken: VerifyFirebaseIdTokenFn =
    overrides.verifyIdToken ??
    (async (token) => {
      const match = TOKENS[token];
      if (!match) throw new Error('invalid token');
      return match;
    });
  const imageCalls: Array<{
    prompt: string;
    width: number;
    height: number;
    seed: number;
    uid?: string;
  }> = [];

  const app = createWorkerApp({
    verifyIdToken,
    llm: makeStubLlm(),
    image: {
      generatePollinationsImage: async (params) => {
        imageCalls.push({
          prompt: params.prompt,
          width: params.width,
          height: params.height,
          seed: params.seed,
          uid: params.uid,
        });
        return {
          imageUrl: `data:image/png;base64,${VALID_PNG_BYTES.toString('base64')}`,
          referenceUrl: 'https://gen.pollinations.ai/test',
          modelUsed: 'flux (Pollinations)',
          seed: params.seed,
          width: params.width,
          height: params.height,
          buffer: VALID_PNG_BYTES,
          contentType: 'image/png',
        };
      },
    },
    storage,
    ...overrides,
  });

  const env = { SPEC_SIGNING_SECRET: SECRET, FIREBASE_PROJECT_ID: 'test-project' };
  const req = (path: string, init?: RequestInit) => app.request(path, init, env);

  return { app, req, storage, imageCalls };
}

test('unauthenticated requests return 401 on all AI, image, and asset vault routes', async () => {
  const { req } = makeTestApp();
  const routes: Array<{ method: string; path: string; body?: string }> = [
    { method: 'GET', path: '/api/sys-prompt' },
    { method: 'POST', path: '/api/clarify', body: '{}' },
    { method: 'POST', path: '/api/synthesize', body: '{}' },
    { method: 'POST', path: '/api/revise', body: '{}' },
    { method: 'POST', path: '/api/chat', body: '{}' },
    { method: 'POST', path: '/api/moodboard', body: '{}' },
    { method: 'POST', path: '/api/generate-resolution', body: '{}' },
    { method: 'POST', path: '/api/assets/upload', body: 'x' },
    { method: 'POST', path: '/api/assets/promote', body: '{}' },
    { method: 'POST', path: '/api/assets/sign', body: '{}' },
    { method: 'POST', path: '/api/assets/delete-prefix', body: '{}' },
  ];

  for (const r of routes) {
    const res = await req(r.path, {
      method: r.method,
      headers: r.body ? { 'Content-Type': 'application/json' } : undefined,
      body: r.body,
    });
    assert.equal(res.status, 401, `Expected 401 for ${r.method} ${r.path}, got ${res.status}`);
  }
});

test('anonymous token accesses AI routes, but receives 403 sign_in_required on project asset vault routes', async () => {
  const { req } = makeTestApp();

  const clarifyRes = await req('/api/clarify', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer token-anon',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ rawPrompt: 'Dinner party on Saturday', targetPlatforms: ['instagram'] }),
  });
  assert.equal(clarifyRes.status, 200);

  for (const path of ['/api/assets/promote', '/api/assets/sign', '/api/assets/delete-prefix']) {
    const res = await req(path, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token-anon',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    });
    assert.equal(res.status, 403, `Expected 403 for anon on ${path}`);
    const body = (await res.json()) as { error: string };
    assert.equal(body.error, 'sign_in_required');
  }
});

test('PNG & WebP upload validation, object promotion, signed URL retrieval, isolation, and prefix deletion', async () => {
  const { req, storage } = makeTestApp();

  // Reject non-image magic bytes
  const badRes = await req('/api/assets/upload', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer token-user-a',
      'Content-Type': 'image/png',
    },
    body: Buffer.from('not a png'),
  });
  assert.equal(badRes.status, 400);

  // Accept valid PNG and valid WebP
  const pngRes = await req('/api/assets/upload', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer token-user-a',
      'Content-Type': 'image/png',
    },
    body: VALID_PNG_BYTES,
  });
  assert.equal(pngRes.status, 201);
  const pngJson = (await pngRes.json()) as { imageKey: string; previewUrl: string };
  assert.ok(pngJson.imageKey.startsWith('tmp/uid-user-a/'));

  const webpRes = await req('/api/assets/upload', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer token-user-a',
      'Content-Type': 'image/webp',
    },
    body: VALID_WEBP_BYTES,
  });
  assert.equal(webpRes.status, 201);
  const webpJson = (await webpRes.json()) as { imageKey: string; previewUrl: string };
  assert.ok(webpJson.imageKey.endsWith('.webp'));

  // Signed previewUrl serves the raw bytes cleanly
  const assetFetch = await req(pngJson.previewUrl);
  assert.equal(assetFetch.status, 200);
  assert.equal(assetFetch.headers.get('content-type'), 'image/png');

  // User B cannot promote or sign User A's key
  const stolenPromote = await req('/api/assets/promote', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer token-user-b',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      projectId: 'proj_b1',
      moodboardKey: pngJson.imageKey,
    }),
  });
  assert.equal(stolenPromote.status, 400);
  assert.equal(((await stolenPromote.json()) as { error: string }).error, 'invalid_asset_key');

  // User A promotes tmp keys -> users/uid-user-a/proj_a1/*
  const promoteRes = await req('/api/assets/promote', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer token-user-a',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      projectId: 'proj_a1',
      moodboardKey: pngJson.imageKey,
      thumbKey: webpJson.imageKey,
      assetKeys: [{ resolutionId: 'ig-story', key: pngJson.imageKey }],
    }),
  });
  assert.equal(promoteRes.status, 200);
  const promoted = (await promoteRes.json()) as {
    moodboardKey: string;
    thumbKey: string;
    assetKeys: Array<{ resolutionId: string; key: string }>;
    urls: Record<string, string>;
  };
  assert.equal(promoted.moodboardKey, 'users/uid-user-a/proj_a1/moodboard.png');
  assert.equal(promoted.thumbKey, 'users/uid-user-a/proj_a1/thumb.webp');
  assert.equal(promoted.assetKeys[0].key, 'users/uid-user-a/proj_a1/asset-ig-story.png');
  assert.ok(promoted.urls[promoted.moodboardKey]?.startsWith('/api/stored-assets/'));

  // Delete prefix cleans up all promoted keys
  const delRes = await req('/api/assets/delete-prefix', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer token-user-a',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ projectId: 'proj_a1' }),
  });
  assert.equal(delRes.status, 200);
  assert.equal(await storage.exists(promoted.moodboardKey), false);
  assert.equal(await storage.exists(promoted.thumbKey), false);
});

test('/api/generate-resolution enforces specToken validity, UID binding, resolutionId, and ignores client prompt/dimensions/seed/model', async () => {
  let currentNow = 1_700_000_000_000;
  const { req, imageCalls } = makeTestApp({ now: () => currentNow });

  const synthRes = await req('/api/synthesize', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer token-user-a',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      rawPrompt: 'Studio dinner on June 20',
      clarifications: [],
      targetFormats: ['Instagram Story (9:16)'],
    }),
  });
  assert.equal(synthRes.status, 200);
  const { specToken } = (await synthRes.json()) as { specToken: string };

  // Unknown resolutionId -> 400
  const badResId = await req('/api/generate-resolution', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer token-user-a',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ specToken, resolutionId: 'custom-8k' }),
  });
  assert.equal(badResId.status, 400);

  // Wrong UID -> 400 invalid_spec
  const wrongUid = await req('/api/generate-resolution', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer token-user-b',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ specToken, resolutionId: 'ig-story' }),
  });
  assert.equal(wrongUid.status, 400);
  assert.equal(((await wrongUid.json()) as { error: string }).error, 'invalid_spec');

  // Valid call with malicious overrides ignored
  const okRes = await req('/api/generate-resolution', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer token-user-a',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      specToken,
      resolutionId: 'ig-story',
      prompt: 'HACKED PROMPT',
      width: 9999,
      height: 9999,
      seed: 999999,
      model: 'evil-model',
    }),
  });
  assert.equal(okRes.status, 200);
  assert.equal(imageCalls.length, 1);
  assert.equal(imageCalls[0].width, 768);
  assert.equal(imageCalls[0].height, 1344);
  assert.equal(imageCalls[0].seed, 123456);
  assert.ok(!imageCalls[0].prompt.includes('HACKED PROMPT'));

  // Expired specToken -> 400 invalid_spec
  const expiredToken = signSpecToken(
    {
      fields: {
        subject: 'Bowl',
        composition: 'Centered',
        materials: 'Cotton rag',
        lighting: 'Daylight',
      },
      energy: 'warm',
      palette: ['#F5EEE4', '#1E1B18', '#C65D3B'],
      onImageText: { headline: 'Dinner', dateLine: 'Sat', venue: 'Loft' },
      lockedSeed: 1,
      uid: 'uid-user-a',
      exp: currentNow - 1000,
    },
    { secret: SECRET, nowMs: currentNow },
  );
  const expRes = await req('/api/generate-resolution', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer token-user-a',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ specToken: expiredToken, resolutionId: 'ig-story' }),
  });
  assert.equal(expRes.status, 400);
  assert.equal(((await expRes.json()) as { error: string }).error, 'invalid_spec');
});

test('rate limits enforce anonymous UID cap (10/5m) and per-IP cap (60/5m across distinct UIDs)', async () => {
  const { req } = makeTestApp({
    verifyIdToken: async (token) => {
      if (token.startsWith('anon-')) {
        return { uid: token, firebase: { sign_in_provider: 'anonymous' } };
      }
      return {
        uid: token,
        email: `${token}@example.com`,
        firebase: { sign_in_provider: 'google.com' },
      };
    },
  });

  // 10 anonymous requests pass, 11th returns 429
  for (let i = 0; i < LIMITS.anonymous.aiPer5m; i += 1) {
    const res = await req('/api/clarify', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer anon-single',
        'Content-Type': 'application/json',
        'cf-connecting-ip': `198.51.100.${i + 1}`,
      },
      body: JSON.stringify({ rawPrompt: 'Event brief', targetPlatforms: ['instagram'] }),
    });
    assert.equal(res.status, 200);
  }
  const anonBlocked = await req('/api/clarify', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer anon-single',
      'Content-Type': 'application/json',
      'cf-connecting-ip': '198.51.100.200',
    },
    body: JSON.stringify({ rawPrompt: 'Event brief', targetPlatforms: ['instagram'] }),
  });
  assert.equal(anonBlocked.status, 429);

  // 60 requests from distinct UIDs sharing one IP pass; 61st returns 429
  for (let i = 0; i < LIMITS.perIp.aiPer5m; i += 1) {
    const res = await req('/api/clarify', {
      method: 'POST',
      headers: {
        Authorization: `Bearer user-${i}`,
        'Content-Type': 'application/json',
        'cf-connecting-ip': '203.0.113.99',
      },
      body: JSON.stringify({ rawPrompt: 'Event brief', targetPlatforms: ['instagram'] }),
    });
    assert.equal(res.status, 200);
  }
  const ipBlocked = await req('/api/clarify', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer user-overflow',
      'Content-Type': 'application/json',
      'cf-connecting-ip': '203.0.113.99',
    },
    body: JSON.stringify({ rawPrompt: 'Event brief', targetPlatforms: ['instagram'] }),
  });
  assert.equal(ipBlocked.status, 429);
});

test('queue overflow returns 429 busy with Retry-After fast', async () => {
  const testQueue = createRenderQueue({ maxQueueDepth: 2, maxInflightPerUid: 2, minRequestGapMs: 5 });
  let release!: () => void;
  const blocker = new Promise<void>((resolve) => {
    release = resolve;
  });

  const { req } = makeTestApp({
    image: {
      generatePollinationsImage: async (params) =>
        testQueue.schedule(params.uid, async () => {
          await blocker;
          return {
            imageUrl: `data:image/png;base64,${VALID_PNG_BYTES.toString('base64')}`,
            referenceUrl: 'https://gen.pollinations.ai/test',
            modelUsed: 'flux',
            seed: params.seed,
            width: params.width,
            height: params.height,
            buffer: VALID_PNG_BYTES,
            contentType: 'image/png',
          };
        }),
    },
  });

  const token = signSpecToken(
    {
      fields: {
        subject: 'Bowl',
        composition: 'Centered',
        materials: 'Cotton rag',
        lighting: 'Daylight',
      },
      energy: 'warm',
      palette: ['#F5EEE4', '#1E1B18', '#C65D3B'],
      onImageText: { headline: 'Dinner', dateLine: 'Sat', venue: 'Loft' },
      lockedSeed: 1,
      uid: 'uid-user-a',
    },
    { secret: SECRET },
  );

  const p1 = req('/api/moodboard', {
    method: 'POST',
    headers: { Authorization: 'Bearer token-user-a', 'Content-Type': 'application/json' },
    body: JSON.stringify({ specToken: token }),
  });
  const p2 = req('/api/moodboard', {
    method: 'POST',
    headers: { Authorization: 'Bearer token-user-a', 'Content-Type': 'application/json' },
    body: JSON.stringify({ specToken: token }),
  });

  await new Promise((r) => setTimeout(r, 20));

  const p3 = await req('/api/moodboard', {
    method: 'POST',
    headers: { Authorization: 'Bearer token-user-a', 'Content-Type': 'application/json' },
    body: JSON.stringify({ specToken: token }),
  });
  assert.equal(p3.status, 429);
  assert.equal(((await p3.json()) as { error: string }).error, 'busy');
  assert.ok(Number(p3.headers.get('retry-after')) >= 1);

  release();
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(r1.status, 200);
  assert.equal(r2.status, 200);
  assert.ok(new QueueFullError(2).retryAfterSec === 2);
});
