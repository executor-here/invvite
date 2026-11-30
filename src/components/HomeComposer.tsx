import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { AlertCircle, ArrowUp, Loader2 } from 'lucide-react';
import { isDevFlagEnabled } from '../lib/ascii-field';
import { AsciiOcean } from '../lib/ascii-sharks/react';
import type { SharkSpec } from '../lib/ascii-sharks/world';
import {
  DEV_STARTER_BRIEFS,
  ROTATING_SAMPLE_PROMPTS,
} from '../lib/conversation-types';
import type { BriefValidationResult, PlatformId } from '../lib/studio-logic';
import { FormatPopover } from './FormatPopover';

interface HomeComposerProps {
  greeting: string;
  rawPrompt: string;
  onChangePrompt: (value: string) => void;
  selectedPlatforms: PlatformId[];
  selectedResolutions: string[];
  onTogglePlatform: (platformId: PlatformId) => void;
  onToggleResolution: (resolutionId: string) => void;
  onSelectPlatform?: (platformId: PlatformId) => void;
  validation: BriefValidationResult | null;
  submitting: boolean;
  errorMessage: string | null;
  onSubmit: () => void;
}

const AMBIENT_SHARKS: SharkSpec[] = [
  { kind: 'classic', size: 1.05 },
  { kind: 'hammerhead', size: 0.92 },
  { kind: 'mako', size: 0.78 },
];

const OCEAN_OPTIONS = {
  theme: 'dark' as const,
  clearCentre: true,
  pointer: true,
  fish: 135,
};

export function HomeComposer({
  greeting,
  rawPrompt,
  onChangePrompt,
  selectedPlatforms,
  selectedResolutions,
  onTogglePlatform,
  onToggleResolution,
  validation,
  submitting,
  errorMessage,
  onSubmit,
}: HomeComposerProps) {
  const [placeholderIndex, setPlaceholderIndex] = useState(0);
  const [focused, setFocused] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const devMode = useMemo(() => isDevFlagEnabled(), []);

  useEffect(() => {
    if (focused || rawPrompt.length > 0) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const timer = window.setInterval(() => {
      setPlaceholderIndex((prev) => (prev + 1) % ROTATING_SAMPLE_PROMPTS.length);
    }, 3600);

    return () => window.clearInterval(timer);
  }, [focused, rawPrompt.length]);

  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(280, Math.max(72, el.scrollHeight));
    el.style.height = `${nextHeight}px`;
    el.style.overflowY = el.scrollHeight > 280 ? 'auto' : 'hidden';
  }, [rawPrompt]);

  const isEmpty = rawPrompt.trim().length === 0;

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!submitting && !isEmpty) {
      onSubmit();
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!submitting && !isEmpty) {
        onSubmit();
      }
    }
  };

  const handleSelectStarter = (prompt: string) => {
    onChangePrompt(prompt);
    window.requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(prompt.length, prompt.length);
    });
  };

  const activeValidationMessage =
    validation?.promptError || validation?.platformError || validation?.resolutionError || null;

  return (
    <div className="relative flex min-h-full flex-col items-center justify-center bg-[var(--bg)] px-4 pt-6 pb-[14vh] sm:px-8">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
        <AsciiOcean
          sharks={AMBIENT_SHARKS}
          options={OCEAN_OPTIONS}
          className="h-full w-full"
        />
      </div>

      <div className="relative z-10 w-full max-w-[720px] space-y-6">
        <div className="relative mx-auto w-fit px-6 py-2">
          <div
            aria-hidden="true"
            className="hero-headline-scrim pointer-events-none absolute -inset-x-10 -inset-y-6 -z-10"
          />
          <h1 className="font-display headline-balance text-center text-[32px] font-normal leading-[1.15] tracking-[-0.02em] text-[var(--text)] sm:text-[40px]">
            {greeting}
          </h1>
        </div>

        <form noValidate onSubmit={handleFormSubmit} className="space-y-3">
          <div className="composer-shell rounded-[24px] px-4 pt-4 pb-3 sm:px-5 sm:pt-4 sm:pb-3.5">
            <label htmlFor="home-event-prompt" className="sr-only">
              Describe your event
            </label>

            <textarea
              ref={textareaRef}
              id="home-event-prompt"
              rows={2}
              value={rawPrompt}
              placeholder={ROTATING_SAMPLE_PROMPTS[placeholderIndex]}
              aria-invalid={Boolean(validation?.promptError)}
              aria-describedby={activeValidationMessage ? 'home-composer-error' : undefined}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              onKeyDown={handleKeyDown}
              onChange={(e) => onChangePrompt(e.target.value)}
              className="min-h-[72px] max-h-[280px] w-full resize-none bg-transparent text-[16px] leading-relaxed text-[var(--text)] placeholder:text-[var(--text-3)] focus:outline-none"
            />

            <div className="mt-2 flex items-center justify-between gap-2">
              <FormatPopover
                selectedPlatforms={selectedPlatforms}
                selectedResolutions={selectedResolutions}
                onTogglePlatform={onTogglePlatform}
                onToggleResolution={onToggleResolution}
                placement="down"
                disabled={submitting}
              />

              <button
                type="submit"
                disabled={submitting || isEmpty}
                aria-label="Create invitation"
                className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                  submitting || isEmpty
                    ? 'cursor-not-allowed bg-[var(--surface-2)] text-[var(--text-3)]'
                    : 'bg-[var(--accent)] text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]'
                }`}
              >
                {submitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <ArrowUp className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          {(activeValidationMessage || errorMessage) && (
            <div
              id="home-composer-error"
              role="alert"
              className="flex items-start gap-2 rounded-[14px] border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-[13px] text-[var(--text)]"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]"
                aria-hidden="true"
              />
              <span>{activeValidationMessage || errorMessage}</span>
            </div>
          )}
        </form>

        {devMode && (
          <div
            role="group"
            aria-label="Development test briefs"
            className="flex flex-wrap items-center justify-center gap-2 pt-2"
          >
            <span className="font-dev-mono">DEV</span>
            {DEV_STARTER_BRIEFS.map((sample) => (
              <button
                key={sample.id}
                type="button"
                onClick={() => handleSelectStarter(sample.prompt)}
                className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-left transition-colors duration-150 hover:bg-[var(--surface-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
              >
                <span className="text-[13px] text-[var(--text)]">{sample.label}</span>
                <span className="font-dev-mono">{sample.note}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
