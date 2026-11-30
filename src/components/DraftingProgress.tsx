import { AlertCircle, Check, Loader2 } from 'lucide-react';
import type { DraftingProgressState } from '../lib/drafting-progress';

interface DraftingProgressProps {
  progress: DraftingProgressState;
}

export function DraftingProgress({ progress }: DraftingProgressProps) {
  return (
    <div
      aria-live="polite"
      data-testid="drafting-progress"
      className="border-y border-[var(--border)] py-3.5"
    >
      <ol
        aria-label="Invitation drafting progress"
        className="flex flex-wrap items-center gap-x-4 gap-y-2"
      >
        {progress.steps.map((step) => {
          const isCompleted = step.state === 'completed';
          const isActive = step.state === 'active';
          const isError = step.state === 'error';
          const showSpinner = isActive && progress.isBusy;

          return (
            <li
              key={step.id}
              aria-current={isActive ? 'step' : undefined}
              className="inline-flex items-center gap-1.5"
            >
              {isCompleted ? (
                <Check
                  className="h-3.5 w-3.5 shrink-0 text-[var(--text-2)]"
                  aria-hidden="true"
                />
              ) : showSpinner ? (
                <Loader2
                  data-activity-spinner="true"
                  className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--accent)]"
                  aria-hidden="true"
                />
              ) : isError ? (
                <AlertCircle
                  className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]"
                  aria-hidden="true"
                />
              ) : isActive ? (
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]"
                />
              ) : (
                <span className="tabular-nums text-[12px] text-[var(--text-3)]">
                  {step.number}
                </span>
              )}

              <span
                className={`text-[13px] transition-colors duration-150 ${
                  isActive || isError
                    ? 'font-medium text-[var(--text)]'
                    : isCompleted
                      ? 'text-[var(--text-2)]'
                      : 'text-[var(--text-3)]'
                }`}
              >
                {step.label}
              </span>
            </li>
          );
        })}
      </ol>

      <p className="mt-2.5 text-[14px] leading-relaxed text-[var(--text-2)]">
        {progress.statusSentence}
      </p>
    </div>
  );
}
