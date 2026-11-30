import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { formatPickerSummaryLabel } from '../lib/format-picker';
import { PLATFORMS, type PlatformId } from '../lib/studio-logic';

interface FormatPopoverProps {
  selectedPlatforms: PlatformId[];
  selectedResolutions: string[];
  onTogglePlatform: (platformId: PlatformId) => void;
  onToggleResolution: (resolutionId: string) => void;
  placement?: 'up' | 'down';
  disabled?: boolean;
}

const PLATFORM_SHORT_LABELS: Record<PlatformId, string> = {
  instagram: 'Instagram',
  whatsapp: 'WhatsApp',
  linkedin: 'LinkedIn',
  eventbrite: 'Luma',
};

function AspectFrameIcon({
  aspectRatio,
  active,
}: {
  aspectRatio: string;
  active: boolean;
}) {
  let rectProps = { x: 4, y: 4, width: 10, height: 10 };
  if (aspectRatio === '9:16') {
    rectProps = { x: 5.5, y: 1.5, width: 7, height: 15 };
  } else if (aspectRatio === '3:4' || aspectRatio === '4:5') {
    rectProps = { x: 4.5, y: 2.5, width: 9, height: 13 };
  } else if (aspectRatio === '16:9') {
    rectProps = { x: 1.5, y: 5, width: 15, height: 8 };
  }

  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 18 18"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 transition-colors duration-150 ${
        active ? 'text-[var(--text)]' : 'text-[var(--text-3)]'
      }`}
    >
      <rect
        x={rectProps.x}
        y={rectProps.y}
        width={rectProps.width}
        height={rectProps.height}
        rx="1.5"
        stroke="currentColor"
        strokeWidth="1.25"
      />
    </svg>
  );
}

export function FormatPopover({
  selectedPlatforms,
  selectedResolutions,
  onTogglePlatform,
  onToggleResolution,
  placement = 'down',
  disabled = false,
}: FormatPopoverProps) {
  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<PlatformId>(selectedPlatforms[0] ?? 'instagram');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const activePlatform = useMemo(
    () => PLATFORMS.find((p) => p.id === activeTab) ?? PLATFORMS[0],
    [activeTab],
  );

  const summaryLabel = useMemo(
    () => formatPickerSummaryLabel(selectedResolutions),
    [selectedResolutions],
  );

  const handleToggleOpen = () => {
    setOpen((prev) => {
      const next = !prev;
      if (next && selectedPlatforms.length > 0 && !selectedPlatforms.includes(activeTab)) {
        setActiveTab(selectedPlatforms[0]);
      }
      return next;
    });
  };

  useEffect(() => {
    if (!open) return;

    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }

      if (e.key === 'Tab' && popoverRef.current) {
        const focusables = Array.from(
          popoverRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };

    document.addEventListener('keydown', handleGlobalKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleGlobalKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [open]);

  const handleTabKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const delta = e.key === 'ArrowRight' ? 1 : -1;
      const nextIndex = (index + delta + PLATFORMS.length) % PLATFORMS.length;
      const nextPlatform = PLATFORMS[nextIndex];
      setActiveTab(nextPlatform.id);
      tabRefs.current[nextIndex]?.focus();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      itemRefs.current[0]?.focus();
    }
  };

  const handleMenuItemKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    const count = activePlatform.resolutions.length;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      itemRefs.current[(index + 1) % count]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (index === 0) {
        const activeTabIndex = PLATFORMS.findIndex((p) => p.id === activePlatform.id);
        tabRefs.current[Math.max(0, activeTabIndex)]?.focus();
      } else {
        itemRefs.current[(index - 1 + count) % count]?.focus();
      }
    } else if (e.key === 'Home') {
      e.preventDefault();
      itemRefs.current[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      itemRefs.current[count - 1]?.focus();
    }
  };

  const activePlatformSelectedCount = activePlatform.resolutions.filter((res) =>
    selectedResolutions.includes(res.id),
  ).length;

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={handleToggleOpen}
        className={`inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-[10px] px-2.5 text-[13px] font-normal transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] disabled:opacity-50 ${
          open
            ? 'bg-[var(--surface-2)] text-[var(--text)]'
            : 'bg-transparent text-[var(--text-2)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]'
        }`}
      >
        <span className="tabular-nums">{summaryLabel}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[var(--text-2)] transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          ref={popoverRef}
          role="dialog"
          aria-label="Invitation formats"
          className={`absolute left-0 z-50 w-[min(368px,calc(100vw-2rem))] rounded-[14px] border border-[var(--border)] bg-[var(--surface)] p-2 text-[var(--text)] shadow-[0_12px_36px_rgba(0,0,0,0.52)] ${
            placement === 'up' ? 'bottom-full mb-2' : 'top-full mt-2'
          }`}
        >
          <div
            role="tablist"
            aria-label="Platforms"
            className="flex items-center gap-1 rounded-[10px] bg-[var(--sidebar)] p-1"
          >
            {PLATFORMS.map((platform, idx) => {
              const isCurrentTab = platform.id === activePlatform.id;
              const selectedCount = platform.resolutions.filter((res) =>
                selectedResolutions.includes(res.id),
              ).length;
              return (
                <button
                  key={platform.id}
                  ref={(el) => {
                    tabRefs.current[idx] = el;
                  }}
                  type="button"
                  role="tab"
                  aria-selected={isCurrentTab}
                  onClick={() => setActiveTab(platform.id)}
                  onKeyDown={(e) => handleTabKeyDown(e, idx)}
                  className={`relative inline-flex h-8 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] px-2 text-[13px] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                    isCurrentTab
                      ? 'bg-[var(--surface-2)] font-medium text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                >
                  <span>{PLATFORM_SHORT_LABELS[platform.id]}</span>
                  {selectedCount > 0 && (
                    <span
                      aria-label={`${selectedCount} selected`}
                      className="tabular-nums text-[11px] text-[var(--text-2)]"
                    >
                      {selectedCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div
            role="menu"
            aria-label={`${activePlatform.name} formats`}
            className="mt-1.5 space-y-0.5"
          >
            {activePlatform.resolutions.map((res, idx) => {
              const checked = selectedResolutions.includes(res.id);
              return (
                <button
                  key={res.id}
                  ref={(el) => {
                    itemRefs.current[idx] = el;
                  }}
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={checked}
                  onClick={() => onToggleResolution(res.id)}
                  onKeyDown={(e) => handleMenuItemKeyDown(e, idx)}
                  className={`flex h-9 w-full items-center justify-between gap-3 rounded-[10px] px-2.5 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                    checked
                      ? 'bg-[var(--surface-2)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                      {checked && (
                        <Check className="h-3.5 w-3.5 text-[var(--text)]" aria-hidden="true" />
                      )}
                    </span>
                    <AspectFrameIcon aspectRatio={res.aspectRatio} active={checked} />
                    <span className="truncate text-[14px] font-normal text-[var(--text)]">
                      {res.label}
                    </span>
                  </span>
                  <span className="tabular-nums shrink-0 text-[13px] text-[var(--text-2)]">
                    {res.aspectRatio}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-1.5 flex items-center justify-between border-t border-[var(--border)] px-2 pt-1.5 text-[12px] text-[var(--text-2)]">
            <span className="tabular-nums">
              {selectedResolutions.length}{' '}
              {selectedResolutions.length === 1 ? 'format' : 'formats'} selected
            </span>
            <button
              type="button"
              onClick={() => onTogglePlatform(activePlatform.id)}
              className="rounded-[6px] px-2 py-1 text-[12px] text-[var(--text-2)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--accent)]"
            >
              {activePlatformSelectedCount > 0 ? `Clear ${PLATFORM_SHORT_LABELS[activePlatform.id]}` : `Add ${PLATFORM_SHORT_LABELS[activePlatform.id]}`}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
