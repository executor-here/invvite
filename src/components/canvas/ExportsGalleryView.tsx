import { AlertCircle, BookmarkCheck, Download } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  isSafeImageUrl,
  sanitizeDownloadFilename,
  type GeneratedAssetItem,
  type SynthesisResult,
} from '../../lib/studio-logic';
import { downloadAssetAsPng } from '../../lib/studio-proof-canvas';

interface ExportsGalleryViewProps {
  synthesis: SynthesisResult;
  assets: GeneratedAssetItem[];
  savedProjectId: string | null;
  savingProject: boolean;
  saveError: string | null;
  hasUnsavedChanges: boolean;
  onSaveProject: () => void;
  onRetryResolution: (resolutionId: string) => void;
  onRenderLocalResolution: (resolutionId: string) => void;
  onRenderAllLocalFallbacks: () => void;
  onInspectImage: (url: string, title: string, subtitle: string) => void;
  onImageError?: () => void;
}

export function ExportsGalleryView({
  synthesis,
  assets,
  savedProjectId,
  savingProject,
  saveError,
  hasUnsavedChanges,
  onSaveProject,
  onRetryResolution,
  onRenderLocalResolution,
  onRenderAllLocalFallbacks,
  onInspectImage,
  onImageError,
}: ExportsGalleryViewProps) {
  const { isSignedIn, signInWithGoogle } = useAuth();
  const readyAssets = assets.filter((a) => a.status === 'ready' && isSafeImageUrl(a.imageUrl));
  const failedAssets = assets.filter((a) => a.status === 'error');
  const generatingAssets = assets.some((a) => a.status === 'queued' || a.status === 'generating');

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-4 text-[13px]">
        {!isSignedIn ? (
          <>
            <span className="text-[var(--text-2)]">
              Sign in with Google to keep this invitation in Projects.
            </span>
            <button
              type="button"
              onClick={signInWithGoogle}
              className="h-9 shrink-0 whitespace-nowrap rounded-[10px] bg-[var(--surface)] px-3.5 text-[13px] text-[var(--text)] transition-colors duration-150 hover:bg-[var(--surface-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
            >
              Sign in with Google
            </button>
          </>
        ) : savingProject ? (
          <span className="text-[var(--text-2)]">
            {savedProjectId ? 'Updating project...' : 'Saving to Projects...'}
          </span>
        ) : saveError ? (
          <div role="alert" className="flex w-full items-center justify-between gap-3">
            <span className="inline-flex items-center gap-1.5 text-[var(--text)]">
              <AlertCircle
                className="h-4 w-4 shrink-0 text-[var(--accent)]"
                aria-hidden="true"
              />
              {saveError}
            </span>
            <button
              type="button"
              onClick={onSaveProject}
              className="h-8 shrink-0 whitespace-nowrap rounded-[10px] bg-[var(--surface)] px-3 text-[13px] text-[var(--text)] hover:bg-[var(--surface-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
            >
              Try again
            </button>
          </div>
        ) : savedProjectId && !hasUnsavedChanges ? (
          <span className="inline-flex items-center gap-2 text-[var(--text)]">
            <BookmarkCheck className="h-4 w-4 text-[var(--text-2)]" aria-hidden="true" />
            Saved to Projects
          </span>
        ) : (
          <>
            <span className="text-[var(--text-2)]">
              {generatingAssets
                ? 'Rendering selected formats...'
                : savedProjectId
                  ? 'Unsaved edits ready to update.'
                  : 'Ready to save to Projects.'}
            </span>
            <button
              type="button"
              disabled={readyAssets.length === 0 || generatingAssets}
              onClick={onSaveProject}
              className="h-9 shrink-0 whitespace-nowrap rounded-[10px] bg-[var(--surface)] px-3.5 text-[13px] text-[var(--text)] hover:bg-[var(--surface-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] disabled:opacity-50"
            >
              {savedProjectId ? 'Save changes' : 'Save project'}
            </button>
          </>
        )}
      </div>

      {failedAssets.length > 0 && !generatingAssets && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-4 text-[13px] text-[var(--text)]"
        >
          <span className="inline-flex items-center gap-2">
            <AlertCircle
              className="h-4 w-4 shrink-0 text-[var(--accent)]"
              aria-hidden="true"
            />
            {failedAssets.length} {failedAssets.length === 1 ? 'format' : 'formats'}{' '}
            couldn&apos;t finish.
          </span>
          <button
            type="button"
            onClick={onRenderAllLocalFallbacks}
            className="h-9 shrink-0 whitespace-nowrap rounded-[10px] bg-[var(--accent)] px-3.5 text-[13px] font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
          >
            Create typographic proofs
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
        {assets.map((asset) => (
          <article
            key={`${asset.resolutionId}-${asset.aspectRatio}`}
            className="flex flex-col space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="truncate text-[14px] font-medium text-[var(--text)]">
                  {asset.platform} {asset.formatLabel}
                </h3>
                <p className="tabular-nums text-[13px] text-[var(--text-2)]">
                  {asset.aspectRatio} · {asset.width}×{asset.height}
                </p>
              </div>
              {asset.status === 'ready' && isSafeImageUrl(asset.imageUrl) && (
                <button
                  type="button"
                  aria-label={`Download ${asset.platform} ${asset.formatLabel} PNG`}
                  onClick={() =>
                    downloadAssetAsPng(
                      asset.imageUrl,
                      sanitizeDownloadFilename(
                        synthesis.title,
                        asset.platform,
                        asset.formatLabel,
                        asset.aspectRatio,
                      ),
                    )
                  }
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] bg-[var(--surface)] px-2.5 text-[13px] text-[var(--text)] transition-colors duration-150 hover:bg-[var(--surface-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  PNG
                </button>
              )}
            </div>

            <div className="flex flex-1 items-center justify-center overflow-hidden rounded-[14px] border border-[var(--border)] bg-[var(--surface)] p-3">
              {asset.status === 'queued' || asset.status === 'generating' ? (
                <div className="flex h-64 w-full flex-col items-center justify-center gap-2 text-center">
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 rounded-full bg-[var(--accent)]"
                  />
                  <p className="text-[13px] text-[var(--text-2)]">Rendering artwork</p>
                </div>
              ) : asset.status === 'ready' && isSafeImageUrl(asset.imageUrl) ? (
                <button
                  type="button"
                  aria-label={`Inspect ${asset.platform} ${asset.formatLabel} artwork`}
                  onClick={() =>
                    onInspectImage(
                      asset.imageUrl,
                      `${synthesis.title} — ${asset.platform} ${asset.formatLabel}`,
                      `${asset.aspectRatio} · ${asset.width}×${asset.height}`,
                    )
                  }
                  className="block w-full overflow-hidden rounded-[8px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
                >
                  <img
                    src={asset.imageUrl}
                    alt={`${synthesis.title} — ${asset.platform} ${asset.formatLabel}`}
                    referrerPolicy="no-referrer"
                    onError={() => onImageError?.()}
                    className="max-h-[360px] w-full object-contain"
                  />
                </button>
              ) : (
                <div className="flex h-64 flex-col items-center justify-center gap-2.5 p-4 text-center">
                  <AlertCircle
                    className="h-5 w-5 text-[var(--accent)]"
                    aria-hidden="true"
                  />
                  <p className="text-[13px] text-[var(--text)]">
                    {asset.errorMessage || "Couldn't render this format."}
                  </p>
                  <div className="flex flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => onRetryResolution(asset.resolutionId)}
                      className="h-8 rounded-[10px] bg-[var(--accent)] px-3 text-[13px] font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
                    >
                      Try again
                    </button>
                    <button
                      type="button"
                      onClick={() => onRenderLocalResolution(asset.resolutionId)}
                      className="h-8 rounded-[10px] border border-[var(--border)] bg-[var(--surface-2)] px-3 text-[13px] text-[var(--text)] hover:border-[var(--border-focus)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
                    >
                      Typographic proof
                    </button>
                  </div>
                </div>
              )}
            </div>
          </article>
        ))}
      </div>
    </>
  );
}
