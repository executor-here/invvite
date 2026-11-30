import { useCallback, useEffect, useState } from 'react';

interface CacheEntry<T> {
  data: T;
  fetchedAt: number;
}

const queryCache = new Map<string, CacheEntry<unknown>>();
const inflightRequests = new Map<string, Promise<unknown>>();
const cacheListeners = new Map<string, Set<() => void>>();

function notifyKey(key: string) {
  const listeners = cacheListeners.get(key);
  if (!listeners) return;
  listeners.forEach((fn) => fn());
}

export function getQueryCacheData<T>(key: string, maxAgeMs?: number): T | undefined {
  const entry = queryCache.get(key);
  if (!entry) return undefined;
  if (maxAgeMs !== undefined && Date.now() - entry.fetchedAt > maxAgeMs) {
    return undefined;
  }
  return entry.data as T;
}

export function setQueryCacheData<T>(key: string, data: T): void {
  queryCache.set(key, { data, fetchedAt: Date.now() });
  notifyKey(key);
}

export function invalidateQueryCache(key: string): void {
  queryCache.delete(key);
  notifyKey(key);
}

export function useCachedQuery<T>(params: {
  key: string | null;
  fetcher: (signal: AbortSignal) => Promise<T>;
  staleTimeMs?: number;
  initialData: T;
}): {
  data: T;
  loading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
} {
  const { key, fetcher, staleTimeMs = 60_000, initialData } = params;

  const [data, setData] = useState<T>(() => {
    if (!key) return initialData;
    const cached = queryCache.get(key);
    return cached ? (cached.data as T) : initialData;
  });
  const [loading, setLoading] = useState<boolean>(() => {
    if (!key) return false;
    return !queryCache.has(key);
  });
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!key) return;
    let listeners = cacheListeners.get(key);
    if (!listeners) {
      listeners = new Set();
      cacheListeners.set(key, listeners);
    }
    const listener = () => {
      const next = queryCache.get(key);
      if (next) {
        setData(next.data as T);
      } else {
        setVersion((v) => v + 1);
      }
    };
    listeners.add(listener);
    return () => {
      listeners?.delete(listener);
    };
  }, [key]);

  const executeFetch = useCallback(
    async (force: boolean, externalSignal?: AbortSignal) => {
      if (!key) {
        setData(initialData);
        setLoading(false);
        setError(null);
        return;
      }

      const existing = queryCache.get(key);
      if (!force && existing && Date.now() - existing.fetchedAt < staleTimeMs) {
        setData(existing.data as T);
        setLoading(false);
        setError(null);
        return;
      }

      if (!existing) {
        setLoading(true);
      }
      setError(null);

      try {
        let promise = !force ? (inflightRequests.get(key) as Promise<T> | undefined) : undefined;
        if (!promise) {
          const controller = new AbortController();
          if (externalSignal) {
            externalSignal.addEventListener('abort', () => controller.abort(), { once: true });
          }
          promise = fetcher(controller.signal).finally(() => {
            inflightRequests.delete(key);
          });
          inflightRequests.set(key, promise);
        }

        const result = await promise;
        if (externalSignal?.aborted) return;
        queryCache.set(key, { data: result, fetchedAt: Date.now() });
        setData(result);
        setError(null);
      } catch (err) {
        if (externalSignal?.aborted) return;
        setError(err instanceof Error ? err.message : 'Unable to load data.');
      } finally {
        if (!externalSignal?.aborted) {
          setLoading(false);
        }
      }
    },
    [key, fetcher, staleTimeMs, initialData],
  );

  useEffect(() => {
    const controller = new AbortController();
    executeFetch(false, controller.signal);
    return () => controller.abort();
  }, [executeFetch, version]);

  const refetch = useCallback(async () => {
    await executeFetch(true);
  }, [executeFetch]);

  return { data, loading, error, refetch };
}
