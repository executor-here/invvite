import crypto from 'node:crypto';
import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { z } from 'zod';
import {
  ALL_RESOLUTIONS,
  RENDER_TEXT_IN_IMAGE,
  type SynthesisResult,
} from '../lib/studio-logic.ts';
import {
  createMemoryStorageDriver,
  D1StorageDriver,
  extensionForMime,
  getDefaultSignedUrlTtlSec,
  isCleanStorageKey,
  isOwnedAnyProjectKeyForUid,
  isValidAssetKeyForUid,
  mimeForKey,
  verifyLocalAssetParams,
  type D1DatabaseLike,
  type StorageDriver,
} from './d1-storage.ts';
import {
  createFirebaseJwtVerifier,
  type VerifyFirebaseIdTokenFn,
} from './firebase-jwt.ts';
import {
  generatePollinationsImage,
  QueueFullError,
} from './image-client.ts';
import {
  getSysPromptText,
  runClarification,
  runDeSlopSynthesis,
  runPromptRevision,
  runStudioChatTurn,
} from './llm-client.ts';
import { compilePrompt } from './prompt-compiler.ts';
import {
  getSpecSigningSecret,
  signSpecToken,
  verifySpecToken,
} from './spec-token.ts';
import { SynthesisFailedError, type AvoidSpec } from './synthesis-schema.ts';
import {
  createTieredWorkerRateLimiters,
  type WorkerAuthInfo,
} from './worker-rate-limit.ts';

export interface WorkerBindings {
  ASSETS?: { fetch(request: Request): Promise<Response> };
  ASSETS_DB?: D1DatabaseLike;
  FIREBASE_PROJECT_ID?: string;
  GROQ_API_KEY?: string;
  GROQ_BASE_URL?: string;
  GROQ_MODEL?: string;
  GEMINI_API_KEY?: string;
  POLLINATIONS_API_KEY?: string;
  POLLINATIONS_BASE_URL?: string;
  POLLINATIONS_PRIMARY_MODEL?: string;
  POLLINATIONS_FALLBACK_MODEL?: string;
  SPEC_SIGNING_SECRET?: string;
  SIGNED_URL_TTL_SEC?: string;
  ENVIRONMENT?: string;
}

export interface WorkerVariables {
  auth: WorkerAuthInfo;
}

export interface WorkerAppDeps {
  verifyIdToken?: VerifyFirebaseIdTokenFn;
  llm?: {
    getSysPromptText: typeof getSysPromptText;
    runClarification: typeof runClarification;
    runDeSlopSynthesis: typeof runDeSlopSynthesis;
    runPromptRevision: typeof runPromptRevision;
    runStudioChatTurn: typeof runStudioChatTurn;
  };
  image?: {
    generatePollinationsImage: typeof generatePollinationsImage;
  };
  storage?: StorageDriver;
  now?: () => number;
}

const MAX_JSON_BYTES = 1 * 1024 * 1024;
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function isPngBuffer(buf: Uint8Array): boolean {
  if (buf.byteLength < PNG_MAGIC.length) return false;
  for (let i = 0; i < PNG_MAGIC.length; i += 1) {
    if (buf[i] !== PNG_MAGIC[i]) return false;
  }
  return true;
}

function isWebpBuffer(buf: Uint8Array): boolean {
  if (buf.byteLength < 12) return false;
  // RIFF....WEBP
  return (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  );
}

const VALID_RESOLUTIONS_BY_ID = new Map(ALL_RESOLUTIONS.map((r) => [r.id, r]));

const AvoidPayloadSchema = z
  .object({
    palettes: z
      .array(z.array(z.string().regex(/^#[0-9A-Fa-f]{6}$/)).min(1).max(6))
      .max(12)
      .default([]),
    directions: z.array(z.string().trim().min(1).max(200)).max(12).default([]),
  })
  .optional();

function parseAvoidPayload(raw: unknown): AvoidSpec | undefined {
  const parsed = AvoidPayloadSchema.safeParse(raw);
  if (!parsed.success || !parsed.data) return undefined;
  return {
    palettes: parsed.data.palettes.map((p) => p.map((hex) => hex.toUpperCase())),
    directions: parsed.data.directions,
  };
}

function getEnvValue(c: Context<{ Bindings: WorkerBindings; Variables: WorkerVariables }>, key: keyof WorkerBindings): string {
  const fromBinding = c.env?.[key];
  if (typeof fromBinding === 'string' && fromBinding.trim()) {
    return fromBinding.trim();
  }
  if (typeof process !== 'undefined') {
    const fromProc = process.env?.[key];
    if (typeof fromProc === 'string' && fromProc.trim()) {
      return fromProc.trim();
    }
  }
  return '';
}

function syncRuntimeEnvFromBindings(env: WorkerBindings | undefined): void {
  if (!env || typeof process === 'undefined' || !process.env) return;
  const keys: Array<keyof WorkerBindings> = [
    'FIREBASE_PROJECT_ID',
    'GROQ_API_KEY',
    'GROQ_BASE_URL',
    'GROQ_MODEL',
    'GEMINI_API_KEY',
    'POLLINATIONS_API_KEY',
    'POLLINATIONS_BASE_URL',
    'POLLINATIONS_PRIMARY_MODEL',
    'POLLINATIONS_FALLBACK_MODEL',
    'SPEC_SIGNING_SECRET',
    'SIGNED_URL_TTL_SEC',
  ];
  for (const key of keys) {
    const val = env[key];
    if (typeof val === 'string' && val.trim() && !process.env[key]) {
      process.env[key] = val.trim();
    }
  }
}

async function readJsonBodyBounded(
  c: Context<{ Bindings: WorkerBindings; Variables: WorkerVariables }>,
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; status: 400 | 413; error: string }> {
  const lenHeader = Number(c.req.header('content-length') || 0);
  if (Number.isFinite(lenHeader) && lenHeader > MAX_JSON_BYTES) {
    return { ok: false, status: 413, error: 'Request payload exceeds 1MB limit.' };
  }
  const text = await c.req.text();
  if (new TextEncoder().encode(text).byteLength > MAX_JSON_BYTES) {
    return { ok: false, status: 413, error: 'Request payload exceeds 1MB limit.' };
  }
  if (!text.trim()) {
    return { ok: true, data: {} };
  }
  try {
    const parsed = JSON.parse(text) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, status: 400, error: 'Expected a JSON object body.' };
    }
    return { ok: true, data: parsed as Record<string, unknown> };
  } catch {
    return { ok: false, status: 400, error: 'Invalid JSON request body.' };
  }
}

function getSigningSecretForContext(
  c: Context<{ Bindings: WorkerBindings; Variables: WorkerVariables }>,
): string {
  const envSecret = getEnvValue(c, 'SPEC_SIGNING_SECRET') || undefined;
  const isProd = getEnvValue(c, 'ENVIRONMENT') === 'production';
  return getSpecSigningSecret(envSecret, isProd);
}

function resolveStorageForContext(
  c: Context<{ Bindings: WorkerBindings; Variables: WorkerVariables }>,
  injectedStorage: StorageDriver | undefined,
  fallbackMemoryStorage: StorageDriver,
): StorageDriver {
  if (injectedStorage) return injectedStorage;
  if (c.env?.ASSETS_DB) {
    return new D1StorageDriver(c.env.ASSETS_DB, {
      signingSecret: getSigningSecretForContext(c),
    });
  }
  return fallbackMemoryStorage;
}

export function createWorkerApp(overrides: WorkerAppDeps = {}) {
  const app = new Hono<{ Bindings: WorkerBindings; Variables: WorkerVariables }>();
  const now = overrides.now ?? (() => Date.now());
  const llm = overrides.llm ?? {
    getSysPromptText,
    runClarification,
    runDeSlopSynthesis,
    runPromptRevision,
    runStudioChatTurn,
  };
  const image = overrides.image ?? { generatePollinationsImage };
  const fallbackMemoryStorage = createMemoryStorageDriver();
  const rateLimiters = createTieredWorkerRateLimiters(now);

  // Sync Cloudflare Worker env bindings onto process.env so shared LLM/Image helpers work identically
  app.use('/api/*', async (c, next) => {
    syncRuntimeEnvFromBindings(c.env);
    await next();
  });

  const resolveVerifier = (
    c: Context<{ Bindings: WorkerBindings; Variables: WorkerVariables }>,
  ): VerifyFirebaseIdTokenFn => {
    if (overrides.verifyIdToken) return overrides.verifyIdToken;
    const projectId =
      getEnvValue(c, 'FIREBASE_PROJECT_ID') ||
      (typeof process !== 'undefined' ? process.env?.VITE_FIREBASE_PROJECT_ID?.trim() || '' : '');
    return createFirebaseJwtVerifier(projectId, { now });
  };

  const requireAuth: MiddlewareHandler<{
    Bindings: WorkerBindings;
    Variables: WorkerVariables;
  }> = async (c, next) => {
    const header = c.req.header('authorization');
    if (!header?.startsWith('Bearer ')) {
      return c.json({ error: 'Authentication required.' }, 401);
    }
    const token = header.slice(7).trim();
    if (!token) {
      return c.json({ error: 'Authentication required.' }, 401);
    }

    try {
      const verifier = resolveVerifier(c);
      const decoded = await verifier(token);
      if (!decoded.uid) {
        return c.json({ error: 'Invalid authentication token.' }, 401);
      }
      const isAnonymous = decoded.firebase?.sign_in_provider === 'anonymous';
      c.set('auth', {
        uid: decoded.uid,
        email: decoded.email || (isAnonymous ? '' : `${decoded.uid}@firebase.local`),
        name: decoded.name,
        isAnonymous,
      });
      await next();
    } catch {
      return c.json({ error: 'Invalid or expired authentication token.' }, 401);
    }
  };

  const requireNonAnonymous: MiddlewareHandler<{
    Bindings: WorkerBindings;
    Variables: WorkerVariables;
  }> = async (c, next) => {
    return requireAuth(c, async () => {
      const auth = c.get('auth');
      if (!auth || auth.isAnonymous) {
        c.res = c.json({ error: 'sign_in_required' }, 403);
        return;
      }
      await next();
    });
  };

  // Health check
  app.get('/api/health', (c) => {
    const groqKey = getEnvValue(c, 'GROQ_API_KEY');
    const geminiKey = getEnvValue(c, 'GEMINI_API_KEY');
    const pollinationsKey = getEnvValue(c, 'POLLINATIONS_API_KEY');
    return c.json({
      ok: true,
      runtime: 'cloudflare-workers',
      storage: overrides.storage ? overrides.storage.kind : c.env?.ASSETS_DB ? 'd1' : 'memory',
      providers: {
        groqConfigured: Boolean(groqKey && !/^(MY_|YOUR_|PLACEHOLDER)/i.test(groqKey)),
        groqModel: getEnvValue(c, 'GROQ_MODEL') || 'openai/gpt-oss-120b',
        geminiConfigured: Boolean(geminiKey && !/^(MY_|YOUR_|PLACEHOLDER)/i.test(geminiKey)),
        pollinationsKeyConfigured: Boolean(
          pollinationsKey && !/^(MY_|YOUR_|PLACEHOLDER)/i.test(pollinationsKey),
        ),
      },
    });
  });

  // Signed binary asset retrieval (supports HMAC-signed query params or owner Bearer token)
  app.get('/api/stored-assets/*', async (c) => {
    const rawSuffix = c.req.path.replace(/^\/api\/stored-assets\/+/, '');
    let key: string;
    try {
      key = decodeURIComponent(rawSuffix);
    } catch {
      return c.json({ error: 'Invalid asset path.' }, 400);
    }
    if (!isCleanStorageKey(key)) {
      return c.json({ error: 'Invalid asset key.' }, 400);
    }

    const exp = c.req.query('exp');
    const sig = c.req.query('sig');
    let signingSecret: string;
    try {
      signingSecret = getSigningSecretForContext(c);
    } catch {
      return c.json({ error: 'Signing secret is not configured.' }, 500);
    }

    const hasValidSig = verifyLocalAssetParams(key, exp, sig, now(), signingSecret);
    if (!hasValidSig) {
      const authHeader = c.req.header('authorization');
      if (!authHeader?.startsWith('Bearer ')) {
        return c.json({ error: 'Authentication required.' }, 401);
      }
      try {
        const decoded = await resolveVerifier(c)(authHeader.slice(7).trim());
        if (!decoded.uid) {
          return c.json({ error: 'Invalid token.' }, 401);
        }
        if (!isOwnedAnyProjectKeyForUid(key, decoded.uid)) {
          return c.json({ error: 'Forbidden asset key.' }, 403);
        }
      } catch {
        return c.json({ error: 'Invalid or expired token.' }, 401);
      }
    }

    const storage = resolveStorageForContext(c, overrides.storage, fallbackMemoryStorage);
    const buf = await storage.getBuffer(key);
    if (!buf) {
      return c.json({ error: 'Asset not found.' }, 404);
    }

    return new Response(new Uint8Array(buf), {
      status: 200,
      headers: {
        'Content-Type': mimeForKey(key),
        'Cache-Control': 'private, max-age=300',
      },
    });
  });

  app.get('/api/sys-prompt', requireAuth, (c) => {
    return c.json({ content: llm.getSysPromptText() });
  });

  // ── AI Routes ──────────────────────────────────────────────────────────────

  app.post('/api/clarify', requireAuth, rateLimiters.aiRateLimit, async (c) => {
    const parsed = await readJsonBodyBounded(c);
    if (!parsed.ok) return c.json({ error: parsed.error }, parsed.status);

    const rawPrompt = typeof parsed.data.rawPrompt === 'string' ? parsed.data.rawPrompt.trim() : '';
    const targetPlatforms = Array.isArray(parsed.data.targetPlatforms)
      ? parsed.data.targetPlatforms.map(String).slice(0, 10)
      : ['instagram'];

    if (!rawPrompt || rawPrompt.length > 4000) {
      return c.json({ error: 'Please provide an event prompt between 1 and 4000 characters.' }, 400);
    }

    try {
      const result = await llm.runClarification(rawPrompt, targetPlatforms);
      return c.json(result);
    } catch (error) {
      console.error('POST /api/clarify error:', error);
      return c.json(
        { error: error instanceof Error ? error.message : 'Clarification failed.' },
        502,
      );
    }
  });

  app.post('/api/synthesize', requireAuth, rateLimiters.aiRateLimit, async (c) => {
    const parsed = await readJsonBodyBounded(c);
    if (!parsed.ok) return c.json({ error: parsed.error }, parsed.status);

    const rawPrompt = typeof parsed.data.rawPrompt === 'string' ? parsed.data.rawPrompt.trim() : '';
    const clarifications = Array.isArray(parsed.data.clarifications)
      ? parsed.data.clarifications
          .slice(0, 10)
          .map((item) => {
            const rec = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
            return {
              dimension: String(rec.dimension || 'general').slice(0, 40),
              question: String(rec.question || '').slice(0, 300),
              answer: String(rec.answer || '').slice(0, 1000),
            };
          })
          .filter((item) => item.answer.trim().length > 0)
      : [];
    const targetFormats = Array.isArray(parsed.data.targetFormats)
      ? parsed.data.targetFormats.map(String).slice(0, 16)
      : ['Instagram Story (9:16)', 'Instagram Square (1:1)'];
    const avoid = parseAvoidPayload(parsed.data.avoid);

    if (!rawPrompt || rawPrompt.length > 4000) {
      return c.json({ error: 'Please provide a valid event brief.' }, 400);
    }

    try {
      const result = await llm.runDeSlopSynthesis(rawPrompt, clarifications, targetFormats, {
        avoid,
      });
      const auth = c.get('auth');
      const specToken = signSpecToken(
        {
          fields: result.structured.image,
          energy: result.structured.energy,
          palette: result.structured.palette,
          onImageText: result.structured.onImageText,
          lockedSeed: result.lockedSeed,
          uid: auth.uid,
        },
        { secret: getSigningSecretForContext(c), nowMs: now() },
      );

      return c.json({
        synthesis: result.synthesis,
        lockedSeed: result.lockedSeed,
        specToken,
      });
    } catch (error) {
      if (error instanceof SynthesisFailedError) {
        return c.json({ error: 'synthesis_failed', retryable: true }, 502);
      }
      console.error('POST /api/synthesize error:', error);
      return c.json(
        { error: error instanceof Error ? error.message : 'Synthesis failed.' },
        502,
      );
    }
  });

  app.post('/api/revise', requireAuth, rateLimiters.aiRateLimit, async (c) => {
    const parsed = await readJsonBodyBounded(c);
    if (!parsed.ok) return c.json({ error: parsed.error }, parsed.status);

    const currentSynthesis = parsed.data.currentSynthesis as SynthesisResult | undefined;
    const feedback = typeof parsed.data.feedback === 'string' ? parsed.data.feedback.trim() : '';
    const targetFormats = Array.isArray(parsed.data.targetFormats)
      ? parsed.data.targetFormats.map(String).slice(0, 16)
      : [];
    const avoid = parseAvoidPayload(parsed.data.avoid);

    if (!currentSynthesis || !feedback || feedback.length > 2000) {
      return c.json({ error: 'Please provide current synthesis state and revision feedback.' }, 400);
    }

    try {
      const result = await llm.runPromptRevision(currentSynthesis, feedback, targetFormats, {
        avoid,
      });
      const auth = c.get('auth');
      const specToken = signSpecToken(
        {
          fields: result.structured.image,
          energy: result.structured.energy,
          palette: result.structured.palette,
          onImageText: result.structured.onImageText,
          lockedSeed: result.lockedSeed,
          uid: auth.uid,
        },
        { secret: getSigningSecretForContext(c), nowMs: now() },
      );

      return c.json({
        synthesis: result.synthesis,
        lockedSeed: result.lockedSeed,
        specToken,
      });
    } catch (error) {
      if (error instanceof SynthesisFailedError) {
        return c.json({ error: 'synthesis_failed', retryable: true }, 502);
      }
      console.error('POST /api/revise error:', error);
      return c.json(
        { error: error instanceof Error ? error.message : 'Revision failed.' },
        502,
      );
    }
  });

  app.post('/api/chat', requireAuth, rateLimiters.aiRateLimit, async (c) => {
    const parsed = await readJsonBodyBounded(c);
    if (!parsed.ok) return c.json({ error: parsed.error }, parsed.status);

    const message = typeof parsed.data.message === 'string' ? parsed.data.message.trim() : '';
    if (!message || message.length > 3000) {
      return c.json({ error: 'Please enter a message between 1 and 3000 characters.' }, 400);
    }

    const history = Array.isArray(parsed.data.history)
      ? parsed.data.history
          .slice(-12)
          .map((item) => {
            const rec = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
            return {
              role: (rec.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
              text: String(rec.text || '').slice(0, 1200),
            };
          })
          .filter((item) => item.text.trim().length > 0)
      : [];

    const currentSynthesis =
      parsed.data.currentSynthesis && typeof parsed.data.currentSynthesis === 'object'
        ? (parsed.data.currentSynthesis as SynthesisResult)
        : null;
    const selectedResolutions = Array.isArray(parsed.data.selectedResolutions)
      ? parsed.data.selectedResolutions.map(String).slice(0, 16)
      : [];
    const hasExports = Boolean(parsed.data.hasExports);
    const avoid = parseAvoidPayload(parsed.data.avoid);

    try {
      const result = await llm.runStudioChatTurn({
        message,
        history,
        currentSynthesis,
        selectedResolutions,
        hasExports,
        avoid,
      });
      return c.json(result);
    } catch (error) {
      console.error('POST /api/chat error:', error);
      return c.json(
        { error: error instanceof Error ? error.message : 'Studio chat failed.' },
        502,
      );
    }
  });

  // ── Image Generation Routes (Signed Spec Locked) ───────────────────────────

  app.post('/api/moodboard', requireAuth, rateLimiters.imageRateLimit, async (c) => {
    const parsed = await readJsonBodyBounded(c);
    if (!parsed.ok) return c.json({ error: parsed.error }, parsed.status);

    const specToken = typeof parsed.data.specToken === 'string' ? parsed.data.specToken : '';
    const auth = c.get('auth');
    const signingSecret = getSigningSecretForContext(c);

    const verified = verifySpecToken(specToken, auth.uid, {
      secret: signingSecret,
      nowMs: now(),
    });
    if (!verified.ok) {
      return c.json({ error: 'invalid_spec', reason: verified.reason }, 400);
    }

    const spec = verified.payload;
    const compiled = compilePrompt({
      fields: spec.fields,
      energy: spec.energy,
      palette: spec.palette,
      onImageText: spec.onImageText,
      kind: 'moodboard',
      includeOnImageText: RENDER_TEXT_IN_IMAGE,
    });

    try {
      const rendered = await image.generatePollinationsImage({
        prompt: compiled.prompt,
        negativePrompt: compiled.negativePrompt,
        width: 1024,
        height: 768,
        seed: spec.lockedSeed,
        uid: auth.uid,
      });

      const buf =
        rendered.buffer ??
        Buffer.from(rendered.imageUrl.replace(/^data:image\/[a-z+]+;base64,/, ''), 'base64');
      const mime = rendered.contentType || 'image/jpeg';
      const ext = extensionForMime(mime);
      const imageKey = `tmp/${auth.uid}/${crypto.randomUUID()}.${ext}`;
      const storage = resolveStorageForContext(c, overrides.storage, fallbackMemoryStorage);
      await storage.put(imageKey, buf, mime);
      const ttlSec = getDefaultSignedUrlTtlSec(getEnvValue(c, 'SIGNED_URL_TTL_SEC') || undefined);
      const previewUrl = await storage.signedUrl(imageKey, ttlSec, signingSecret);

      return c.json({
        imageKey,
        previewUrl,
        modelUsed: rendered.modelUsed,
        seed: rendered.seed,
        width: rendered.width,
        height: rendered.height,
      });
    } catch (error) {
      if (error instanceof QueueFullError) {
        c.header('Retry-After', String(error.retryAfterSec));
        return c.json({ error: 'busy', retryAfterSec: error.retryAfterSec }, 429);
      }
      console.error('POST /api/moodboard error:', error);
      return c.json(
        { error: error instanceof Error ? error.message : 'Moodboard rendering failed.' },
        502,
      );
    }
  });

  app.post('/api/generate-resolution', requireAuth, rateLimiters.imageRateLimit, async (c) => {
    const parsed = await readJsonBodyBounded(c);
    if (!parsed.ok) return c.json({ error: parsed.error }, parsed.status);

    const specToken = typeof parsed.data.specToken === 'string' ? parsed.data.specToken : '';
    const resolutionId =
      typeof parsed.data.resolutionId === 'string' ? parsed.data.resolutionId.trim() : '';

    const resolution = VALID_RESOLUTIONS_BY_ID.get(resolutionId);
    if (!resolution) {
      return c.json({ error: 'Unknown resolutionId.' }, 400);
    }

    const auth = c.get('auth');
    const signingSecret = getSigningSecretForContext(c);
    const verified = verifySpecToken(specToken, auth.uid, {
      secret: signingSecret,
      nowMs: now(),
    });
    if (!verified.ok) {
      return c.json({ error: 'invalid_spec', reason: verified.reason }, 400);
    }

    const spec = verified.payload;
    const formatRatio =
      resolution.aspectRatio === '9:16' ||
      resolution.aspectRatio === '1:1' ||
      resolution.aspectRatio === '3:4' ||
      resolution.aspectRatio === '16:9' ||
      resolution.aspectRatio === '4:3'
        ? resolution.aspectRatio
        : '9:16';
    const compiled = compilePrompt({
      fields: spec.fields,
      energy: spec.energy,
      palette: spec.palette,
      onImageText: spec.onImageText,
      kind: 'resolution',
      format: formatRatio,
      includeOnImageText: RENDER_TEXT_IN_IMAGE,
    });

    try {
      const rendered = await image.generatePollinationsImage({
        prompt: compiled.prompt,
        negativePrompt: compiled.negativePrompt,
        width: resolution.genWidth,
        height: resolution.genHeight,
        seed: spec.lockedSeed,
        uid: auth.uid,
      });

      const buf =
        rendered.buffer ??
        Buffer.from(rendered.imageUrl.replace(/^data:image\/[a-z+]+;base64,/, ''), 'base64');
      const mime = rendered.contentType || 'image/jpeg';
      const ext = extensionForMime(mime);
      const imageKey = `tmp/${auth.uid}/${crypto.randomUUID()}.${ext}`;
      const storage = resolveStorageForContext(c, overrides.storage, fallbackMemoryStorage);
      await storage.put(imageKey, buf, mime);
      const ttlSec = getDefaultSignedUrlTtlSec(getEnvValue(c, 'SIGNED_URL_TTL_SEC') || undefined);
      const previewUrl = await storage.signedUrl(imageKey, ttlSec, signingSecret);

      return c.json({
        resolutionId: resolution.id,
        platform: resolution.platformName,
        formatLabel: resolution.label,
        aspectRatio: resolution.aspectRatio,
        width: resolution.width,
        height: resolution.height,
        imageKey,
        previewUrl,
        modelUsed: rendered.modelUsed,
        seed: rendered.seed,
      });
    } catch (error) {
      if (error instanceof QueueFullError) {
        c.header('Retry-After', String(error.retryAfterSec));
        return c.json({ error: 'busy', retryAfterSec: error.retryAfterSec }, 429);
      }
      console.error('POST /api/generate-resolution error:', error);
      return c.json(
        { error: error instanceof Error ? error.message : 'Resolution rendering failed.' },
        502,
      );
    }
  });

  // ── Asset Vault Routes (Upload, Promote, Sign, Cleanup) ────────────────────

  app.post('/api/assets/upload', requireAuth, rateLimiters.imageRateLimit, async (c) => {
    const contentType = (c.req.header('content-type') || '').split(';')[0].trim().toLowerCase();
    if (contentType !== 'image/png' && contentType !== 'image/webp') {
      return c.json({ error: 'Only image/png and image/webp uploads are accepted.' }, 400);
    }

    const lenHeader = Number(c.req.header('content-length') || 0);
    if (Number.isFinite(lenHeader) && lenHeader > MAX_UPLOAD_BYTES) {
      return c.json({ error: 'Uploaded image exceeds 8MB limit.' }, 413);
    }

    const rawBytes = new Uint8Array(await c.req.arrayBuffer());
    if (rawBytes.byteLength === 0) {
      return c.json({ error: 'Empty image payload.' }, 400);
    }
    if (rawBytes.byteLength > MAX_UPLOAD_BYTES) {
      return c.json({ error: 'Uploaded image exceeds 8MB limit.' }, 413);
    }

    const validPng = contentType === 'image/png' && isPngBuffer(rawBytes);
    const validWebp = contentType === 'image/webp' && isWebpBuffer(rawBytes);
    if (!validPng && !validWebp) {
      return c.json({ error: 'Uploaded file failed image signature validation.' }, 400);
    }

    try {
      const auth = c.get('auth');
      const signingSecret = getSigningSecretForContext(c);
      const ext = validWebp ? 'webp' : 'png';
      const imageKey = `tmp/${auth.uid}/${crypto.randomUUID()}.${ext}`;
      const storage = resolveStorageForContext(c, overrides.storage, fallbackMemoryStorage);
      await storage.put(imageKey, Buffer.from(rawBytes), contentType);
      const ttlSec = getDefaultSignedUrlTtlSec(getEnvValue(c, 'SIGNED_URL_TTL_SEC') || undefined);
      const previewUrl = await storage.signedUrl(imageKey, ttlSec, signingSecret);

      return c.json({ imageKey, previewUrl }, 201);
    } catch (error) {
      console.error('POST /api/assets/upload error:', error);
      return c.json({ error: 'Failed to store uploaded image.' }, 500);
    }
  });

  const PromoteRequestSchema = z.object({
    projectId: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/),
    moodboardKey: z.string().max(320).nullable().optional(),
    thumbKey: z.string().max(320).nullable().optional(),
    revisionMoodboardKeys: z
      .array(
        z.object({
          revisionNumber: z.number().int().min(1).max(1000),
          key: z.string().max(320).nullable(),
        }),
      )
      .max(100)
      .optional(),
    assetKeys: z
      .array(
        z.object({
          resolutionId: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
          key: z.string().max(320),
        }),
      )
      .max(30)
      .optional(),
    removedKeys: z.array(z.string().max(320)).max(60).optional(),
  });

  app.post('/api/assets/promote', requireNonAnonymous, async (c) => {
    const parsedBody = await readJsonBodyBounded(c);
    if (!parsedBody.ok) return c.json({ error: parsedBody.error }, parsedBody.status);

    const validated = PromoteRequestSchema.safeParse(parsedBody.data);
    if (!validated.success) {
      return c.json({ error: 'Invalid promote payload.' }, 400);
    }

    const auth = c.get('auth');
    const { projectId, moodboardKey, thumbKey, revisionMoodboardKeys, assetKeys, removedKeys } =
      validated.data;

    const allInputKeys: string[] = [];
    if (moodboardKey) allInputKeys.push(moodboardKey);
    if (thumbKey) allInputKeys.push(thumbKey);
    for (const rev of revisionMoodboardKeys ?? []) {
      if (rev.key) allInputKeys.push(rev.key);
    }
    for (const asset of assetKeys ?? []) {
      allInputKeys.push(asset.key);
    }

    for (const key of allInputKeys) {
      if (!isValidAssetKeyForUid(key, auth.uid, projectId)) {
        return c.json({ error: 'invalid_asset_key' }, 400);
      }
    }
    for (const key of removedKeys ?? []) {
      if (!key.startsWith(`users/${auth.uid}/${projectId}/`) || !isCleanStorageKey(key)) {
        return c.json({ error: 'invalid_asset_key' }, 400);
      }
    }

    const storage = resolveStorageForContext(c, overrides.storage, fallbackMemoryStorage);
    const signingSecret = getSigningSecretForContext(c);
    const ttlSec = getDefaultSignedUrlTtlSec(getEnvValue(c, 'SIGNED_URL_TTL_SEC') || undefined);

    const promoteOne = async (srcKey: string, dstName: string): Promise<string> => {
      if (srcKey.startsWith(`users/${auth.uid}/${projectId}/`)) {
        return srcKey;
      }
      const ext = srcKey.includes('.') ? srcKey.slice(srcKey.lastIndexOf('.')) : '.png';
      const dstKey = `users/${auth.uid}/${projectId}/${dstName}${ext}`;
      if (await storage.exists(srcKey)) {
        await storage.copy(srcKey, dstKey);
        return dstKey;
      }
      return srcKey;
    };

    try {
      const finalMoodboardKey = moodboardKey
        ? await promoteOne(moodboardKey, 'moodboard')
        : null;
      const finalThumbKey = thumbKey
        ? await promoteOne(thumbKey, 'thumb')
        : finalMoodboardKey;

      const promotedRevisions: Array<{ revisionNumber: number; key: string | null }> = [];
      for (const rev of revisionMoodboardKeys ?? []) {
        const promoted = rev.key
          ? await promoteOne(rev.key, `rev-${rev.revisionNumber}`)
          : null;
        promotedRevisions.push({ revisionNumber: rev.revisionNumber, key: promoted });
      }

      const promotedAssets: Array<{ resolutionId: string; key: string }> = [];
      for (const asset of assetKeys ?? []) {
        const safeRes = asset.resolutionId.replace(/[^a-zA-Z0-9_-]/g, '');
        const promoted = await promoteOne(asset.key, `asset-${safeRes}`);
        promotedAssets.push({ resolutionId: asset.resolutionId, key: promoted });
      }

      const activeKeySet = new Set<string>(
        [
          finalMoodboardKey,
          finalThumbKey,
          ...promotedRevisions.map((r) => r.key),
          ...promotedAssets.map((a) => a.key),
        ].filter((k): k is string => Boolean(k)),
      );

      for (const oldKey of removedKeys ?? []) {
        if (!activeKeySet.has(oldKey)) {
          await storage.delete(oldKey).catch((err) => {
            console.warn('Failed to delete removed asset key:', oldKey, err);
          });
        }
      }

      const urls: Record<string, string> = {};
      for (const key of activeKeySet) {
        urls[key] = await storage.signedUrl(key, ttlSec, signingSecret);
      }

      return c.json({
        moodboardKey: finalMoodboardKey,
        thumbKey: finalThumbKey,
        revisionMoodboardKeys: promotedRevisions,
        assetKeys: promotedAssets,
        urls,
      });
    } catch (error) {
      console.error('POST /api/assets/promote error:', error);
      return c.json({ error: 'Failed to promote project assets.' }, 500);
    }
  });

  app.post('/api/assets/sign', requireNonAnonymous, async (c) => {
    const parsedBody = await readJsonBodyBounded(c);
    if (!parsedBody.ok) return c.json({ error: parsedBody.error }, parsedBody.status);

    const keys = Array.isArray(parsedBody.data.keys)
      ? parsedBody.data.keys.filter((k): k is string => typeof k === 'string').slice(0, 100)
      : [];

    const auth = c.get('auth');
    const storage = resolveStorageForContext(c, overrides.storage, fallbackMemoryStorage);
    const signingSecret = getSigningSecretForContext(c);
    const ttlSec = getDefaultSignedUrlTtlSec(getEnvValue(c, 'SIGNED_URL_TTL_SEC') || undefined);

    const urls: Record<string, string> = {};
    for (const key of keys) {
      if (!isOwnedAnyProjectKeyForUid(key, auth.uid)) {
        return c.json({ error: 'invalid_asset_key' }, 400);
      }
      urls[key] = await storage.signedUrl(key, ttlSec, signingSecret);
    }

    return c.json({ urls });
  });

  app.post('/api/assets/delete-prefix', requireNonAnonymous, async (c) => {
    const parsedBody = await readJsonBodyBounded(c);
    if (!parsedBody.ok) return c.json({ error: parsedBody.error }, parsedBody.status);

    const projectId =
      typeof parsedBody.data.projectId === 'string' ? parsedBody.data.projectId.trim() : '';
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(projectId)) {
      return c.json({ error: 'Invalid projectId.' }, 400);
    }

    const auth = c.get('auth');
    const storage = resolveStorageForContext(c, overrides.storage, fallbackMemoryStorage);
    try {
      await storage.deletePrefix(`users/${auth.uid}/${projectId}`);
      return c.json({ deleted: true });
    } catch (error) {
      console.error('POST /api/assets/delete-prefix error:', error);
      return c.json({ error: 'Failed to delete project assets.' }, 500);
    }
  });

  // Fallback for unknown /api/* routes
  app.all('/api/*', (c) => c.json({ error: 'Not found.' }, 404));

  // Delegate non-API requests to Cloudflare Static Assets when bound
  app.all('*', async (c) => {
    if (c.env?.ASSETS) {
      return c.env.ASSETS.fetch(c.req.raw);
    }
    return c.text('Not Found', 404);
  });

  return app;
}
