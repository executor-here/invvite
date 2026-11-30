import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  CHUNK_SIZE_BYTES,
  D1StorageDriver,
  isValidAssetKeyForUid,
  verifyLocalAssetParams,
  type D1DatabaseLike,
  type D1PreparedStatementLike,
} from './d1-storage.ts';
import { SYS_PROMPT_TEXT } from './sys-prompt-data.ts';

function createMockD1Database(): D1DatabaseLike {
  const assets = new Map<
    string,
    { content_type: string; byte_length: number; chunk_count: number; created_at: number }
  >();
  const chunks = new Map<string, Map<number, Uint8Array>>();

  function execStatement(sql: string, values: unknown[]) {
    if (sql.includes('INSERT OR REPLACE INTO stored_assets')) {
      const [key, content_type, byte_length, chunk_count, created_at] = values as [
        string,
        string,
        number,
        number,
        number,
      ];
      assets.set(key, { content_type, byte_length, chunk_count, created_at });
      return { rows: [], changes: 1 };
    }
    if (sql.includes('INSERT INTO stored_asset_chunks')) {
      const [key, idx, data] = values as [string, number, Uint8Array];
      if (!chunks.has(key)) chunks.set(key, new Map());
      chunks.get(key)!.set(idx, new Uint8Array(data));
      return { rows: [], changes: 1 };
    }
    if (sql.includes('DELETE FROM stored_asset_chunks WHERE key = ?')) {
      const [key] = values as [string];
      chunks.delete(key);
      return { rows: [], changes: 1 };
    }
    if (sql.includes('DELETE FROM stored_assets WHERE key = ?')) {
      const [key] = values as [string];
      const deleted = assets.delete(key);
      return { rows: [], changes: deleted ? 1 : 0 };
    }
    if (sql.includes('DELETE FROM stored_asset_chunks WHERE key LIKE ?')) {
      const [pattern] = values as [string];
      const prefix = pattern.replace(/\\(.)/g, '$1').replace(/%$/, '');
      for (const k of Array.from(chunks.keys())) {
        if (k.startsWith(prefix)) chunks.delete(k);
      }
      return { rows: [], changes: 1 };
    }
    if (sql.includes('DELETE FROM stored_assets WHERE key LIKE ?')) {
      const [pattern] = values as [string];
      const prefix = pattern.replace(/\\(.)/g, '$1').replace(/%$/, '');
      for (const k of Array.from(assets.keys())) {
        if (k.startsWith(prefix)) assets.delete(k);
      }
      return { rows: [], changes: 1 };
    }
    if (sql.includes('SELECT content_type FROM stored_assets')) {
      const [key] = values as [string];
      const row = assets.get(key);
      return { rows: row ? [{ content_type: row.content_type }] : [], changes: 0 };
    }
    if (sql.includes('SELECT byte_length FROM stored_assets')) {
      const [key] = values as [string];
      const row = assets.get(key);
      return { rows: row ? [{ byte_length: row.byte_length }] : [], changes: 0 };
    }
    if (sql.includes('SELECT 1 AS found FROM stored_assets')) {
      const [key] = values as [string];
      return { rows: assets.has(key) ? [{ found: 1 }] : [], changes: 0 };
    }
    if (sql.includes('SELECT data FROM stored_asset_chunks')) {
      const [key] = values as [string];
      const map = chunks.get(key);
      if (!map) return { rows: [], changes: 0 };
      const ordered = Array.from(map.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([, data]) => ({ data }));
      return { rows: ordered, changes: 0 };
    }
    return { rows: [], changes: 0 };
  }

  return {
    prepare(query: string): D1PreparedStatementLike {
      let bound: unknown[] = [];
      const stmt: D1PreparedStatementLike & { _runSync?: () => unknown } = {
        bind(...values: unknown[]) {
          bound = values;
          return stmt;
        },
        async first<T = Record<string, unknown>>() {
          const res = execStatement(query, bound);
          return (res.rows[0] as T | undefined) ?? null;
        },
        async all<T = Record<string, unknown>>() {
          const res = execStatement(query, bound);
          return { results: res.rows as T[] };
        },
        async run() {
          const res = execStatement(query, bound);
          return { success: true, meta: { changes: res.changes } };
        },
      };
      return stmt;
    },
    async batch<T = unknown>(statements: D1PreparedStatementLike[]): Promise<T[]> {
      const results: T[] = [];
      for (const s of statements) {
        results.push((await s.run()) as T);
      }
      return results;
    },
  };
}

test('D1StorageDriver chunks large buffers (>512KB), reassembles verbatim, signs URLs, and rejects traversal', async () => {
  const db = createMockD1Database();
  const driver = new D1StorageDriver(db, { signingSecret: 'test-signing-secret-123456' });

  // 1.2 MB buffer spans 3 chunks (512KB + 512KB + ~200KB)
  const bigBuf = Buffer.alloc(CHUNK_SIZE_BYTES * 2 + 12345);
  for (let i = 0; i < bigBuf.length; i += 97) {
    bigBuf[i] = i % 251;
  }

  await driver.put('tmp/uid-1/large.png', bigBuf, 'image/png');
  assert.equal(await driver.exists('tmp/uid-1/large.png'), true);

  await driver.copy('tmp/uid-1/large.png', 'users/uid-1/proj_1/moodboard.png');
  const restored = await driver.getBuffer('users/uid-1/proj_1/moodboard.png');
  assert.ok(restored);
  assert.equal(restored.length, bigBuf.length);
  assert.equal(restored.equals(bigBuf), true);

  const signed = await driver.signedUrl('users/uid-1/proj_1/moodboard.png', 300);
  assert.ok(signed.startsWith('/api/stored-assets/users/uid-1/proj_1/moodboard.png?'));
  const parsed = new URL(`http://localhost${signed}`);
  assert.equal(
    verifyLocalAssetParams(
      'users/uid-1/proj_1/moodboard.png',
      parsed.searchParams.get('exp') ?? undefined,
      parsed.searchParams.get('sig') ?? undefined,
      Date.now(),
      'test-signing-secret-123456',
    ),
    true,
  );

  await assert.rejects(async () => {
    await driver.put('tmp/uid-1/../../escape.png', Buffer.from('x'), 'image/png');
  });

  await driver.deletePrefix('users/uid-1/proj_1');
  assert.equal(await driver.exists('users/uid-1/proj_1/moodboard.png'), false);
});

test('isValidAssetKeyForUid restricts keys to caller tmp or owned project prefix', () => {
  assert.equal(isValidAssetKeyForUid('tmp/user-a/abc.png', 'user-a'), true);
  assert.equal(isValidAssetKeyForUid('tmp/user-b/abc.png', 'user-a'), false);
  assert.equal(isValidAssetKeyForUid('users/user-a/proj_10/ig-story.png', 'user-a', 'proj_10'), true);
  assert.equal(isValidAssetKeyForUid('users/user-a/proj_11/ig-story.png', 'user-a', 'proj_10'), false);
  assert.equal(isValidAssetKeyForUid('users/user-b/proj_10/ig-story.png', 'user-a', 'proj_10'), false);
  assert.equal(isValidAssetKeyForUid('tmp/user-a/../user-b/x.png', 'user-a'), false);
});

test('Bundled SYS_PROMPT_TEXT matches /sys.md verbatim', () => {
  const onDisk = fs.readFileSync(path.resolve(process.cwd(), 'sys.md'), 'utf-8');
  assert.equal(SYS_PROMPT_TEXT, onDisk);
});
