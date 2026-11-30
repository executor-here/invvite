import { buildPollinationsImageUrl } from '../lib/studio-logic.ts';
import { jitter, parseRetryAfter } from './backoff.ts';

export interface ModelCapability {
  negativePrompt: boolean;
}

// TODO: verify Pollinations per-model negative_prompt parameter support against live API docs
export const MODEL_CAPABILITIES: Record<string, ModelCapability> = {
  flux: { negativePrompt: false }, // TODO: verify
  zimage: { negativePrompt: false }, // TODO: verify
  turbo: { negativePrompt: false }, // TODO: verify
  gptimage: { negativePrompt: false }, // TODO: verify
};

interface ModelDiscoveryCache {
  checkedAt: number;
  primarySlug: string;
  fallbackSlug: string;
  discoveredSlugs: string[];
  capabilities: Record<string, ModelCapability>;
}

let modelCache: ModelDiscoveryCache | null = null;
const CACHE_TTL_MS = 10 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 45_000;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
export const MIN_REQUEST_GAP_MS = 650;
export const MAX_QUEUE_DEPTH = 8;
export const MAX_ESTIMATED_WAIT_MS = 20_000;
export const MAX_INFLIGHT_PER_UID = 3;

export class QueueFullError extends Error {
  readonly status = 429;
  readonly code = 'busy' as const;
  readonly retryAfterSec: number;

  constructor(retryAfterSec: number, message = 'Studio is busy, try again in a few seconds.') {
    super(message);
    this.name = 'QueueFullError';
    this.retryAfterSec = Math.max(1, Math.ceil(retryAfterSec));
  }
}

export interface RenderQueueController {
  schedule<T>(uid: string | undefined, task: () => Promise<T>): Promise<T>;
  getDepth(): number;
  getUidDepth(uid: string): number;
}

export function createRenderQueue(options?: {
  maxQueueDepth?: number;
  minRequestGapMs?: number;
  maxEstimatedWaitMs?: number;
  maxInflightPerUid?: number;
}): RenderQueueController {
  const maxQueueDepth = options?.maxQueueDepth ?? MAX_QUEUE_DEPTH;
  const minRequestGapMs = options?.minRequestGapMs ?? MIN_REQUEST_GAP_MS;
  const maxEstimatedWaitMs = options?.maxEstimatedWaitMs ?? MAX_ESTIMATED_WAIT_MS;
  const maxInflightPerUid = options?.maxInflightPerUid ?? MAX_INFLIGHT_PER_UID;

  let renderQueue: Promise<void> = Promise.resolve();
  let lastOutboundAt = 0;
  let activeAndPending = 0;
  const perUidCount = new Map<string, number>();

  function schedule<T>(uid: string | undefined, task: () => Promise<T>): Promise<T> {
    if (uid) {
      const uidCurrent = perUidCount.get(uid) ?? 0;
      if (uidCurrent >= maxInflightPerUid) {
        const retrySec = Math.max(1, Math.ceil((activeAndPending + 1) * (minRequestGapMs / 1000)));
        throw new QueueFullError(retrySec);
      }
    }

    const estimatedWaitMs = activeAndPending * minRequestGapMs;
    if (activeAndPending >= maxQueueDepth || estimatedWaitMs > maxEstimatedWaitMs) {
      const retrySec = Math.max(1, Math.ceil(activeAndPending * (minRequestGapMs / 1000)));
      throw new QueueFullError(retrySec);
    }

    activeAndPending += 1;
    if (uid) {
      perUidCount.set(uid, (perUidCount.get(uid) ?? 0) + 1);
    }

    const run = async (): Promise<T> => {
      try {
        const elapsed = Date.now() - lastOutboundAt;
        if (elapsed < minRequestGapMs) {
          await new Promise((resolve) => setTimeout(resolve, minRequestGapMs - elapsed));
        }
        lastOutboundAt = Date.now();
        return await task();
      } finally {
        lastOutboundAt = Date.now();
        activeAndPending = Math.max(0, activeAndPending - 1);
        if (uid) {
          const next = (perUidCount.get(uid) ?? 1) - 1;
          if (next <= 0) perUidCount.delete(uid);
          else perUidCount.set(uid, next);
        }
      }
    };

    const result = renderQueue.then(run, run);
    renderQueue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  return {
    schedule,
    getDepth: () => activeAndPending,
    getUidDepth: (uid: string) => perUidCount.get(uid) ?? 0,
  };
}

const defaultRenderQueue = createRenderQueue();

function getPollinationsConfig() {
  return {
    baseUrl: (process.env.POLLINATIONS_BASE_URL || 'https://gen.pollinations.ai').replace(
      /\/+$/,
      '',
    ),
    apiKey: process.env.POLLINATIONS_API_KEY?.trim() || '',
    configuredPrimary: process.env.POLLINATIONS_PRIMARY_MODEL?.trim() || 'flux',
    configuredFallback: process.env.POLLINATIONS_FALLBACK_MODEL?.trim() || 'zimage',
  };
}

export async function discoverPollinationsImageSlugs(): Promise<ModelDiscoveryCache> {
  if (modelCache && Date.now() - modelCache.checkedAt < CACHE_TTL_MS) {
    return modelCache;
  }

  const cfg = getPollinationsConfig();
  let discoveredSlugs: string[] = [];
  const discoveredCapabilities: Record<string, ModelCapability> = { ...MODEL_CAPABILITIES };

  const inspectModelObject = (item: Record<string, unknown>, slug: string) => {
    const key = slug.toLowerCase();
    const params = item.parameters ?? item.supported_parameters ?? item.input_modalities;
    if (Array.isArray(params)) {
      const supportsNeg = params.some(
        (p) => typeof p === 'string' && /negative[_-]?prompt/i.test(p),
      );
      if (supportsNeg) {
        discoveredCapabilities[key] = { negativePrompt: true };
      }
    } else if (typeof item.supports_negative_prompt === 'boolean') {
      discoveredCapabilities[key] = { negativePrompt: item.supports_negative_prompt };
    }
  };

  const endpoints = [`${cfg.baseUrl}/image/models`, `${cfg.baseUrl}/v1/models`];
  for (const endpoint of endpoints) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const headers: Record<string, string> = {};
      if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;
      const res = await fetch(endpoint, { headers, signal: controller.signal });
      if (res.ok) {
        const json = (await res.json()) as unknown;
        if (Array.isArray(json)) {
          discoveredSlugs = json
            .map((item) => {
              if (typeof item === 'string') return item;
              if (item && typeof item === 'object') {
                const rec = item as Record<string, unknown>;
                const slug = String(rec.name || rec.id || '');
                if (slug) inspectModelObject(rec, slug);
                return slug;
              }
              return '';
            })
            .filter(Boolean);
        } else if (
          json &&
          typeof json === 'object' &&
          Array.isArray((json as { data?: unknown[] }).data)
        ) {
          discoveredSlugs = (json as { data: Array<Record<string, unknown>> }).data
            .map((item) => {
              const slug = String(item.id || item.name || '');
              if (slug) inspectModelObject(item, slug);
              return slug;
            })
            .filter(Boolean);
        }
        if (discoveredSlugs.length > 0) break;
      }
    } catch {
      // Ignore discovery failure and fall back to configured slugs
    } finally {
      clearTimeout(timer);
    }
  }

  const lowerMap = new Map(discoveredSlugs.map((slug) => [slug.toLowerCase(), slug]));
  const primaryMatch =
    lowerMap.get(cfg.configuredPrimary.toLowerCase()) ||
    discoveredSlugs.find((s) => /^flux$/i.test(s)) ||
    cfg.configuredPrimary;

  const fallbackMatch =
    lowerMap.get(cfg.configuredFallback.toLowerCase()) ||
    discoveredSlugs.find((s) => /^(zimage|turbo|gptimage|flux)$/i.test(s) && s !== primaryMatch) ||
    cfg.configuredFallback;

  modelCache = {
    checkedAt: Date.now(),
    primarySlug: primaryMatch,
    fallbackSlug: fallbackMatch,
    discoveredSlugs,
    capabilities: discoveredCapabilities,
  };

  return modelCache;
}

export interface PollinationsRenderResult {
  imageUrl: string;
  referenceUrl: string;
  modelUsed: string;
  seed: number;
  width: number;
  height: number;
  buffer?: Buffer;
  contentType?: string;
}

class UpstreamFetchError extends Error {
  status?: number;
  retryable: boolean;
  retryAfterMs?: number | null;

  constructor(
    message: string,
    status?: number,
    retryable = true,
    retryAfterMs: number | null = null,
  ) {
    super(message);
    this.status = status;
    this.retryable = retryable;
    this.retryAfterMs = retryAfterMs;
  }
}

async function fetchImageWithTimeout(
  url: string,
  apiKey: string,
): Promise<{ dataUri: string; contentType: string; buffer: Buffer }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const headers: Record<string, string> = {
      Accept: 'image/png,image/jpeg,image/webp,image/*',
    };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    const res = await fetch(url, { headers, signal: controller.signal });
    if (!res.ok) {
      const bodyText = await res.text().catch(() => '');
      const retryable = res.status === 429 || res.status >= 500 || res.status === 408;
      const retryAfterMs = parseRetryAfter(res.headers.get('retry-after'));
      throw new UpstreamFetchError(
        `HTTP ${res.status}${bodyText ? `: ${bodyText.slice(0, 120)}` : ''}`,
        res.status,
        retryable,
        retryAfterMs,
      );
    }

    const contentType = res.headers.get('content-type') || 'image/jpeg';
    if (!contentType.startsWith('image/')) {
      throw new UpstreamFetchError(
        `Expected image response but received ${contentType}`,
        res.status,
        true,
      );
    }

    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.byteLength < 256) {
      throw new UpstreamFetchError(
        'Upstream returned an unexpectedly empty image payload.',
        res.status,
        true,
      );
    }
    if (buffer.byteLength > MAX_IMAGE_BYTES) {
      throw new UpstreamFetchError('Rendered image exceeded maximum payload size.', res.status, false);
    }

    const normalizedType = contentType.split(';')[0].trim();
    return {
      dataUri: `data:${normalizedType};base64,${buffer.toString('base64')}`,
      contentType: normalizedType,
      buffer,
    };
  } catch (error) {
    if (error instanceof UpstreamFetchError) throw error;
    const msg = error instanceof Error ? error.message : String(error);
    throw new UpstreamFetchError(msg, undefined, true);
  } finally {
    clearTimeout(timer);
  }
}

function isSelfPollinationsUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return (
      parsed.hostname === 'gen.pollinations.ai' || parsed.hostname === 'image.pollinations.ai'
    );
  } catch {
    return false;
  }
}

export async function generatePollinationsImage(params: {
  prompt: string;
  negativePrompt?: string;
  width: number;
  height: number;
  seed: number;
  uid?: string;
  referenceImageUrl?: string;
}): Promise<PollinationsRenderResult> {
  return defaultRenderQueue.schedule(params.uid, async () => {
    const cfg = getPollinationsConfig();
    const slugs = await discoverPollinationsImageSlugs();
    const candidates = Array.from(
      new Set([slugs.primarySlug, slugs.fallbackSlug, 'flux', 'zimage', 'turbo'].filter(Boolean)),
    );

    const safeReferenceUrl = isSelfPollinationsUrl(params.referenceImageUrl)
      ? undefined
      : params.referenceImageUrl;

    let lastError: Error | null = null;

    for (const modelSlug of candidates) {
      const cap =
        slugs.capabilities[modelSlug.toLowerCase()] ??
        MODEL_CAPABILITIES[modelSlug.toLowerCase()] ?? { negativePrompt: false };
      const requestUrl = buildPollinationsImageUrl({
        baseUrl: cfg.baseUrl,
        prompt: params.prompt,
        negativePrompt: cap.negativePrompt ? params.negativePrompt : undefined,
        model: modelSlug,
        width: params.width,
        height: params.height,
        seed: params.seed,
        referenceImageUrl: safeReferenceUrl,
      });

      const maxAttemptsForModel = 2;
      let nextDelayMs = 0;

      for (let attempt = 1; attempt <= maxAttemptsForModel; attempt += 1) {
        if (attempt > 1) {
          await new Promise((resolve) => setTimeout(resolve, nextDelayMs));
        }
        try {
          const { dataUri, buffer, contentType } = await fetchImageWithTimeout(
            requestUrl,
            cfg.apiKey,
          );
          return {
            imageUrl: dataUri,
            referenceUrl: requestUrl,
            modelUsed: `${modelSlug} (Pollinations)`,
            seed: params.seed,
            width: params.width,
            height: params.height,
            buffer,
            contentType,
          };
        } catch (error) {
          const msg = error instanceof Error ? error.message : String(error);
          lastError = new Error(`Image renderer (${modelSlug}) unavailable: ${msg}`);
          const retryable = error instanceof UpstreamFetchError ? error.retryable : true;
          if (!retryable) {
            break;
          }
          const retryAfterMs =
            error instanceof UpstreamFetchError ? error.retryAfterMs : null;
          nextDelayMs = jitter(retryAfterMs ?? 1100 * (attempt + 1));
        }
      }
    }

    throw lastError || new Error('Image generation failed after automatic retries.');
  });
}
