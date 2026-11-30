import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FileText,
  LogIn,
  LogOut,
  PanelLeftClose,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { isDevFlagEnabled } from '../lib/ascii-field';
import { getFirstName } from '../lib/format-picker';
import type { StudioProjectSummary } from '../lib/studio-logic';

interface ChatSidebarProps {
  savedProjects: StudioProjectSummary[];
  loadingSaved: boolean;
  activeChatKey: string;
  specOpen: boolean;
  desktopOpen: boolean;
  mobileOpen: boolean;
  onCloseDesktop: () => void;
  onCloseMobile: () => void;
  onNewInvitation: () => void;
  onSelectProject: (project: StudioProjectSummary) => void | Promise<void>;
  onDeleteProject: (projectId: string) => Promise<void>;
  onOpenSpec: () => void;
}

export function ChatSidebar({
  savedProjects,
  loadingSaved,
  activeChatKey,
  specOpen,
  desktopOpen,
  mobileOpen,
  onCloseDesktop,
  onCloseMobile,
  onNewInvitation,
  onSelectProject,
  onDeleteProject,
  onOpenSpec,
}: ChatSidebarProps) {
  const { user, isSignedIn, loading: authLoading, signInWithGoogle, logOut } = useAuth();
  const devMode = useMemo(() => isDevFlagEnabled(), []);
  const [projectsExpanded, setProjectsExpanded] = useState(true);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<number | null>(null);
  const userMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (confirmingDeleteId === null) return;
    const timer = window.setTimeout(() => setConfirmingDeleteId(null), 4000);
    return () => window.clearTimeout(timer);
  }, [confirmingDeleteId]);

  useEffect(() => {
    if (!userMenuOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setUserMenuOpen(false);
      }
    };
    const handlePointerDown = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [userMenuOpen]);

  const isNewActive = !specOpen && activeChatKey === 'new';
  const firstName = isSignedIn && user ? getFirstName(user.displayName, user.email) : '';

  const renderSidebarContent = (isMobile: boolean) => (
    <div className="flex h-full flex-col bg-[var(--sidebar)] text-[var(--text)]">
      <div className="flex h-14 shrink-0 items-center justify-between px-4">
        <button
          type="button"
          onClick={() => {
            onNewInvitation();
            if (isMobile) onCloseMobile();
          }}
          className="font-display whitespace-nowrap text-[20px] font-normal tracking-[-0.02em] text-[var(--text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
        >
          Invvite
        </button>
        <button
          type="button"
          aria-label={isMobile ? 'Close sidebar' : 'Collapse sidebar'}
          onClick={isMobile ? onCloseMobile : onCloseDesktop}
          className="inline-flex h-8 w-8 items-center justify-center rounded-[10px] text-[var(--text-2)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
        >
          {isMobile ? (
            <X className="h-4 w-4" aria-hidden="true" />
          ) : (
            <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>

      <div className="px-2.5 pb-2">
        <button
          type="button"
          onClick={() => {
            onNewInvitation();
            if (isMobile) onCloseMobile();
          }}
          className={`flex h-9 w-full items-center gap-2.5 whitespace-nowrap rounded-[10px] px-2.5 text-[14px] font-normal text-[var(--text)] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
            isNewActive ? 'bg-[var(--surface-2)]' : 'hover:bg-[var(--surface-2)]'
          }`}
        >
          <Plus className="h-4 w-4 shrink-0 text-[var(--text-2)]" aria-hidden="true" />
          <span>New invitation</span>
        </button>
      </div>

      <nav
        aria-label="Project conversations"
        className="flex-1 space-y-5 overflow-y-auto px-2.5 py-2"
      >
        <section className="space-y-1">
          <button
            type="button"
            aria-expanded={projectsExpanded}
            onClick={() => setProjectsExpanded((prev) => !prev)}
            className="flex h-7 w-full items-center gap-1 rounded-[8px] px-2 text-left text-[13px] font-normal text-[var(--text-2)] transition-colors duration-150 hover:text-[var(--text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
          >
            {projectsExpanded ? (
              <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>Projects</span>
          </button>

          {projectsExpanded &&
            (isSignedIn && loadingSaved ? (
              <div className="space-y-1 px-1" aria-label="Loading saved projects">
                {[0, 1].map((i) => (
                  <div
                    key={i}
                    className="h-9 rounded-[10px] bg-[var(--surface)]/50"
                  />
                ))}
              </div>
            ) : !isSignedIn ? (
              <p className="px-2.5 py-1.5 text-[13px] text-[var(--text-2)]">
                Sign in to save projects
              </p>
            ) : savedProjects.length === 0 ? (
              <p className="px-2.5 py-1.5 text-[13px] text-[var(--text-2)]">No projects yet</p>
            ) : (
              <ul className="space-y-0.5">
                {savedProjects.map((project) => {
                  const key = `project-${project.id}`;
                  const isActive = !specOpen && activeChatKey === key;
                  const numericId = typeof project.id === 'number' ? project.id : null;
                  const isConfirming = numericId !== null && confirmingDeleteId === numericId;
                  return (
                    <li key={key} className="group relative flex items-center">
                      <button
                        type="button"
                        aria-current={isActive ? 'page' : undefined}
                        onClick={() => {
                          setConfirmingDeleteId(null);
                          onSelectProject(project);
                          if (isMobile) onCloseMobile();
                        }}
                        className={`flex h-9 w-full min-w-0 items-center rounded-[10px] px-2.5 text-left text-[14px] font-normal transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                          isConfirming ? 'pr-24' : 'pr-8'
                        } ${
                          isActive
                            ? 'bg-[var(--surface-2)] text-[var(--text)]'
                            : 'text-[var(--text)] hover:bg-[var(--surface-2)]'
                        }`}
                      >
                        <span className="truncate">{project.title}</span>
                      </button>

                      {numericId !== null && (
                        isConfirming ? (
                          <div className="absolute right-1 inline-flex items-center gap-1 rounded-[8px] border border-[var(--border-focus)] bg-[var(--surface)] p-0.5">
                            <button
                              type="button"
                              aria-label={`Confirm delete ${project.title}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setConfirmingDeleteId(null);
                                void onDeleteProject(numericId);
                              }}
                              className="inline-flex h-6 items-center rounded-[6px] bg-[var(--accent)] px-2 text-[11px] font-medium text-[var(--accent-fg)] transition-colors duration-150 hover:bg-[var(--accent-hover)]"
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              aria-label="Cancel delete"
                              onClick={(e) => {
                                e.stopPropagation();
                                setConfirmingDeleteId(null);
                              }}
                              className="inline-flex h-6 w-6 items-center justify-center rounded-[6px] text-[var(--text-2)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]"
                            >
                              <X className="h-3 w-3" aria-hidden="true" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            aria-label={`Delete project ${project.title}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setConfirmingDeleteId(numericId);
                            }}
                            className="absolute right-1.5 inline-flex h-6 w-6 items-center justify-center rounded-[6px] text-[var(--text-2)] opacity-0 transition-opacity duration-150 hover:bg-[var(--surface)] hover:text-[var(--text)] focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--accent)] group-hover:opacity-100"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )
                      )}
                    </li>
                  );
                })}
              </ul>
            ))}
        </section>
      </nav>

      <div className="shrink-0 space-y-1.5 px-2.5 py-3">
        {devMode && (
          <button
            type="button"
            aria-current={specOpen ? 'page' : undefined}
            onClick={() => {
              onOpenSpec();
              if (isMobile) onCloseMobile();
            }}
            className={`flex h-9 w-full items-center gap-2 whitespace-nowrap rounded-[10px] px-2.5 text-left text-[13px] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
              specOpen
                ? 'bg-[var(--surface-2)] text-[var(--text)]'
                : 'text-[var(--text-2)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]'
            }`}
          >
            <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="font-dev-mono">sys.md Spec</span>
          </button>
        )}

        <div ref={userMenuRef} className="relative">
          {authLoading ? (
            <p className="px-2.5 py-2 text-[13px] text-[var(--text-2)]">Checking session...</p>
          ) : isSignedIn && user ? (
            <>
              {userMenuOpen && (
                <div
                  role="menu"
                  aria-label="Account options"
                  className="absolute bottom-full left-0 right-0 z-40 mb-2 rounded-[14px] border border-[var(--border)] bg-[var(--surface)] p-1.5 shadow-[0_12px_36px_rgba(0,0,0,0.42)]"
                >
                  {user.email && (
                    <p className="truncate px-2.5 py-1.5 text-[13px] text-[var(--text-2)]">
                      {user.email}
                    </p>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setUserMenuOpen(false);
                      void logOut();
                    }}
                    className="flex h-9 w-full items-center gap-2 rounded-[10px] px-2.5 text-left text-[14px] text-[var(--text)] transition-colors duration-150 hover:bg-[var(--surface-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
                  >
                    <LogOut className="h-4 w-4 text-[var(--text-2)]" aria-hidden="true" />
                    <span>Sign out</span>
                  </button>
                </div>
              )}

              <button
                type="button"
                aria-expanded={userMenuOpen}
                aria-haspopup="menu"
                onClick={() => setUserMenuOpen((prev) => !prev)}
                className={`flex h-10 w-full items-center gap-2.5 rounded-[10px] px-2 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                  userMenuOpen
                    ? 'bg-[var(--surface-2)] text-[var(--text)]'
                    : 'text-[var(--text)] hover:bg-[var(--surface-2)]'
                }`}
              >
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="h-7 w-7 shrink-0 rounded-full object-cover"
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--surface-2)] text-[13px] font-medium text-[var(--text)]"
                  >
                    {firstName.slice(0, 1).toUpperCase()}
                  </span>
                )}
                <span className="truncate text-[14px] font-normal text-[var(--text)]">
                  {firstName}
                </span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={signInWithGoogle}
              className="flex h-9 w-full items-center gap-2.5 whitespace-nowrap rounded-[10px] px-2.5 text-[14px] font-normal text-[var(--text)] transition-colors duration-150 hover:bg-[var(--surface-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
            >
              <LogIn className="h-4 w-4 shrink-0 text-[var(--text-2)]" aria-hidden="true" />
              <span>Sign in with Google</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <>
      {desktopOpen && (
        <aside
          aria-label="Invvite sidebar"
          className="hidden h-full w-[260px] shrink-0 lg:block"
        >
          {renderSidebarContent(false)}
        </aside>
      )}

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            aria-hidden="true"
            onClick={onCloseMobile}
            className="fixed inset-0 bg-black/60"
          />
          <aside
            aria-label="Invvite mobile sidebar"
            className="relative z-10 h-full w-[276px] max-w-[85vw] shadow-2xl"
          >
            {renderSidebarContent(true)}
          </aside>
        </div>
      )}
    </>
  );
}
