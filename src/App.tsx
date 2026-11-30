import { AlertCircle, Columns2, Menu, MessageSquare, PanelLeftOpen } from 'lucide-react';
import { AuthProvider } from './context/AuthContext';
import { ChatSidebar } from './components/ChatSidebar';
import { ConversationPane } from './components/ConversationPane';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GammaCanvasPane } from './components/GammaCanvasPane';
import { HomeComposer } from './components/HomeComposer';
import { LightboxModal } from './components/LightboxModal';
import { SysSpecView } from './components/SysSpecView';
import { useInvitationStudio } from './hooks/useInvitationStudio';

function StudioWorkspace() {
  const studio = useInvitationStudio();

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-[var(--bg)] text-[var(--text)]">
      <ChatSidebar
        savedProjects={studio.savedProjects}
        loadingSaved={studio.loadingProjects}
        activeChatKey={studio.activeChatKey}
        specOpen={studio.workspaceMode === 'spec'}
        desktopOpen={studio.desktopSidebarOpen}
        mobileOpen={studio.mobileSidebarOpen}
        onCloseDesktop={() => studio.setDesktopSidebarOpen(false)}
        onCloseMobile={() => studio.setMobileSidebarOpen(false)}
        onNewInvitation={studio.handleNewInvitation}
        onSelectProject={studio.handleOpenSavedProject}
        onDeleteProject={studio.handleDeleteSavedProject}
        onOpenSpec={() => studio.setWorkspaceMode('spec')}
      />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header
          className={`flex h-14 shrink-0 items-center justify-between gap-4 bg-[var(--bg)] px-4 sm:px-6 ${
            studio.workspaceMode === 'home' ? '' : 'border-b border-[var(--border)]'
          }`}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              aria-label="Open sidebar menu"
              onClick={() => studio.setMobileSidebarOpen(true)}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] text-[var(--text-2)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] lg:hidden"
            >
              <Menu className="h-4 w-4" aria-hidden="true" />
            </button>

            {!studio.desktopSidebarOpen && (
              <button
                type="button"
                aria-label="Expand sidebar"
                onClick={() => studio.setDesktopSidebarOpen(true)}
                className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-[10px] text-[var(--text-2)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] lg:inline-flex"
              >
                <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
              </button>
            )}

            <span className="font-display whitespace-nowrap text-[17px] font-normal tracking-[-0.015em] text-[var(--text)] lg:hidden">
              Invvite
            </span>
            {studio.headerBreadcrumb && (
              <nav aria-label="Breadcrumb" className="min-w-0">
                <p className="truncate text-[14px] font-normal text-[var(--text-2)]">
                  {studio.headerBreadcrumb}
                </p>
              </nav>
            )}
          </div>

          {studio.workspaceMode === 'conversation' && (
            <div
              role="tablist"
              aria-label="Workspace view"
              className="inline-flex shrink-0 items-center rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-0.5 lg:hidden"
            >
              <button
                type="button"
                role="tab"
                aria-selected={studio.mobilePane === 'chat'}
                onClick={() => studio.setMobilePane('chat')}
                className={`inline-flex items-center gap-1 whitespace-nowrap rounded-[8px] px-2.5 py-1 text-[13px] font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                  studio.mobilePane === 'chat'
                    ? 'bg-[var(--surface-2)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
              >
                <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                Chat
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={studio.mobilePane === 'canvas'}
                onClick={() => studio.setMobilePane('canvas')}
                className={`relative inline-flex items-center gap-1 whitespace-nowrap rounded-[8px] px-2.5 py-1 text-[13px] font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                  studio.mobilePane === 'canvas'
                    ? 'bg-[var(--surface-2)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
              >
                <Columns2 className="h-3.5 w-3.5" aria-hidden="true" />
                Canvas
                {studio.mobileCanvasHasUpdate && (
                  <span
                    aria-label="New preview ready"
                    className="ml-0.5 h-1.5 w-1.5 rounded-full bg-[var(--accent)]"
                  />
                )}
              </button>
            </div>
          )}
        </header>

        {studio.authError && (
          <div
            role="alert"
            className="flex shrink-0 items-center justify-center gap-2 border-b border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-xs font-medium text-[var(--text)]"
          >
            <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
            <span>Authentication notice: {studio.authError}</span>
          </div>
        )}

        <main className="min-h-0 flex-1 overflow-hidden">
          {studio.workspaceMode === 'home' && (
            <div className="h-full overflow-y-auto">
              <HomeComposer
                greeting={studio.greeting}
                rawPrompt={studio.rawPrompt}
                onChangePrompt={studio.setRawPrompt}
                selectedPlatforms={studio.selectedPlatforms}
                selectedResolutions={studio.selectedResolutions}
                onTogglePlatform={studio.handleTogglePlatform}
                onToggleResolution={studio.handleToggleResolution}
                onSelectPlatform={studio.handleSelectPlatform}
                validation={studio.validation}
                submitting={studio.analyzingBrief || studio.synthesizing}
                errorMessage={studio.briefApiError}
                onSubmit={studio.handleStartBrief}
              />
            </div>
          )}

          {studio.workspaceMode === 'spec' && (
            <div className="h-full overflow-y-auto">
              <SysSpecView />
            </div>
          )}

          {studio.workspaceMode === 'conversation' && (
            <div className="grid h-full min-h-0 grid-cols-1 lg:grid-cols-12">
              <div
                className={`h-full min-h-0 lg:col-span-5 lg:block ${
                  studio.mobilePane === 'chat' ? 'block' : 'hidden'
                }`}
              >
                <ConversationPane
                  entries={studio.entries}
                  draftingProgress={studio.draftingProgress}
                  questions={studio.questions}
                  onAnswerChange={studio.setQuestionAnswer}
                  onToggleSkip={studio.toggleQuestionSkip}
                  onSubmitClarifications={() =>
                    void studio.runSynthesisFlow(studio.rawPrompt.trim(), studio.questions)
                  }
                  submittingClarifications={studio.synthesizing}
                  retryableFailure={studio.retryableFailure}
                  onRetryFailedStep={() => void studio.handleRetryFailedStep()}
                  canChat={studio.canChat}
                  chatSending={studio.chatSending}
                  revising={studio.revising}
                  revisionError={studio.revisionError}
                  onSendChatMessage={studio.handleSendChatMessage}
                  isHistoricalView={studio.isHistoricalView}
                  onNewInvitation={studio.handleNewInvitation}
                  onReusePrompt={studio.handleReusePrompt}
                  selectedPlatforms={studio.selectedPlatforms}
                  selectedResolutions={studio.selectedResolutions}
                  onTogglePlatform={studio.handleTogglePlatform}
                  onToggleResolution={studio.handleToggleResolution}
                  moodboardBusy={studio.moodboardLoading || studio.synthesizing}
                />
              </div>

              <div
                className={`h-full min-h-0 lg:col-span-7 lg:block ${
                  studio.mobilePane === 'canvas' ? 'block' : 'hidden'
                }`}
              >
                <GammaCanvasPane
                  title={studio.synthesis?.title || 'Drafting invitation'}
                  draftingProgress={studio.draftingProgress}
                  activeTab={studio.canvasTab}
                  onChangeTab={studio.setCanvasTab}
                  synthesis={studio.synthesis}
                  lockedSeed={studio.lockedSeed}
                  moodboardUrl={studio.moodboardUrl}
                  moodboardModel={studio.moodboardModel}
                  moodboardLoading={studio.moodboardLoading}
                  moodboardError={studio.moodboardError}
                  revising={studio.revising}
                  revisions={studio.revisions}
                  selectedResolutionSpecs={studio.selectedResolutionSpecs}
                  assets={studio.assets}
                  savedProjectId={studio.savedProjectId}
                  savingProject={studio.savingProject}
                  saveError={studio.saveError}
                  captionDirty={studio.captionDirty}
                  hasUnsavedChanges={studio.hasUnsavedChanges}
                  onCaptionChange={studio.handleCaptionChange}
                  onRetryMoodboard={() =>
                    studio.synthesis &&
                    void studio.fetchMoodboardImage(
                      studio.specToken,
                      studio.lockedSeed,
                    )
                  }
                  onRenderLocalMoodboard={studio.handleRenderLocalMoodboard}
                  onApproveAndGenerate={studio.handleApproveAndGenerate}
                  missingFormatCount={studio.missingSelectedResolutionIds.length}
                  onExportMissingFormats={studio.handleExportMissingFormats}
                  onRetryResolution={(id) =>
                    studio.synthesis &&
                    void studio.generateSingleResolution(
                      id,
                      studio.synthesis,
                      studio.lockedSeed,
                      studio.specToken,
                    )
                  }
                  onRenderLocalResolution={studio.handleRenderLocalResolution}
                  onRenderAllLocalFallbacks={studio.handleRenderAllLocalFallbacks}
                  onSaveProject={() =>
                    studio.synthesis &&
                    void studio.persistProjectToDatabase(
                      studio.synthesis,
                      studio.assets.filter((a) => a.status === 'ready'),
                    )
                  }
                  onDeleteCurrentProject={
                    studio.savedProjectId !== null
                      ? () => studio.handleDeleteSavedProject(studio.savedProjectId as string)
                      : undefined
                  }
                  onInspectImage={(url, title, subtitle) =>
                    studio.setLightbox({ url, title, subtitle })
                  }
                  onImageError={studio.handleRefreshExpiredImage}
                />
              </div>
            </div>
          )}
        </main>
      </div>

      <LightboxModal
        url={studio.lightbox.url}
        title={studio.lightbox.title}
        subtitle={studio.lightbox.subtitle}
        onClose={() => studio.setLightbox({ url: null, title: '', subtitle: '' })}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <StudioWorkspace />
      </AuthProvider>
    </ErrorBoundary>
  );
}
