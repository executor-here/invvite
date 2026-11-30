export interface VerifiedFirebaseToken {
  uid: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  firebase?: {
    sign_in_provider?: string;
  };
}

export type VerifyFirebaseIdTokenFn = (idToken: string) => Promise<VerifiedFirebaseToken>;

const FIREBASE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

interface CachedJwks {
  expiresAt: number;
  keys: Map<string, CryptoKey>;
}

let jwksCache: CachedJwks | null = null;

function base64UrlToUint8Array(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const b64 = padded + '='.repeat(padLen);
  const raw = atob(b64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) {
    bytes[i] = raw.charCodeAt(i);
  }
  return bytes;
}

function decodeJwtPart<T>(part: string): T {
  const bytes = base64UrlToUint8Array(part);
  const json = new TextDecoder().decode(bytes);
  return JSON.parse(json) as T;
}

function parseMaxAgeSec(cacheControl: string | null): number {
  if (!cacheControl) return 3600;
  const match = cacheControl.match(/max-age=(\d+)/i);
  if (!match) return 3600;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed >= 60 ? Math.min(86400, parsed) : 3600;
}

async function fetchJwks(forceRefresh = false): Promise<Map<string, CryptoKey>> {
  const now = Date.now();
  if (!forceRefresh && jwksCache && now < jwksCache.expiresAt) {
    return jwksCache.keys;
  }

  const res = await fetch(FIREBASE_JWKS_URL, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch Firebase JWKS (HTTP ${res.status}).`);
  }

  const maxAgeSec = parseMaxAgeSec(res.headers.get('cache-control'));
  const body = (await res.json()) as { keys?: Array<JsonWebKey & { kid?: string }> };
  const keys = new Map<string, CryptoKey>();

  for (const jwk of body.keys ?? []) {
    if (!jwk.kid) continue;
    const cryptoKey = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    keys.set(jwk.kid, cryptoKey);
  }

  if (keys.size === 0) {
    throw new Error('Firebase JWKS response contained no usable signing keys.');
  }

  jwksCache = {
    expiresAt: now + maxAgeSec * 1000,
    keys,
  };
  return keys;
}

export function createFirebaseJwtVerifier(
  projectId: string,
  options?: { now?: () => number },
): VerifyFirebaseIdTokenFn {
  const expectedProjectId = projectId.trim();
  const nowFn = options?.now ?? (() => Date.now());

  return async (idToken: string): Promise<VerifiedFirebaseToken> => {
    if (!expectedProjectId) {
      throw new Error('FIREBASE_PROJECT_ID is not configured on the Worker.');
    }
    const parts = idToken.split('.');
    if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
      throw new Error('Malformed Firebase ID token.');
    }

    const [headerB64, payloadB64, sigB64] = parts;
    const header = decodeJwtPart<{ alg?: string; kid?: string }>(headerB64);
    if (header.alg !== 'RS256' || !header.kid) {
      throw new Error('Unsupported Firebase token header.');
    }

    let keys = await fetchJwks(false);
    let key = keys.get(header.kid);
    if (!key) {
      keys = await fetchJwks(true);
      key = keys.get(header.kid);
    }
    if (!key) {
      throw new Error('Unknown Firebase token signing key.');
    }

    const signedData = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
    const signature = base64UrlToUint8Array(sigB64);
    const validSig = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      key,
      signature as BufferSource,
      signedData,
    );
    if (!validSig) {
      throw new Error('Invalid Firebase token signature.');
    }

    const payload = decodeJwtPart<{
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      iat?: number;
      auth_time?: number;
      email?: string;
      email_verified?: boolean;
      name?: string;
      firebase?: { sign_in_provider?: string };
    }>(payloadB64);

    const nowSec = Math.floor(nowFn() / 1000);
    const expectedIssuer = `https://securetoken.google.com/${expectedProjectId}`;

    if (payload.aud !== expectedProjectId) {
      throw new Error('Firebase token audience mismatch.');
    }
    if (payload.iss !== expectedIssuer) {
      throw new Error('Firebase token issuer mismatch.');
    }
    if (!payload.sub || typeof payload.sub !== 'string' || payload.sub.length > 128) {
      throw new Error('Firebase token missing subject.');
    }
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
      throw new Error('Firebase token expired.');
    }
    if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
      throw new Error('Firebase token issued-at time is invalid.');
    }
    if (typeof payload.auth_time === 'number' && payload.auth_time > nowSec + 300) {
      throw new Error('Firebase token auth_time is invalid.');
    }

    return {
      uid: payload.sub,
      email: payload.email,
      email_verified: payload.email_verified,
      name: payload.name,
      firebase: payload.firebase,
    };
  };
}
