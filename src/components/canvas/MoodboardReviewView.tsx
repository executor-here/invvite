import { AlertCircle, Expand, FileImage, RefreshCw } from 'lucide-react';
import { isSafeImageUrl, type SynthesisResult } from '../../lib/studio-logic';

interface MoodboardReviewViewProps {
  synthesis: SynthesisResult;
  lockedSeed: number;
  moodboardUrl: string | null;
  moodboardModel: string;
  moodboardLoading: boolean;
  moodboardError: string | null;
  revising: boolean;
  devMode: boolean;
  onRetryMoodboard: () => void;
  onRenderLocalMoodboard: () => void;
  onInspectImage: (url: string, title: string, subtitle: string) => void;
  onImageError?: () => void;
}

function formatEnergyLabel(energy: string | undefined): string | null {
  if (!energy) return null;
  const normalized = energy.trim().toLowerCase();
  if (!normalized) return null;
  return `${normalized.charAt(0).toUpperCase()}${normalized.slice(1)} energy`;
}

export function MoodboardReviewView({
  synthesis,
  lockedSeed,
  moodboardUrl,
  moodboardModel,
  moodboardLoading,
  moodboardError,
  revising,
  devMode,
  onRetryMoodboard,
  onRenderLocalMoodboard,
  onInspectImage,
  onImageError,
}: MoodboardReviewViewProps) {
  const concept = synthesis.concept || synthesis.designDirectives.concept;
  const direction = synthesis.direction || synthesis.designDirectives.direction;
  const energyLabel = formatEnergyLabel(synthesis.energy || synthesis.designDirectives.energy);
  const hasEditorialBrief = Boolean(concept || direction || energyLabel);

  return (
    <>
      <section aria-label="Moodboard artwork" className="space-y-4">
        <div className="relative overflow-hidden rounded-[14px] border border-[var(--border)] bg-[var(--surface)]">
          {moodboardUrl && isSafeImageUrl(moodboardUrl) && !moodboardLoading && !revising && (
            <button
              type="button"
              aria-label={`Inspect moodboard for ${synthesis.title}`}
              onClick={() =>
                onInspectImage(
                  moodboardUrl,
                  `${synthesis.title} — Moodboard`,
                  devMode && moodboardModel ? `Seed ${lockedSeed} · ${moodboardModel}` : 'Moodboard',
                )
              }
              className="absolute right-3 top-3 z-10 inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-[10px] border border-[var(--border)] bg-[var(--bg)]/85 px-2.5 text-[13px] text-[var(--text)] backdrop-blur-sm transition-colors duration-150 hover:bg-[var(--surface-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
            >
              <Expand className="h-3.5 w-3.5" aria-hidden="true" />
              Inspect
            </button>
          )}
          {moodboardLoading || revising ? (
            <div className="flex aspect-[4/3] w-full flex-col justify-between p-6 sm:p-10">
              <div className="flex items-center justify-between">
                <span className="tabular-nums text-[13px] text-[var(--text-2)]">4:3</span>
                {synthesis.designDirectives.palette.length > 0 && (
                  <div className="flex items-center gap-1.5">
                    {synthesis.designDirectives.palette.map((swatch) => (
                      <span
                        key={`${swatch.hex}-${swatch.name}`}
                        className="h-3.5 w-3.5 rounded-xs border border-[var(--border)]"
                        style={{ backgroundColor: swatch.hex }}
                        aria-hidden="true"
                      />
                    ))}
                  </div>
                )}
              </div>

              <div className="my-auto max-w-md space-y-2">
                <p className="font-display text-2xl font-normal tracking-[-0.02em] text-[var(--text)] sm:text-3xl">
                  {synthesis.onImageText.headline || synthesis.title}
                </p>
                {synthesis.onImageText.dateLine && (
                  <p className="text-[14px] text-[var(--text-2)]">
                    {synthesis.onImageText.dateLine}
                  </p>
                )}
                {synthesis.onImageText.venueLine && (
                  <p className="text-[13px] text-[var(--text-2)]">
                    {synthesis.onImageText.venueLine}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between border-t border-[var(--border)] pt-3">
                <span className="text-[13px] text-[var(--text-2)]">
                  {revising ? 'Updating artwork' : 'Composing moodboard'}
                </span>
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" aria-hidden="true" />
              </div>
            </div>
          ) : moodboardUrl && isSafeImageUrl(moodboardUrl) ? (
            <button
              type="button"
              aria-label={`Open full view of ${synthesis.title} moodboard`}
              onClick={() =>
                onInspectImage(
                  moodboardUrl,
                  `${synthesis.title} — Moodboard`,
                  devMode && moodboardModel ? `Seed ${lockedSeed} · ${moodboardModel}` : 'Moodboard',
                )
              }
              className="block w-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
            >
              <img
                src={moodboardUrl}
                alt={`Moodboard for ${synthesis.title}`}
                referrerPolicy="no-referrer"
                onError={() => onImageError?.()}
                className="aspect-[4/3] w-full object-cover"
              />
            </button>
          ) : (
            <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-3 p-8 text-center">
              <AlertCircle className="h-5 w-5 text-[var(--accent)]" aria-hidden="true" />
              <p className="max-w-sm text-[14px] text-[var(--text)]">
                {moodboardError || "Couldn't render the moodboard right now."}
              </p>
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={onRetryMoodboard}
                  className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-[var(--accent)] px-3.5 text-[13px] font-medium text-[var(--accent-fg)] transition-colors duration-150 hover:bg-[var(--accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  Try again
                </button>
                <button
                  type="button"
                  onClick={onRenderLocalMoodboard}
                  className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-[var(--border)] bg-[var(--surface-2)] px-3.5 text-[13px] text-[var(--text)] transition-colors duration-150 hover:border-[var(--border-focus)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
                >
                  <FileImage className="h-3.5 w-3.5" aria-hidden="true" />
                  Create typographic proof
                </button>
              </div>
            </div>
          )}
        </div>

        {hasEditorialBrief && (
          <div
            data-testid="editorial-concept-strip"
            className="space-y-2.5 border-t border-[var(--border)] pt-4"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-[13px] text-[var(--text-2)]">Concept</span>
              {(direction || energyLabel) && (
                <div className="flex flex-wrap items-center gap-2 text-[13px]">
                  {direction && (
                    <span className="font-medium text-[var(--text)]">{direction}</span>
                  )}
                  {direction && energyLabel && (
                    <span className="text-[var(--text-3)]" aria-hidden="true">
                      ·
                    </span>
                  )}
                  {energyLabel && <span className="text-[var(--text-2)]">{energyLabel}</span>}
                </div>
              )}
            </div>
            {concept && (
              <p className="text-[15px] leading-relaxed text-[var(--text)]">{concept}</p>
            )}
          </div>
        )}

        {synthesis.designDirectives.palette.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-4">
            <span className="text-[13px] text-[var(--text-2)]">Palette</span>
            <div className="flex flex-wrap items-center gap-4">
              {synthesis.designDirectives.palette.map((swatch) => (
                <div key={`${swatch.hex}-${swatch.name}`} className="inline-flex items-center gap-2">
                  <span
                    className="h-3.5 w-3.5 rounded-[4px] border border-[var(--border)]"
                    style={{ backgroundColor: swatch.hex }}
                    aria-hidden="true"
                  />
                  <span className="text-[13px] text-[var(--text)]">{swatch.name}</span>
                  <span className="tabular-nums text-[13px] text-[var(--text-2)]">
                    {swatch.hex}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      <section
        aria-label="Art direction"
        className="space-y-4 border-t border-[var(--border)] pt-6"
      >
        <h3 className="font-display text-[19px] font-normal tracking-[-0.02em] text-[var(--text)]">
          Art direction
        </h3>
        <dl className="grid grid-cols-1 gap-x-8 gap-y-5 sm:grid-cols-3">
          <div>
            <dt className="text-[13px] text-[var(--text-2)]">Composition</dt>
            <dd className="mt-1.5 text-[14px] leading-relaxed text-[var(--text)]">
              {synthesis.designDirectives.composition}
            </dd>
          </div>
          <div>
            <dt className="text-[13px] text-[var(--text-2)]">Typography</dt>
            <dd className="mt-1.5 text-[14px] leading-relaxed text-[var(--text)]">
              {synthesis.designDirectives.typographyHierarchy}
            </dd>
          </div>
          <div>
            <dt className="text-[13px] text-[var(--text-2)]">Lighting &amp; paper</dt>
            <dd className="mt-1.5 text-[14px] leading-relaxed text-[var(--text)]">
              {synthesis.designDirectives.lightingTexture}
            </dd>
          </div>
        </dl>

        {devMode && synthesis.designDirectives.clichesStripped.length > 0 && (
          <div className="border-t border-[var(--border)] pt-4">
            <p className="font-dev-mono">DEV · STRIPPED CLICHÉS</p>
            <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-2)]">
              {synthesis.designDirectives.clichesStripped.join(' · ')}
            </p>
          </div>
        )}
      </section>
    </>
  );
}
