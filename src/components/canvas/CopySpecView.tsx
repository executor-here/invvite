import { useState } from 'react';
import { BookmarkCheck, Check, Copy } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import type { RevisionEntry, SynthesisResult } from '../../lib/studio-logic';

interface CopySpecViewProps {
  synthesis: SynthesisResult;
  lockedSeed: number;
  revisions: RevisionEntry[];
  devMode: boolean;
  savedProjectId: string | null;
  savingProject: boolean;
  captionDirty: boolean;
  canSaveCaption: boolean;
  onCaptionChange: (caption: string) => void;
  onSaveProject: () => void;
}

export function CopySpecView({
  synthesis,
  lockedSeed,
  revisions,
  devMode,
  savedProjectId,
  savingProject,
  captionDirty,
  canSaveCaption,
  onCaptionChange,
  onSaveProject,
}: CopySpecViewProps) {
  const { isSignedIn } = useAuth();
  const [copiedCaption, setCopiedCaption] = useState(false);

  const handleCopyCaption = async () => {
    try {
      await navigator.clipboard.writeText(synthesis.invitationCaption);
    } catch {
      // Clipboard fallback
    }
    setCopiedCaption(true);
    window.setTimeout(() => setCopiedCaption(false), 2000);
  };

  return (
    <div className="space-y-8">
      <section aria-label="Invitation wording" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-[19px] font-normal tracking-[-0.02em] text-[var(--text)]">
              Invitation wording
            </h3>
            <p className="mt-0.5 text-[13px] text-[var(--text-2)]">
              Edit freely and paste alongside your artwork.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {isSignedIn && captionDirty && canSaveCaption && (
              <button
                type="button"
                disabled={savingProject}
                onClick={onSaveProject}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] bg-[var(--accent)] px-3 text-[13px] font-medium text-[var(--accent-fg)] transition-colors duration-150 hover:bg-[var(--accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] disabled:opacity-50"
              >
                <BookmarkCheck className="h-3.5 w-3.5" aria-hidden="true" />
                {savingProject
                  ? 'Saving...'
                  : savedProjectId
                    ? 'Save changes'
                    : 'Save project'}
              </button>
            )}
            <button
              type="button"
              onClick={handleCopyCaption}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] bg-[var(--surface)] px-3 text-[13px] text-[var(--text)] transition-colors duration-150 hover:bg-[var(--surface-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
            >
              {copiedCaption ? (
                <>
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  Copy wording
                </>
              )}
            </button>
          </div>
        </div>

        <div>
          <label htmlFor="canvas-invitation-caption" className="sr-only">
            Invitation wording
          </label>
          <textarea
            id="canvas-invitation-caption"
            rows={7}
            value={synthesis.invitationCaption}
            onChange={(e) => onCaptionChange(e.target.value)}
            className="w-full rounded-[14px] border border-[var(--border)] bg-[var(--surface)] p-4 text-[15px] leading-relaxed text-[var(--text)] transition-colors duration-150 focus:border-[var(--border-focus)] focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
          />
          <div className="mt-1.5 flex items-center justify-between text-[12px] text-[var(--text-2)]">
            <span>
              {captionDirty
                ? isSignedIn && canSaveCaption
                  ? 'Unsaved edits'
                  : 'Edited locally — ready to copy'
                : savedProjectId
                  ? 'Synced with Projects'
                  : 'Ready to paste'}
            </span>
            <span className="tabular-nums">{synthesis.invitationCaption.length} chars</span>
          </div>
        </div>
      </section>

      <section
        aria-label="On-image text"
        className="space-y-3 border-t border-[var(--border)] pt-6"
      >
        <h3 className="font-display text-[19px] font-normal tracking-[-0.02em] text-[var(--text)]">
          Text on the invitation
        </h3>
        <dl className="grid grid-cols-1 gap-5 sm:grid-cols-3">
          <div>
            <dt className="text-[13px] text-[var(--text-2)]">Headline</dt>
            <dd className="mt-1 text-[14px] font-medium text-[var(--text)]">
              {synthesis.onImageText.headline}
            </dd>
          </div>
          <div>
            <dt className="text-[13px] text-[var(--text-2)]">Date &amp; time</dt>
            <dd className="mt-1 text-[14px] font-medium text-[var(--text)]">
              {synthesis.onImageText.dateLine}
            </dd>
          </div>
          <div>
            <dt className="text-[13px] text-[var(--text-2)]">Venue</dt>
            <dd className="mt-1 text-[14px] font-medium text-[var(--text)]">
              {synthesis.onImageText.venueLine}
            </dd>
          </div>
        </dl>
      </section>

      {revisions.length > 0 && (
        <section
          aria-label="Revisions"
          className="space-y-3 border-t border-[var(--border)] pt-6"
        >
          <h3 className="font-display text-[19px] font-normal tracking-[-0.02em] text-[var(--text)]">
            Revisions
          </h3>
          <ul className="divide-y divide-[var(--border)]">
            {revisions.map((rev) => (
              <li
                key={`${rev.revisionNumber}-${rev.seed}`}
                className="flex flex-wrap items-baseline justify-between gap-2 py-2.5"
              >
                <span className="text-[14px] text-[var(--text)]">{rev.feedback}</span>
                <span className="tabular-nums text-[13px] text-[var(--text-2)]">
                  Rev {rev.revisionNumber}
                  {devMode ? ` · Seed ${rev.seed}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {devMode && (
        <section
          aria-label="Developer visual prompt"
          className="space-y-2 border-t border-[var(--border)] pt-6"
        >
          <p className="font-dev-mono">DEV · VISUAL PROMPT · SEED {lockedSeed}</p>
          <p className="text-[13px] leading-relaxed text-[var(--text-2)]">
            {synthesis.deSlopedPrompt}
          </p>
        </section>
      )}
    </div>
  );
}
