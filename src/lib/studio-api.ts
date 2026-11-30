import { signInAnonymously } from 'firebase/auth';
import { auth } from './firebase';
import type {
  AvoidPayload,
  ClarificationQuestion,
  DesignDirectives,
  GeneratedAssetItem,
  OnImageText,
  StoredProjectMessage,
  SynthesisResult,
} from './studio-logic';

async function resolveFreshIdToken(explicitToken?: string | null): Promise<string | null> {
  if (explicitToken) return explicitToken;
  try {
    if (auth.currentUser) {
      return await auth.currentUser.getIdToken();
    }
    const cred = await signInAnonymously(auth);
    return await cred.user.getIdToken();
  } catch {
    return null;
  }
}

function normalizeApiError<T>(data: T): T {
  if (!data || typeof data !== 'object') return data;
  const record = data as Record<string, unknown>;
  if (record.error === 'busy') {
    return {
      ...record,
      errorCode: 'busy',
      error: 'Studio is busy, try again in a few seconds.',
    } as T;
  }
  if (record.error === 'rate_limited') {
    const retrySec = Number(record.retryAfterSec);
    return {
      ...record,
      errorCode: 'rate_limited',
      error:
        Number.isFinite(retrySec) && retrySec > 0
          ? `Rate limit reached. Please try again in ${retrySec}s.`
          : 'Rate limit reached. Please wait a moment and try again.',
    } as T;
  }
  if (record.error === 'sign_in_required') {
    return {
      ...record,
      errorCode: 'sign_in_required',
      error: 'Please sign in with Google to save or manage projects.',
    } as T;
  }
  if (record.error === 'synthesis_failed') {
    return {
      ...record,
      errorCode: 'synthesis_failed',
      error: 'Could not produce a complete invitation spec. Please try again.',
    } as T;
  }
  return data;
}

export async function fetchJsonWithRetry<T>(
  url: string,
  init?: RequestInit,
  options?: { retryTransientHttp?: boolean; token?: string | null; skipAuth?: boolean },
): Promise<{ ok: boolean; status: number; data: T }> {
  const maxAttempts = 2;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const headers = new Headers(init?.headers);
      if (!options?.skipAuth && !headers.has('Authorization')) {
        const token = await resolveFreshIdToken(options?.token);
        if (token) {
          headers.set('Authorization', `Bearer ${token}`);
        }
      }

      const res = await fetch(url, { ...init, headers });
      const rawText = await res.text();
      const trimmed = rawText.trimStart();
      const looksLikeHtml = trimmed.startsWith('<');
      if (!looksLikeHtml) {
        try {
          const parsed = (rawText ? JSON.parse(rawText) : {}) as T;
          const isTransientFailure =
            options?.retryTransientHttp && (res.status === 429 || res.status >= 502);
          if (isTransientFailure && attempt < maxAttempts && !init?.signal?.aborted) {
            const retryAfterHeader = Number(res.headers.get('Retry-After'));
            const delayMs =
              Number.isFinite(retryAfterHeader) && retryAfterHeader > 0
                ? Math.min(5000, retryAfterHeader * 1000)
                : 1200;
            await new Promise((resolve) => window.setTimeout(resolve, delayMs));
            continue;
          }
          return { ok: res.ok, status: res.status, data: normalizeApiError(parsed) };
        } catch {
          // Fall through to single retry on transient truncated/non-JSON response
        }
      }
      if (attempt < maxAttempts && !init?.signal?.aborted) {
        await new Promise((resolve) => window.setTimeout(resolve, 750));
        continue;
      }
      throw new Error('The studio service was briefly unavailable. Please try again.');
    } catch (error) {
      if (attempt < maxAttempts && !init?.signal?.aborted) {
        await new Promise((resolve) => window.setTimeout(resolve, 900));
        continue;
      }
      throw error;
    }
  }
  throw new Error('The studio service was briefly unavailable. Please try again.');
}

export function pngDataUrlToBlob(dataUrl: string): Blob {
  const prefix = 'data:image/png;base64,';
  const base64 = dataUrl.startsWith(prefix) ? dataUrl.slice(prefix.length) : dataUrl;
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: 'image/png' });
}

export async function uploadImageAssetApi(imageBlob: Blob) {
  const mime = imageBlob.type === 'image/webp' ? 'image/webp' : 'image/png';
  return fetchJsonWithRetry<{
    imageKey?: string;
    previewUrl?: string;
    error?: string;
  }>(
    '/api/assets/upload',
    {
      method: 'POST',
      headers: { 'Content-Type': mime },
      body: imageBlob,
    },
    { retryTransientHttp: true },
  );
}

export async function uploadPngAssetApi(pngBlob: Blob) {
  return uploadImageAssetApi(pngBlob);
}

export interface ProjectUpsertPayload {
  title: string;
  rawPrompt: string;
  selectedPlatforms: string[];
  selectedResolutions: string[];
  clarifications: Array<{
    id: string;
    dimension: string;
    question: string;
    answer: string;
    skipped: boolean;
  }>;
  deSlopedPrompt: string;
  moodboardPrompt: string;
  invitationCaption: string;
  designDirectives: DesignDirectives;
  onImageText: OnImageText;
  moodboardKey: string | null;
  thumbKey?: string | null;
  lockedSeed: number;
  status: string;
  revisions: Array<{
    revisionNumber: number;
    feedback: string;
    updatedPrompt: string;
    updatedCaption: string;
    moodboardKey: string | null;
    seed: number;
  }>;
  assets: Array<{
    resolutionId: string;
    platform: string;
    formatLabel: string;
    aspectRatio: string;
    width: number;
    height: number;
    imageKey: string;
    seed: number;
    modelUsed: string;
  }>;
  messages?: StoredProjectMessage[];
}

export async function clarifyBriefApi(params: {
  rawPrompt: string;
  targetPlatforms: string[];
}) {
  return fetchJsonWithRetry<{
    questions?: ClarificationQuestion[];
    providerUsed?: string;
    error?: string;
  }>('/api/clarify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
}

export async function synthesizeBriefApi(params: {
  rawPrompt: string;
  clarifications: Array<{ dimension: string; question: string; answer: string }>;
  targetFormats: string[];
  avoid?: AvoidPayload;
}) {
  return fetchJsonWithRetry<{
    synthesis?: SynthesisResult;
    lockedSeed?: number;
    specToken?: string;
    error?: string;
  }>('/api/synthesize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
}

export async function reviseBriefApi(params: {
  currentSynthesis: SynthesisResult;
  feedback: string;
  targetFormats: string[];
  avoid?: AvoidPayload;
}) {
  return fetchJsonWithRetry<{
    synthesis?: SynthesisResult;
    lockedSeed?: number;
    specToken?: string;
    error?: string;
  }>('/api/revise', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
}

export interface StudioChatResponse {
  intent?: 'text_reply' | 'revise_current' | 'generate_new_invite' | 'export_formats';
  reply?: string;
  updatedCaption?: string;
  revisionFeedback?: string;
  newInviteBrief?: string;
  requestedResolutionIds?: string[];
  providerUsed?: string;
  error?: string;
}

export async function sendChatTurnApi(params: {
  message: string;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
  currentSynthesis: SynthesisResult | null;
  selectedResolutions: string[];
  hasExports: boolean;
  avoid?: AvoidPayload;
}) {
  return fetchJsonWithRetry<StudioChatResponse>('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
}

export async function renderMoodboardApi(params: { specToken: string }) {
  return fetchJsonWithRetry<{
    imageKey?: string;
    previewUrl?: string;
    modelUsed?: string;
    seed?: number;
    width?: number;
    height?: number;
    error?: string;
  }>(
    '/api/moodboard',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    },
    { retryTransientHttp: true },
  );
}

export async function renderResolutionApi(params: {
  specToken: string;
  resolutionId: string;
}) {
  return fetchJsonWithRetry<
    Partial<GeneratedAssetItem> & {
      imageKey?: string;
      previewUrl?: string;
      error?: string;
    }
  >(
    '/api/generate-resolution',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    },
    { retryTransientHttp: true },
  );
}

export async function promoteProjectAssetsApi(
  token: string,
  payload: {
    projectId: string;
    moodboardKey: string | null;
    thumbKey: string | null;
    revisionMoodboardKeys: Array<{ revisionNumber: number; key: string | null }>;
    assetKeys: Array<{ resolutionId: string; key: string }>;
    removedKeys: string[];
  },
) {
  return fetchJsonWithRetry<{
    moodboardKey?: string | null;
    thumbKey?: string | null;
    revisionMoodboardKeys?: Array<{ revisionNumber: number; key: string | null }>;
    assetKeys?: Array<{ resolutionId: string; key: string }>;
    urls?: Record<string, string>;
    error?: string;
  }>(
    '/api/assets/promote',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    },
    { token },
  );
}

export async function signAssetKeysApi(token: string, keys: string[], signal?: AbortSignal) {
  return fetchJsonWithRetry<{
    urls?: Record<string, string>;
    error?: string;
  }>(
    '/api/assets/sign',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ keys }),
      signal,
    },
    { token },
  );
}

export async function deleteProjectAssetsApi(token: string, projectId: string) {
  const res = await fetch('/api/assets/delete-prefix', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ projectId }),
  });
  return res.ok;
}

export async function fetchSysPromptApi(token: string | null, signal?: AbortSignal) {
  const headers: Record<string, string> = {};
  const resolved = await resolveFreshIdToken(token);
  if (resolved) {
    headers.Authorization = `Bearer ${resolved}`;
  }
  const res = await fetch('/api/sys-prompt', { headers, signal });
  if (!res.ok) {
    let message = 'Unable to fetch sys.md specification.';
    try {
      const errJson = (await res.json()) as { error?: string };
      if (errJson.error) message = errJson.error;
    } catch {
      // Ignore parse errors
    }
    throw new Error(message);
  }
  const json = (await res.json()) as { content?: string };
  return json.content || '';
}
