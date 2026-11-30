import { useCallback } from 'react';
import { AlertCircle, Loader2, RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useCachedQuery } from '../lib/client-cache';
import { fetchSysPromptApi } from '../lib/studio-api';

export function SysSpecView() {
  const { user, getIdToken } = useAuth();

  const fetchSpec = useCallback(
    async (signal: AbortSignal) => {
      const token = user ? await getIdToken() : null;
      return fetchSysPromptApi(token, signal);
    },
    [user, getIdToken],
  );

  const {
    data: content,
    loading,
    error,
    refetch,
  } = useCachedQuery<string>({
    key: `sys-prompt-spec:${user?.uid ?? 'anon'}`,
    fetcher: fetchSpec,
    staleTimeMs: 5 * 60_000,
    initialData: '',
  });

  return (
    <div className="mx-auto max-w-3xl space-y-8 px-4 py-12 sm:px-8">
      <div className="space-y-2 border-b border-[var(--border)] pb-6">
        <p className="text-xs font-medium tracking-wide text-[var(--text-2)]">
          Server-side visual &amp; editorial specification · Invvite
        </p>
        <h1 className="font-display headline-balance text-3xl font-normal tracking-[-0.02em] text-[var(--text)]">
          sys.md visual specification
        </h1>
        <p className="max-w-prose text-sm leading-relaxed text-[var(--text-2)]">
          Injected verbatim as the fixed system prefix on every clarification, synthesis, and
          revision call to derive bespoke concepts, palettes, and minimal 3-line on-image
          typography.
        </p>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-[var(--text-2)]">
          <Loader2 className="h-4 w-4 animate-spin text-[var(--text)]" aria-hidden="true" />
          Loading sys.md...
        </div>
      ) : error ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-4 rounded-[14px] border border-[var(--border)] bg-[var(--surface)] px-5 py-4 text-sm text-[var(--text)]"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
            {error}
          </span>
          <button
            type="button"
            onClick={refetch}
            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-[var(--border)] bg-[var(--bg)] px-3 text-xs font-medium text-[var(--text)] transition-colors duration-150 hover:border-[var(--border-focus)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry
          </button>
        </div>
      ) : (
        <pre className="overflow-x-auto whitespace-pre-wrap rounded-[14px] border border-[var(--border)] bg-[var(--surface)] p-6 font-mono text-xs leading-6 text-[var(--text)]">
          {content}
        </pre>
      )}
    </div>
  );
}
