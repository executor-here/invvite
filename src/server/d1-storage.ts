import crypto from 'node:crypto';
import { getSpecSigningSecret } from './spec-token.ts';

export interface StorageDriver {
  readonly kind: 'd1' | 'memory';
  put(key: string, buf: Buffer, mime: string): Promise<void>;
  copy(src: string, dst: string): Promise<void>;
  delete(key: string): Promise<void>;
  deletePrefix(prefix: string): Promise<void>;
  getBuffer(key: string): Promise<Buffer | null>;
  signedUrl(key: string, ttlSec?: number, secretOverride?: string): Promise<string>;
  exists(key: string): Promise<boolean>;
}

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results?: T[] }>;
  run(): Promise<{ success?: boolean; meta?: { changes?: number } }>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
  batch<T = unknown>(statements: D1PreparedStatementLike[]): Promise<T[]>;
}

export const CHUNK_SIZE_BYTES = 512 * 1024;
const TMP_RETENTION_MS = 48 * 60 * 60 * 1000;
const TMP_PRUNE_INTERVAL_MS = 60 * 60 * 1000;

export function getDefaultSignedUrlTtlSec(envTtl?: string): number {
  const raw = envTtl ?? (typeof process !== 'undefined' ? process.env?.SIGNED_URL_TTL_SEC : undefined);
  const parsed = Number(raw ?? 900);
  if (!Number.isFinite(parsed) || parsed < 60) return 900;
  return Math.min(3600, Math.round(parsed));
}

export function extensionForMime(mime: string | undefined): string {
  const normalized = (mime || '').split(';')[0].trim().toLowerCase();
  if (normalized === 'image/png') return 'png';
  if (normalized === 'image/webp') return 'webp';
  return 'jpg';
}

export function mimeForKey(key: string): string {
  const lower = key.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

export function isCleanStorageKey(key: string): boolean {
  if (typeof key !== 'string' || !key || key.length > 320) return false;
  if (key.includes('\0') || key.startsWith('/') || key.includes('\\')) return false;
  const segments = key.split('/');
  if (segments.some((s) => !s || s === '.' || s === '..')) return false;
  return /^[a-zA-Z0-9._/-]+$/.test(key);
}

/**
 * Validates that a client-submitted storage key belongs exclusively to the authenticated UID
 * under either `tmp/{uid}/...` or `users/{uid}/{projectId}/...`.
 */
export function isValidAssetKeyForUid(
  key: string,
  uid: string,
  projectId?: string | number | null,
): boolean {
  if (!isCleanStorageKey(key) || !uid) return false;
  if (key.startsWith(`tmp/${uid}/`)) {
    return key.slice(`tmp/${uid}/`.length).length > 0;
  }
  const pid = projectId != null ? String(projectId).trim() : '';
  if (pid && /^[a-zA-Z0-9_-]+$/.test(pid)) {
    const userPrefix = `users/${uid}/${pid}/`;
    if (key.startsWith(userPrefix)) {
      return key.slice(userPrefix.length).length > 0;
    }
  }
  return false;
}

export function isOwnedAnyProjectKeyForUid(key: string, uid: string): boolean {
  if (!isCleanStorageKey(key) || !uid) return false;
  return key.startsWith(`tmp/${uid}/`) || key.startsWith(`users/${uid}/`);
}

export function signLocalAssetParams(key: string, expUnixSec: number, secret?: string): string {
  const signingSecret = secret ?? getSpecSigningSecret();
  return crypto
    .createHmac('sha256', signingSecret)
    .update(`${key}:${expUnixSec}`)
    .digest('base64url');
}

export function verifyLocalAssetParams(
  key: string,
  expStr: string | undefined,
  sig: string | undefined,
  nowMs: number = Date.now(),
  secret?: string,
): boolean {
  if (!expStr || !sig || !isCleanStorageKey(key)) return false;
  const expSec = Number(expStr);
  if (!Number.isFinite(expSec) || Math.floor(nowMs / 1000) > expSec) return false;
  const expected = signLocalAssetParams(key, expSec, secret);
  const a = Buffer.from(sig, 'utf-8');
  const b = Buffer.from(expected, 'utf-8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function escapeLikePrefix(prefix: string): string {
  return prefix.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function normalizeChunkBytes(raw: unknown): Uint8Array {
  if (raw instanceof Uint8Array) return raw;
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
  if (Array.isArray(raw)) return Uint8Array.from(raw as number[]);
  return new Uint8Array(0);
}

export class D1StorageDriver implements StorageDriver {
  readonly kind = 'd1' as const;
  private readonly db: D1DatabaseLike;
  private readonly signingSecret?: string;
  private lastTmpPruneAt = 0;

  constructor(db: D1DatabaseLike, options?: { signingSecret?: string }) {
    this.db = db;
    this.signingSecret = options?.signingSecret;
  }

  private maybePruneExpiredTmp(): void {
    const now = Date.now();
    if (now - this.lastTmpPruneAt < TMP_PRUNE_INTERVAL_MS) return;
    this.lastTmpPruneAt = now;
    const cutoff = now - TMP_RETENTION_MS;
    void this.db
      .batch([
        this.db
          .prepare(
            `DELETE FROM stored_asset_chunks WHERE key IN (SELECT key FROM stored_assets WHERE key LIKE 'tmp/%' AND created_at < ?)`,
          )
          .bind(cutoff),
        this.db
          .prepare(`DELETE FROM stored_assets WHERE key LIKE 'tmp/%' AND created_at < ?`)
          .bind(cutoff),
      ])
      .catch((err) => {
        console.warn('[d1-storage] Opportunistic tmp/ cleanup failed:', err);
      });
  }

  async put(key: string, buf: Buffer, mime: string): Promise<void> {
    if (!isCleanStorageKey(key)) {
      throw new Error(`Invalid storage key: ${key}`);
    }
    const bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    const totalChunks = Math.max(1, Math.ceil(bytes.byteLength / CHUNK_SIZE_BYTES));
    const now = Date.now();

    const statements: D1PreparedStatementLike[] = [
      this.db.prepare(`DELETE FROM stored_asset_chunks WHERE key = ?`).bind(key),
      this.db
        .prepare(
          `INSERT OR REPLACE INTO stored_assets (key, content_type, byte_length, chunk_count, created_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .bind(key, mime || mimeForKey(key), bytes.byteLength, totalChunks, now),
    ];

    for (let i = 0; i < totalChunks; i += 1) {
      const start = i * CHUNK_SIZE_BYTES;
      const end = Math.min(bytes.byteLength, start + CHUNK_SIZE_BYTES);
      const chunk = bytes.slice(start, end);
      statements.push(
        this.db
          .prepare(
            `INSERT INTO stored_asset_chunks (key, chunk_index, data) VALUES (?, ?, ?)`,
          )
          .bind(key, i, chunk),
      );
    }

    await this.db.batch(statements);
    if (key.startsWith('tmp/')) {
      this.maybePruneExpiredTmp();
    }
  }

  async copy(src: string, dst: string): Promise<void> {
    if (!isCleanStorageKey(src) || !isCleanStorageKey(dst)) {
      throw new Error('Invalid storage key');
    }
    const meta = await this.db
      .prepare(`SELECT content_type FROM stored_assets WHERE key = ? LIMIT 1`)
      .bind(src)
      .first<{ content_type: string }>();
    if (!meta) {
      throw new Error(`Source object not found: ${src}`);
    }
    const buf = await this.getBuffer(src);
    if (!buf) {
      throw new Error(`Source object chunks missing: ${src}`);
    }
    await this.put(dst, buf, meta.content_type);
  }

  async delete(key: string): Promise<void> {
    if (!isCleanStorageKey(key)) {
      throw new Error(`Invalid storage key: ${key}`);
    }
    await this.db.batch([
      this.db.prepare(`DELETE FROM stored_asset_chunks WHERE key = ?`).bind(key),
      this.db.prepare(`DELETE FROM stored_assets WHERE key = ?`).bind(key),
    ]);
  }

  async deletePrefix(prefix: string): Promise<void> {
    const clean = prefix.replace(/\/+$/, '');
    if (!isCleanStorageKey(clean)) return;
    const pattern = `${escapeLikePrefix(clean)}/%`;
    await this.db.batch([
      this.db
        .prepare(`DELETE FROM stored_asset_chunks WHERE key LIKE ? ESCAPE '\\'`)
        .bind(pattern),
      this.db
        .prepare(`DELETE FROM stored_assets WHERE key LIKE ? ESCAPE '\\'`)
        .bind(pattern),
    ]);
  }

  async getBuffer(key: string): Promise<Buffer | null> {
    if (!isCleanStorageKey(key)) {
      throw new Error(`Invalid storage key: ${key}`);
    }
    const meta = await this.db
      .prepare(`SELECT byte_length FROM stored_assets WHERE key = ? LIMIT 1`)
      .bind(key)
      .first<{ byte_length: number }>();
    if (!meta) return null;

    const { results } = await this.db
      .prepare(`SELECT data FROM stored_asset_chunks WHERE key = ? ORDER BY chunk_index ASC`)
      .bind(key)
      .all<{ data: unknown }>();
    if (!results || results.length === 0) {
      return Buffer.alloc(0);
    }

    const parts = results.map((row) => Buffer.from(normalizeChunkBytes(row.data)));
    return Buffer.concat(parts);
  }

  async signedUrl(
    key: string,
    ttlSec: number = getDefaultSignedUrlTtlSec(),
    secretOverride?: string,
  ): Promise<string> {
    if (!isCleanStorageKey(key)) {
      throw new Error(`Invalid storage key: ${key}`);
    }
    const exp = Math.floor(Date.now() / 1000) + Math.max(60, Math.round(ttlSec));
    const sig = signLocalAssetParams(key, exp, secretOverride ?? this.signingSecret);
    const encodedKey = key
      .split('/')
      .map((s) => encodeURIComponent(s))
      .join('/');
    return `/api/stored-assets/${encodedKey}?exp=${exp}&sig=${encodeURIComponent(sig)}`;
  }

  async exists(key: string): Promise<boolean> {
    if (!isCleanStorageKey(key)) {
      throw new Error(`Invalid storage key: ${key}`);
    }
    const row = await this.db
      .prepare(`SELECT 1 AS found FROM stored_assets WHERE key = ? LIMIT 1`)
      .bind(key)
      .first<{ found: number }>();
    return Boolean(row);
  }
}

export function createMemoryStorageDriver(options?: { signingSecret?: string }): StorageDriver {
  const store = new Map<string, { buf: Buffer; mime: string }>();

  return {
    kind: 'memory',
    async put(key, buf, mime) {
      if (!isCleanStorageKey(key)) throw new Error(`Invalid storage key: ${key}`);
      store.set(key, { buf: Buffer.from(buf), mime });
    },
    async copy(src, dst) {
      if (!isCleanStorageKey(src) || !isCleanStorageKey(dst)) {
        throw new Error('Invalid storage key');
      }
      const existing = store.get(src);
      if (!existing) throw new Error(`Source object not found: ${src}`);
      store.set(dst, { buf: Buffer.from(existing.buf), mime: existing.mime });
    },
    async delete(key) {
      store.delete(key);
    },
    async deletePrefix(prefix) {
      const normalized = prefix.endsWith('/') ? prefix : `${prefix}/`;
      for (const k of Array.from(store.keys())) {
        if (k.startsWith(normalized)) {
          store.delete(k);
        }
      }
    },
    async getBuffer(key) {
      return store.get(key)?.buf ?? null;
    },
    async signedUrl(key, ttlSec = getDefaultSignedUrlTtlSec(), secretOverride?: string) {
      if (!isCleanStorageKey(key)) {
        throw new Error(`Invalid storage key: ${key}`);
      }
      const exp = Math.floor(Date.now() / 1000) + Math.max(60, Math.round(ttlSec));
      const sig = signLocalAssetParams(key, exp, secretOverride ?? options?.signingSecret);
      const encodedKey = key
        .split('/')
        .map((s) => encodeURIComponent(s))
        .join('/');
      return `/api/stored-assets/${encodedKey}?exp=${exp}&sig=${encodeURIComponent(sig)}`;
    },
    async exists(key) {
      return store.has(key);
    },
  };
}
