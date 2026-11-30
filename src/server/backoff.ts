export const MIN_RETRY_AFTER_MS = 1_000;
export const MAX_RETRY_AFTER_MS = 120_000;

export function jitter(ms: number, rng: () => number = Math.random): number {
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  const factor = 0.8 + rng() * 0.4;
  return Math.round(ms * factor);
}

export function parseRetryAfter(
  header: string | null | undefined,
  nowMs: number = Date.now(),
): number | null {
  if (typeof header !== 'string') return null;
  const trimmed = header.trim();
  if (!trimmed) return null;

  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (!Number.isFinite(seconds)) return null;
    const ms = Math.round(seconds * 1000);
    return Math.min(MAX_RETRY_AFTER_MS, Math.max(MIN_RETRY_AFTER_MS, ms));
  }

  if (!/[A-Za-z]{3}/.test(trimmed)) return null;

  const parsedDateMs = Date.parse(trimmed);
  if (Number.isNaN(parsedDateMs)) return null;

  const deltaMs = parsedDateMs - nowMs;
  return Math.min(MAX_RETRY_AFTER_MS, Math.max(MIN_RETRY_AFTER_MS, deltaMs));
}
