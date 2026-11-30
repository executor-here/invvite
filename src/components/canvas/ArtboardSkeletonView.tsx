import type { ResolutionOption } from '../../lib/studio-logic';

interface ArtboardSkeletonViewProps {
  selectedResolutionSpecs: ResolutionOption[];
  isDirectionStage: boolean;
}

function getArtboardFrameClass(aspectRatio: string): string {
  switch (aspectRatio) {
    case '9:16':
      return 'aspect-[9/16] w-[196px] sm:w-[220px]';
    case '3:4':
      return 'aspect-[3/4] w-[224px] sm:w-[252px]';
    case '16:9':
      return 'aspect-[16/9] w-full max-w-[380px]';
    case '1:1':
    default:
      return 'aspect-square w-[236px] sm:w-[264px]';
  }
}

export function ArtboardSkeletonView({
  selectedResolutionSpecs,
  isDirectionStage,
}: ArtboardSkeletonViewProps) {
  const specs =
    selectedResolutionSpecs.length > 0
      ? selectedResolutionSpecs.slice(0, 3)
      : [
          {
            id: 'default-preview',
            platformName: 'Instagram',
            label: 'Story',
            aspectRatio: '9:16' as const,
            width: 1080,
            height: 1920,
          },
        ];

  return (
    <div
      data-testid="invitation-artboard-preview"
      className="flex min-h-full flex-col items-center justify-center"
    >
      <div className="flex w-full max-w-2xl flex-wrap items-end justify-center gap-8">
        {specs.map((spec, index) => (
          <div key={spec.id} className="flex flex-col items-center gap-3">
            <div
              className={`relative flex flex-col justify-between rounded-[14px] border border-[var(--border)] bg-[var(--surface)] p-5 transition-colors duration-300 ${getArtboardFrameClass(
                spec.aspectRatio,
              )} ${index > 0 ? 'opacity-75' : ''}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="tabular-nums text-[12px] text-[var(--text-2)]">
                  {spec.aspectRatio}
                </span>
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full transition-colors duration-300 ${
                    isDirectionStage ? 'bg-[var(--accent)]' : 'bg-[var(--surface-2)]'
                  }`}
                />
              </div>

              <div className="my-auto space-y-3 py-4">
                <div
                  aria-hidden="true"
                  className={`h-px w-8 transition-colors duration-300 ${
                    isDirectionStage ? 'bg-[var(--accent)]/60' : 'bg-[var(--border)]'
                  }`}
                />
                <div className="space-y-2">
                  <div className="h-2.5 w-4/5 rounded-sm bg-[var(--surface-2)]" />
                  <div className="h-2.5 w-3/5 rounded-sm bg-[var(--surface-2)]/75" />
                </div>
                <div className="space-y-1.5 pt-2">
                  <div className="h-1.5 w-1/2 rounded-sm bg-[var(--surface-2)]/60" />
                  <div className="h-1.5 w-2/5 rounded-sm bg-[var(--surface-2)]/45" />
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-[var(--border)] pt-3">
                <div className="flex items-center gap-1.5" aria-hidden="true">
                  <span
                    className={`h-2.5 w-2.5 rounded-xs border border-[var(--border)] ${
                      isDirectionStage ? 'bg-[var(--accent)]/40' : 'bg-[var(--bg)]'
                    }`}
                  />
                  <span className="h-2.5 w-2.5 rounded-xs border border-[var(--border)] bg-[var(--bg)]" />
                  <span className="h-2.5 w-2.5 rounded-xs border border-[var(--border)] bg-[var(--bg)]" />
                </div>
                <span className="tabular-nums text-[12px] text-[var(--text-2)]">
                  {spec.width}×{spec.height}
                </span>
              </div>
            </div>

            <p className="text-[13px] text-[var(--text-2)]">
              {spec.platformName} {spec.label}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}
