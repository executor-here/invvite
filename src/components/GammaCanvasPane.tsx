import { useEffect, useMemo, useState } from 'react';
import { Check, Download, Trash2, X } from 'lucide-react';
import { isDevFlagEnabled } from '../lib/ascii-field';
import type { DraftingProgressState } from '../lib/drafting-progress';
import {
  isSafeImageUrl,
  sanitizeDownloadFilename,
  type GeneratedAssetItem,
  type ResolutionOption,
  type RevisionEntry,
  type SynthesisResult,
} from '../lib/studio-logic';
import { downloadAssetAsPng } from '../lib/studio-proof-canvas';
import { ArtboardSkeletonView } from './canvas/ArtboardSkeletonView';
import { CopySpecView } from './canvas/CopySpecView';
import { ExportsGalleryView } from './canvas/ExportsGalleryView';
import { MoodboardReviewView } from './canvas/MoodboardReviewView';

export type CanvasTab = 'moodboard' | 'outputs' | 'spec';

interface GammaCanvasPaneProps {
  title: string;
  draftingProgress: DraftingProgressState;
  activeTab: CanvasTab;
  onChangeTab: (tab: CanvasTab) => void;
  synthesis: SynthesisResult | null;
  lockedSeed: number;
  moodboardUrl: string | null;
  moodboardModel: string;
  moodboardLoading: boolean;
  moodboardError: string | null;
  revising: boolean;
  revisions: RevisionEntry[];
  selectedResolutionSpecs: ResolutionOption[];
  assets: GeneratedAssetItem[];
  savedProjectId: string | null;
  savingProject: boolean;
  saveError: string | null;
  captionDirty: boolean;
  hasUnsavedChanges: boolean;
  onCaptionChange: (caption: string) => void;
  onRetryMoodboard: () => void;
  onRenderLocalMoodboard: () => void;
  onApproveAndGenerate: () => void;
  missingFormatCount?: number;
  onExportMissingFormats?: () => void;
  onRetryResolution: (resolutionId: string) => void;
  onRenderLocalResolution: (resolutionId: string) => void;
  onRenderAllLocalFallbacks: () => void;
  onSaveProject: () => void;
  onDeleteCurrentProject?: () => Promise<void>;
  onInspectImage: (url: string, title: string, subtitle: string) => void;
  onImageError?: () => void;
}

export function GammaCanvasPane({
  title,
  draftingProgress,
  activeTab,
  onChangeTab,
  synthesis,
  lockedSeed,
  moodboardUrl,
  moodboardModel,
  moodboardLoading,
  moodboardError,
  revising,
  revisions,
  selectedResolutionSpecs,
  assets,
  savedProjectId,
  savingProject,
  saveError,
  captionDirty,
  hasUnsavedChanges,
  onCaptionChange,
  onRetryMoodboard,
  onRenderLocalMoodboard,
  onApproveAndGenerate,
  missingFormatCount = 0,
  onExportMissingFormats,
  onRetryResolution,
  onRenderLocalResolution,
  onRenderAllLocalFallbacks,
  onSaveProject,
  onDeleteCurrentProject,
  onInspectImage,
  onImageError,
}: GammaCanvasPaneProps) {
  const [downloadProgress, setDownloadProgress] = useState<{ current: number; total: number } | null>(
    null,
  );
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const devMode = useMemo(() => isDevFlagEnabled(), []);

  useEffect(() => {
    if (!confirmingDelete) return;
    const timer = window.setTimeout(() => setConfirmingDelete(false), 4000);
    return () => window.clearTimeout(timer);
  }, [confirmingDelete]);

  useEffect(() => {
    setConfirmingDelete(false);
  }, [savedProjectId, title]);

  const readyAssets = assets.filter((a) => a.status === 'ready' && isSafeImageUrl(a.imageUrl));
  const hasOutputs = assets.length > 0;
  const formatTotal = hasOutputs ? assets.length : selectedResolutionSpecs.length;
  const isDirectionStage = draftingProgress.activeStage === 'direction';

  const handleDownloadAll = async () => {
    if (!synthesis || readyAssets.length === 0) return;
    setDownloadProgress({ current: 0, total: readyAssets.length });
    try {
      for (let i = 0; i < readyAssets.length; i += 1) {
        const asset = readyAssets[i];
        setDownloadProgress({ current: i + 1, total: readyAssets.length });
        const filename = sanitizeDownloadFilename(
          synthesis.title,
          asset.platform,
          asset.formatLabel,
          asset.aspectRatio,
        );
        await downloadAssetAsPng(asset.imageUrl, filename);
        if (i < readyAssets.length - 1) {
          await new Promise((r) => window.setTimeout(r, 220));
        }
      }
    } finally {
      setDownloadProgress(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!onDeleteCurrentProject) return;
    setDeleting(true);
    try {
      await onDeleteCurrentProject();
    } finally {
      setDeleting(false);
      setConfirmingDelete(false);
    }
  };

  return (
    <section
      aria-label="Invitation preview"
      className="flex h-full min-h-0 flex-col border-l border-[var(--border)] bg-[var(--bg)]"
    >
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--bg)] px-5 py-3.5 sm:px-7">
        <div className="min-w-0">
          <h2 className="font-display truncate text-[22px] font-normal tracking-[-0.02em] text-[var(--text)]">
            {title}
          </h2>
          <p className="tabular-nums mt-0.5 truncate text-[13px] text-[var(--text-2)]">
            {formatTotal} {formatTotal === 1 ? 'format' : 'formats'}
            {devMode && synthesis ? ` · Seed ${lockedSeed}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {synthesis && (
            <div
              role="tablist"
              aria-label="Preview views"
              className="inline-flex items-center gap-1"
            >
              {(
                [
                  { id: 'moodboard' as const, label: 'Moodboard', count: null },
                  ...(hasOutputs
                    ? [
                        {
                          id: 'outputs' as const,
                          label: 'Exports',
                          count: `${readyAssets.length}/${assets.length}`,
                        },
                      ]
                    : []),
                  { id: 'spec' as const, label: 'Copy', count: null },
                ] satisfies Array<{ id: CanvasTab; label: string; count: string | null }>
              ).map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => onChangeTab(tab.id)}
                    className={`inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 text-[13px] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                      active
                        ? 'bg-[var(--surface)] font-medium text-[var(--text)]'
                        : 'text-[var(--text-2)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]'
                    }`}
                  >
                    <span>{tab.label}</span>
                    {tab.count && (
                      <span className="tabular-nums text-[12px] text-[var(--text-2)]">
                        {tab.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {synthesis && !hasOutputs && (
            <button
              type="button"
              disabled={moodboardLoading || revising || selectedResolutionSpecs.length === 0}
              onClick={onApproveAndGenerate}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] bg-[var(--accent)] px-3.5 text-[13px] font-medium text-[var(--accent-fg)] transition-colors duration-150 hover:bg-[var(--accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] disabled:opacity-50"
            >
              <Check className="h-4 w-4" aria-hidden="true" />
              Approve &amp; export
            </button>
          )}

          {hasOutputs && missingFormatCount > 0 && onExportMissingFormats && (
            <button
              type="button"
              disabled={moodboardLoading || revising}
              onClick={onExportMissingFormats}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] border border-[var(--border)] bg-[var(--surface)] px-3 text-[13px] font-medium text-[var(--text)] transition-colors duration-150 hover:bg-[var(--surface-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              Export +{missingFormatCount}
            </button>
          )}

          {hasOutputs && (
            <button
              type="button"
              disabled={Boolean(downloadProgress) || readyAssets.length === 0}
              onClick={handleDownloadAll}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] bg-[var(--accent)] px-3.5 text-[13px] font-medium text-[var(--accent-fg)] transition-colors duration-150 hover:bg-[var(--accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] disabled:opacity-50"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              {downloadProgress
                ? `Downloading ${downloadProgress.current}/${downloadProgress.total}...`
                : `Download PNGs (${readyAssets.length})`}
            </button>
          )}

          {onDeleteCurrentProject && (
            confirmingDelete ? (
              <div className="inline-flex items-center gap-1 rounded-[10px] border border-[var(--border-focus)] bg-[var(--surface)] p-0.5">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={handleConfirmDelete}
                  className="inline-flex h-8 items-center rounded-[8px] bg-[var(--accent)] px-2.5 text-[12px] font-medium text-[var(--accent-fg)] transition-colors duration-150 hover:bg-[var(--accent-hover)] disabled:opacity-50"
                >
                  {deleting ? 'Deleting...' : 'Delete'}
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  aria-label="Cancel delete"
                  onClick={() => setConfirmingDelete(false)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-[8px] text-[var(--text-2)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text)]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                aria-label={`Delete project ${title}`}
                onClick={() => setConfirmingDelete(true)}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] text-[var(--text-2)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
            )
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-5 py-6 sm:px-8 sm:py-8">
        {!synthesis ? (
          <ArtboardSkeletonView
            selectedResolutionSpecs={selectedResolutionSpecs}
            isDirectionStage={isDirectionStage}
          />
        ) : (
          <div className="mx-auto max-w-3xl space-y-8">
            {activeTab === 'moodboard' && (
              <MoodboardReviewView
                synthesis={synthesis}
                lockedSeed={lockedSeed}
                moodboardUrl={moodboardUrl}
                moodboardModel={moodboardModel}
                moodboardLoading={moodboardLoading}
                moodboardError={moodboardError}
                revising={revising}
                devMode={devMode}
                onRetryMoodboard={onRetryMoodboard}
                onRenderLocalMoodboard={onRenderLocalMoodboard}
                onInspectImage={onInspectImage}
                onImageError={onImageError}
              />
            )}

            {activeTab === 'outputs' && (
              <ExportsGalleryView
                synthesis={synthesis}
                assets={assets}
                savedProjectId={savedProjectId}
                savingProject={savingProject}
                saveError={saveError}
                hasUnsavedChanges={hasUnsavedChanges}
                onSaveProject={onSaveProject}
                onRetryResolution={onRetryResolution}
                onRenderLocalResolution={onRenderLocalResolution}
                onRenderAllLocalFallbacks={onRenderAllLocalFallbacks}
                onInspectImage={onInspectImage}
                onImageError={onImageError}
              />
            )}

            {activeTab === 'spec' && (
              <CopySpecView
                synthesis={synthesis}
                lockedSeed={lockedSeed}
                revisions={revisions}
                devMode={devMode}
                savedProjectId={savedProjectId}
                savingProject={savingProject}
                captionDirty={captionDirty}
                canSaveCaption={readyAssets.length > 0}
                onCaptionChange={onCaptionChange}
                onSaveProject={onSaveProject}
              />
            )}
          </div>
        )}
      </div>
    </section>
  );
}
