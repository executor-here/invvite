import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import {
  AlertCircle,
  ArrowRight,
  ArrowUp,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  SkipForward,
} from 'lucide-react';
import type { RetryableFailure } from '../hooks/useInvitationStudio';
import { isDevFlagEnabled } from '../lib/ascii-field';
import type { ConversationEntry, StepProgressEntry } from '../lib/conversation-types';
import {
  formatDimensionLabel,
  type DraftingProgressState,
} from '../lib/drafting-progress';
import type { ClarificationQuestion, PlatformId } from '../lib/studio-logic';
import { CollapsibleStepCard } from './CollapsibleStepCard';
import { DraftingProgress } from './DraftingProgress';
import { FormatPopover } from './FormatPopover';

interface ConversationPaneProps {
  entries: ConversationEntry[];
  draftingProgress: DraftingProgressState;
  questions: ClarificationQuestion[];
  onAnswerChange: (questionId: string, answer: string) => void;
  onToggleSkip: (questionId: string) => void;
  onSubmitClarifications: () => void;
  submittingClarifications: boolean;
  retryableFailure: RetryableFailure | null;
  onRetryFailedStep: () => void;
  canChat: boolean;
  chatSending: boolean;
  revising: boolean;
  revisionError: string | null;
  onSendChatMessage: (message: string) => Promise<void>;
  isHistoricalView: boolean;
  onNewInvitation: () => void;
  onReusePrompt: () => void;
  selectedPlatforms: PlatformId[];
  selectedResolutions: string[];
  onTogglePlatform: (platformId: PlatformId) => void;
  onToggleResolution: (resolutionId: string) => void;
  moodboardBusy: boolean;
}

export function ConversationPane({
  entries,
  draftingProgress,
  questions,
  onAnswerChange,
  onToggleSkip,
  onSubmitClarifications,
  submittingClarifications,
  retryableFailure,
  onRetryFailedStep,
  canChat,
  chatSending,
  revising,
  revisionError,
  onSendChatMessage,
  isHistoricalView,
  onNewInvitation,
  onReusePrompt,
  selectedPlatforms,
  selectedResolutions,
  onTogglePlatform,
  onToggleResolution,
  moodboardBusy,
}: ConversationPaneProps) {
  const [replyText, setReplyText] = useState('');
  const [replyValidationError, setReplyValidationError] = useState<string | null>(null);
  const bottomAnchorRef = useRef<HTMLDivElement | null>(null);
  const replyTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const devMode = useMemo(() => isDevFlagEnabled(), []);

  const stepEntries = useMemo(
    () => entries.filter((entry): entry is StepProgressEntry => entry.kind === 'step'),
    [entries],
  );

  const visibleEntries = useMemo(
    () => entries.filter((entry) => entry.kind !== 'step'),
    [entries],
  );

  const firstUserEntryId = useMemo(
    () => visibleEntries.find((entry) => entry.kind === 'user')?.id ?? null,
    [visibleEntries],
  );

  const dedupedQuestions = useMemo(() => {
    const seen = new Set<string>();
    return questions.filter((q) => {
      const key = formatDimensionLabel(q.dimension).toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [questions]);

  useEffect(() => {
    bottomAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [visibleEntries.length, draftingProgress.activeStage, chatSending]);

  useLayoutEffect(() => {
    const el = replyTextareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(200, Math.max(52, el.scrollHeight));
    el.style.height = `${nextHeight}px`;
    el.style.overflowY = el.scrollHeight > 200 ? 'auto' : 'hidden';
  }, [replyText]);

  const submitReply = async () => {
    const trimmed = replyText.trim();
    if (!trimmed) {
      setReplyValidationError('Type a question, revision note, or new invitation request.');
      return;
    }
    setReplyValidationError(null);
    setReplyText('');
    await onSendChatMessage(trimmed);
  };

  const handleFormSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canChat || revising || chatSending) return;
    await submitReply();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (canChat && !revising && !chatSending && replyText.trim().length > 0) {
        void submitReply();
      }
    }
  };

  const replySendDisabled = !canChat || revising || chatSending || replyText.trim().length === 0;

  return (
    <section
      aria-label="Invitation conversation"
      className="flex h-full min-h-0 flex-col bg-[var(--bg)]"
    >
      <div className="flex-1 space-y-6 overflow-y-auto px-4 py-6 sm:px-6">
        {visibleEntries.map((entry) => {
          if (entry.kind === 'user') {
            const isInitialBrief = entry.id === firstUserEntryId;
            return (
              <div key={entry.id} className="space-y-5">
                <div className="flex flex-col items-end">
                  <div className="max-w-[88%] rounded-[18px] bg-[var(--surface)] px-4 py-3 text-[15px] leading-relaxed text-[var(--text)]">
                    <p className="whitespace-pre-line">{entry.text}</p>
                  </div>
                </div>

                {isInitialBrief && !isHistoricalView && (
                  <DraftingProgress progress={draftingProgress} />
                )}
              </div>
            );
          }

          if (entry.kind === 'clarification') {
            const answeredCount = dedupedQuestions.filter(
              (q) => !q.skipped && q.answer.trim(),
            ).length;
            const skippedCount = dedupedQuestions.filter((q) => q.skipped).length;

            if (entry.submitted) {
              return (
                <div
                  key={entry.id}
                  className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-3 text-[13px] text-[var(--text-2)]"
                >
                  <span>{answeredCount > 0 ? 'Details added' : 'Using studio defaults'}</span>
                  {answeredCount > 0 && (
                    <span className="tabular-nums text-[13px] text-[var(--text-2)]">
                      {answeredCount} answered
                      {skippedCount > 0 ? ` · ${skippedCount} skipped` : ''}
                    </span>
                  )}
                </div>
              );
            }

            return (
              <div
                key={entry.id}
                className="rounded-[18px] bg-[var(--surface)] p-5"
              >
                <div className="flex items-baseline justify-between gap-3">
                  <h2 className="font-display text-[20px] font-normal tracking-[-0.02em] text-[var(--text)]">
                    A few quick details
                  </h2>
                  <span className="tabular-nums text-[13px] text-[var(--text-2)]">
                    {dedupedQuestions.length}{' '}
                    {dedupedQuestions.length === 1 ? 'question' : 'questions'}
                  </span>
                </div>
                <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-2)]">
                  Answer what matters, or skip to let Invvite choose.
                </p>

                <div className="mt-4 divide-y divide-[var(--border)] border-t border-[var(--border)]">
                  {dedupedQuestions.map((q) => {
                    const humanLabel = formatDimensionLabel(q.dimension);
                    return (
                      <div key={q.id} className="py-3.5 first:pt-3.5 last:pb-1">
                        <div className="flex items-start justify-between gap-3">
                          <div className="space-y-1">
                            <span className="block text-[13px] text-[var(--text-2)]">
                              {humanLabel}
                              {q.skipped ? ' · Skipped' : ''}
                            </span>
                            <label
                              htmlFor={`inline-clarify-${q.id}`}
                              className={`block text-[14px] font-normal leading-snug ${
                                q.skipped
                                  ? 'text-[var(--text-3)] line-through'
                                  : 'text-[var(--text)]'
                              }`}
                            >
                              {q.question}
                            </label>
                          </div>
                          <button
                            type="button"
                            onClick={() => onToggleSkip(q.id)}
                            aria-pressed={q.skipped}
                            className={`inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-[10px] px-2.5 text-[13px] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                              q.skipped
                                ? 'bg-[var(--surface-2)] text-[var(--text)]'
                                : 'text-[var(--text-2)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]'
                            }`}
                          >
                            {q.skipped ? (
                              <>
                                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                                Undo
                              </>
                            ) : (
                              <>
                                <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                                Skip
                              </>
                            )}
                          </button>
                        </div>

                        {!q.skipped && (
                          <input
                            id={`inline-clarify-${q.id}`}
                            type="text"
                            value={q.answer}
                            onChange={(e) => onAnswerChange(q.id, e.target.value)}
                            placeholder={q.placeholder || 'Type your answer...'}
                            className="mt-2.5 w-full rounded-[10px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[14px] text-[var(--text)] placeholder:text-[var(--text-3)] transition-colors duration-150 focus:border-[var(--border-focus)] focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-3.5">
                  <span className="tabular-nums text-[13px] text-[var(--text-2)]">
                    {answeredCount} answered · {skippedCount} skipped
                  </span>
                  <button
                    type="button"
                    disabled={submittingClarifications}
                    onClick={onSubmitClarifications}
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] bg-[var(--accent)] px-4 text-[14px] font-medium text-[var(--accent-fg)] transition-colors duration-150 hover:bg-[var(--accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] disabled:opacity-50"
                  >
                    <span>Continue to moodboard</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          }

          return (
            <div key={entry.id} className="space-y-2">
              <p className="max-w-prose whitespace-pre-line text-[15px] leading-relaxed text-[var(--text)]">
                {entry.text}
              </p>
              {entry.subtitle && (
                <p className="text-[13px] leading-relaxed text-[var(--text-2)]">{entry.subtitle}</p>
              )}
            </div>
          );
        })}

        {chatSending && (
          <div
            aria-live="polite"
            className="flex items-center gap-2 text-[13px] text-[var(--text-2)]"
          >
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--text)]" aria-hidden="true" />
            <span>Thinking...</span>
          </div>
        )}

        {retryableFailure && (
          <div
            role="alert"
            data-testid="inline-step-retry"
            className="space-y-3 rounded-[18px] border border-[var(--border)] bg-[var(--surface)] p-4"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]"
                aria-hidden="true"
              />
              <div className="space-y-1">
                <p className="text-[14px] font-medium text-[var(--text)]">
                  {retryableFailure.stage === 'clarify'
                    ? "Couldn't evaluate your brief"
                    : "Couldn't generate the visual direction"}
                </p>
                <p className="text-[13px] leading-relaxed text-[var(--text-2)]">
                  {retryableFailure.message}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={onRetryFailedStep}
                className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-[var(--accent)] px-3.5 text-[13px] font-medium text-[var(--accent-fg)] transition-colors duration-150 hover:bg-[var(--accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Try again
              </button>
              <button
                type="button"
                onClick={onNewInvitation}
                className="inline-flex h-9 items-center rounded-[10px] px-3 text-[13px] text-[var(--text-2)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
              >
                Start over
              </button>
            </div>
          </div>
        )}

        {devMode && stepEntries.length > 0 && (
          <details
            data-testid="dev-pipeline-trace"
            className="border-t border-[var(--border)] pt-4"
          >
            <summary className="font-dev-mono select-none list-none hover:text-[var(--text)]">
              DEV · PIPELINE TRACE ({stepEntries.length})
            </summary>
            <div className="mt-3 space-y-2">
              {stepEntries.map((step) => (
                <CollapsibleStepCard key={step.id} step={step} />
              ))}
            </div>
          </details>
        )}

        <div ref={bottomAnchorRef} />
      </div>

      <div className="shrink-0 space-y-2 bg-[var(--bg)] px-4 pb-4 pt-2 sm:px-6 sm:pb-5">
        {isHistoricalView && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[13px]">
            <span className="text-[var(--text-2)]">Saved project · edits update in place</span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={onReusePrompt}
                className="h-8 whitespace-nowrap rounded-[8px] px-2.5 text-[13px] text-[var(--text-2)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
              >
                Use as starting brief
              </button>
              <button
                type="button"
                onClick={onNewInvitation}
                className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-[8px] bg-[var(--surface)] px-2.5 text-[13px] text-[var(--text)] transition-colors duration-150 hover:bg-[var(--surface-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                New
              </button>
            </div>
          </div>
        )}

        <form noValidate onSubmit={handleFormSubmit} className="space-y-2">
          {(replyValidationError || revisionError) && (
            <div
              id="chat-reply-error"
              role="alert"
              className="flex items-start gap-2 rounded-[14px] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-[13px] text-[var(--text)]"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]"
                aria-hidden="true"
              />
              <span>{replyValidationError || revisionError}</span>
            </div>
          )}

          <div className="composer-shell rounded-[24px] px-4 pt-3.5 pb-3">
            <label htmlFor="conversation-reply-input" className="sr-only">
              Message Invvite
            </label>
            <textarea
              ref={replyTextareaRef}
              id="conversation-reply-input"
              rows={2}
              disabled={!canChat}
              value={replyText}
              aria-invalid={Boolean(replyValidationError)}
              aria-describedby={
                replyValidationError || revisionError ? 'chat-reply-error' : undefined
              }
              onKeyDown={handleKeyDown}
              onChange={(e) => {
                setReplyText(e.target.value);
                if (replyValidationError) setReplyValidationError(null);
              }}
              placeholder={
                canChat
                  ? 'Ask a question, tweak the design, or request another invitation...'
                  : 'Finishing the current step...'
              }
              className="min-h-[52px] max-h-[200px] w-full resize-none bg-transparent text-[15px] leading-relaxed text-[var(--text)] placeholder:text-[var(--text-3)] focus:outline-none disabled:opacity-60"
            />

            <div className="mt-1.5 flex items-center justify-between gap-2">
              <FormatPopover
                selectedPlatforms={selectedPlatforms}
                selectedResolutions={selectedResolutions}
                onTogglePlatform={onTogglePlatform}
                onToggleResolution={onToggleResolution}
                placement="up"
                disabled={revising || moodboardBusy}
              />

              <button
                type="submit"
                disabled={replySendDisabled}
                aria-label="Send message"
                className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                  replySendDisabled
                    ? 'cursor-not-allowed bg-[var(--surface-2)] text-[var(--text-3)]'
                    : 'bg-[var(--accent)] text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]'
                }`}
              >
                {chatSending ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <ArrowUp className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>
        </form>
      </div>
    </section>
  );
}
