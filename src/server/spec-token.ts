import crypto from 'node:crypto';
import type { EnergyLevel } from './palettes.ts';

export interface SpecImageFields {
  subject: string;
  composition: string;
  materials: string;
  lighting: string;
}

export interface SpecOnImageText {
  headline: string;
  dateLine: string;
  venue: string;
}

export interface SpecTokenPayload {
  fields: SpecImageFields;
  energy: EnergyLevel;
  palette: string[];
  onImageText: SpecOnImageText;
  lockedSeed: number;
  uid: string;
  exp: number;
}

export const SPEC_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

let cachedDevSecret: string | null = null;
let warnedDevSecret = false;

export function getSpecSigningSecret(envSecret?: string, isProd?: boolean): string {
  const configured = (
    envSecret ?? (typeof process !== 'undefined' ? process.env?.SPEC_SIGNING_SECRET : undefined)
  )?.trim();
  if (configured && configured.length >= 16) {
    return configured;
  }
  const prod =
    isProd ?? (typeof process !== 'undefined' ? process.env?.NODE_ENV === 'production' : false);
  if (prod) {
    throw new Error('SPEC_SIGNING_SECRET must be set (>= 16 chars) in production.');
  }
  if (!cachedDevSecret) {
    cachedDevSecret = crypto.randomBytes(32).toString('hex');
    if (!warnedDevSecret) {
      warnedDevSecret = true;
      console.warn(
        '[spec-token] SPEC_SIGNING_SECRET is not set; using an ephemeral dev secret for this process.',
      );
    }
  }
  return cachedDevSecret;
}

function signBody(bodyB64: string, secret: string): Buffer {
  return crypto.createHmac('sha256', secret).update(bodyB64).digest();
}

export function signSpecToken(
  payload: Omit<SpecTokenPayload, 'exp'> & { exp?: number },
  options?: { secret?: string; nowMs?: number },
): string {
  const secret = options?.secret ?? getSpecSigningSecret();
  const nowMs = options?.nowMs ?? Date.now();
  const fullPayload: SpecTokenPayload = {
    fields: payload.fields,
    energy: payload.energy,
    palette: payload.palette,
    onImageText: payload.onImageText,
    lockedSeed: Math.round(payload.lockedSeed),
    uid: payload.uid,
    exp: payload.exp ?? nowMs + SPEC_TOKEN_TTL_MS,
  };

  const bodyB64 = Buffer.from(JSON.stringify(fullPayload), 'utf-8').toString('base64url');
  const sigB64 = signBody(bodyB64, secret).toString('base64url');
  return `${bodyB64}.${sigB64}`;
}

export type VerifySpecResult =
  | { ok: true; payload: SpecTokenPayload }
  | { ok: false; reason: 'malformed' | 'invalid_signature' | 'expired' | 'uid_mismatch' };

export function verifySpecToken(
  token: string,
  expectedUid: string,
  options?: { secret?: string; nowMs?: number },
): VerifySpecResult {
  if (typeof token !== 'string' || !token.includes('.')) {
    return { ok: false, reason: 'malformed' };
  }
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { ok: false, reason: 'malformed' };
  }

  const [bodyB64, providedSigB64] = parts;
  let secret: string;
  try {
    secret = options?.secret ?? getSpecSigningSecret();
  } catch {
    return { ok: false, reason: 'invalid_signature' };
  }

  const expectedSig = signBody(bodyB64, secret);
  let providedSig: Buffer;
  try {
    providedSig = Buffer.from(providedSigB64, 'base64url');
  } catch {
    return { ok: false, reason: 'malformed' };
  }

  if (
    providedSig.length !== expectedSig.length ||
    !crypto.timingSafeEqual(providedSig, expectedSig)
  ) {
    return { ok: false, reason: 'invalid_signature' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(bodyB64, 'base64url').toString('utf-8'));
  } catch {
    return { ok: false, reason: 'malformed' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, reason: 'malformed' };
  }

  const rec = parsed as Partial<SpecTokenPayload>;
  if (
    typeof rec.uid !== 'string' ||
    typeof rec.exp !== 'number' ||
    typeof rec.lockedSeed !== 'number' ||
    !rec.fields ||
    !rec.onImageText ||
    !Array.isArray(rec.palette)
  ) {
    return { ok: false, reason: 'malformed' };
  }

  const nowMs = options?.nowMs ?? Date.now();
  if (nowMs > rec.exp) {
    return { ok: false, reason: 'expired' };
  }

  if (rec.uid !== expectedUid) {
    return { ok: false, reason: 'uid_mismatch' };
  }

  return { ok: true, payload: rec as SpecTokenPayload };
}
