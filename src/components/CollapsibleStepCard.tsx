import { useEffect, useState } from 'react';
import { AlertCircle, Check, ChevronDown } from 'lucide-react';
import type { StepProgressEntry } from '../lib/conversation-types';

interface CollapsibleStepCardProps {
  step: StepProgressEntry;
}

export function CollapsibleStepCard({ step }: CollapsibleStepCardProps) {
  const [expanded, setExpanded] = useState(
    Boolean(step.defaultExpanded || step.status === 'error'),
  );

  useEffect(() => {
    if (step.status === 'error') {
      setExpanded(true);
    }
  }, [step.status]);

  const hasBody = step.details.length > 0 || Boolean(step.swatches && step.swatches.length > 0);

  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] transition-colors duration-150">
      <button
        type="button"
        disabled={!hasBody}
        aria-expanded={hasBody ? expanded : undefined}
        onClick={() => hasBody && setExpanded((prev) => !prev)}
        className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] disabled:cursor-default"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          {step.status === 'running' ? (
            <span
              aria-hidden="true"
              className="h-2 w-2 shrink-0 rounded-full bg-[var(--accent)]"
            />
          ) : step.status === 'error' ? (
            <AlertCircle
              className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]"
              aria-hidden="true"
            />
          ) : (
            <Check className="h-3.5 w-3.5 shrink-0 text-[var(--text-2)]" aria-hidden="true" />
          )}

          <span className="block truncate text-xs font-medium text-[var(--text)]">
            {step.title}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {step.summary && (
            <span className="hidden text-xs text-[var(--text-2)] sm:inline">{step.summary}</span>
          )}
          {hasBody && (
            <ChevronDown
              className={`h-3.5 w-3.5 text-[var(--text-2)] transition-transform duration-150 ${
                expanded ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          )}
        </div>
      </button>

      {hasBody && expanded && (
        <div className="space-y-2.5 border-t border-[var(--border)] px-3.5 py-3 text-xs">
          {step.summary && (
            <p className="text-xs text-[var(--text-2)] sm:hidden">{step.summary}</p>
          )}

          {step.swatches && step.swatches.length > 0 && (
            <div className="flex flex-wrap items-center gap-3">
              {step.swatches.map((hex) => (
                <div key={hex} className="inline-flex items-center gap-1.5">
                  <span
                    className="h-3.5 w-3.5 rounded-xs border border-[var(--border)]"
                    style={{ backgroundColor: hex }}
                    aria-hidden="true"
                  />
                  <span className="font-dev-mono">{hex}</span>
                </div>
              ))}
            </div>
          )}

          {step.details.length > 0 && (
            <dl className="space-y-1.5">
              {step.details.map((item, idx) => (
                <div
                  key={`${item.label}-${idx}`}
                  className="grid grid-cols-1 gap-0.5 sm:grid-cols-12 sm:gap-2"
                >
                  <dt className="font-medium text-[var(--text-2)] sm:col-span-4">{item.label}</dt>
                  <dd className="leading-relaxed text-[var(--text)] sm:col-span-8">{item.value}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      )}
    </div>
  );
}
