import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CanvasTab } from '../components/GammaCanvasPane';
import { useAuth } from '../context/AuthContext';
import {
  getQueryCacheData,
  invalidateQueryCache,
  setQueryCacheData,
  useCachedQuery,
} from '../lib/client-cache';
import {
  HOME_GREETINGS,
  buildHistoryThreadFromProject,
  type ConversationEntry,
  type StepProgressEntry,
} from '../lib/conversation-types';
import {
  dedupeDimensionLabels,
  deriveDraftingProgress,
  type DraftingStageId,
} from '../lib/drafting-progress';
import { createWebpThumbnailBlob } from '../lib/client-thumbnail';
import {
  appendProjectMessagesFirestore,
  deleteProjectFirestore,
  getProjectByIdFirestore,
  listProjectsFirestore,
  saveProjectFirestore,
} from '../lib/firestore-projects';
import {
  clarifyBriefApi,
  pngDataUrlToBlob,
  renderMoodboardApi,
  renderResolutionApi,
  reviseBriefApi,
  sendChatTurnApi,
  synthesizeBriefApi,
  uploadImageAssetApi,
  uploadPngAssetApi,
  type ProjectUpsertPayload,
} from '../lib/studio-api';
import {
  ALL_RESOLUTIONS,
  PLATFORMS,
  buildClarificationPayload,
  getResolutionById,
  shouldSkipClarificationStep,
  togglePlatformSelection,
  toggleResolutionSelection,
  validateBriefStep,
  type AvoidPayload,
  type BriefValidationResult,
  type ClarificationQuestion,
  type GeneratedAssetItem,
  type PlatformId,
  type RevisionEntry,
  type StoredProjectMessage,
  type StudioProjectRecord,
  type StudioProjectSummary,
  type SynthesisResult,
} from '../lib/studio-logic';
import {
  renderLocalMoodboardProof,
  renderLocalResolutionProof,
} from '../lib/studio-proof-canvas';

export type WorkspaceMode = 'home' | 'conversation' | 'spec';
export type MobilePane = 'chat' | 'canvas';

export interface RetryableFailure {
  stage: 'clarify' | 'synthesize';
  message: string;
}

const EMPTY_PROJECTS: StudioProjectSummary[] = [];

function makeEntryId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function makeClientMessageId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `msg-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function extractPersistableMessages(entries: ConversationEntry[]): StoredProjectMessage[] {
  const out: StoredProjectMessage[] = [];
  for (const entry of entries) {
    if (entry.kind !== 'user' && entry.kind !== 'assistant') continue;
    const content = entry.text.trim();
    if (!content) continue;
    out.push({
      clientMessageId: entry.clientMessageId || entry.id,
      role: entry.kind,
      intent: entry.intent ?? null,
      content: content.slice(0, 4000),
    });
  }
  return out;
}

function derivePlatformsFromResolutions(resolutionIds: string[]): PlatformId[] {
  return Array.from(
    new Set(
      resolutionIds
        .map((id) => getResolutionById(id)?.platformId)
        .filter((id): id is PlatformId => Boolean(id)),
    ),
  );
}

export function useInvitationStudio() {
  const { user, isSignedIn, getIdToken, authError } = useAuth();

  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>('home');
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [mobilePane, setMobilePaneState] = useState<MobilePane>('chat');
  const [mobileCanvasHasUpdate, setMobileCanvasHasUpdate] = useState(false);
  const [greetingIndex, setGreetingIndex] = useState(0);

  const [activeChatKey, setActiveChatKey] = useState<string>('new');
  const [activeHistoricalProject, setActiveHistoricalProject] =
    useState<StudioProjectRecord | null>(null);
  const [entries, setEntries] = useState<ConversationEntry[]>([]);
  const [canvasTab, setCanvasTab] = useState<CanvasTab>('moodboard');

  const [rawPrompt, setRawPrompt] = useState('');
  const [selectedPlatforms, setSelectedPlatforms] = useState<PlatformId[]>(['instagram']);
  const [selectedResolutions, setSelectedResolutions] = useState<string[]>([
    'ig-story',
    'ig-square',
  ]);
  const [validation, setValidation] = useState<BriefValidationResult | null>(null);
  const [analyzingBrief, setAnalyzingBrief] = useState(false);
  const [briefApiError, setBriefApiError] = useState<string | null>(null);
  const [retryableFailure, setRetryableFailure] = useState<RetryableFailure | null>(null);

  const [questions, setQuestions] = useState<ClarificationQuestion[]>([]);
  const [synthesizing, setSynthesizing] = useState(false);

  const [synthesis, setSynthesis] = useState<SynthesisResult | null>(null);
  const [specToken, setSpecToken] = useState<string | null>(null);
  const [lockedSeed, setLockedSeed] = useState<number>(482914);
  const [moodboardUrl, setMoodboardUrl] = useState<string | null>(null);
  const [moodboardKey, setMoodboardKey] = useState<string | null>(null);
  const [moodboardModel, setMoodboardModel] = useState<string>('');
  const [moodboardLoading, setMoodboardLoading] = useState(false);
  const [moodboardError, setMoodboardError] = useState<string | null>(null);
  const [revising, setRevising] = useState(false);
  const [chatSending, setChatSending] = useState(false);
  const [revisionError, setRevisionError] = useState<string | null>(null);
  const [revisions, setRevisions] = useState<RevisionEntry[]>([]);

  const [assets, setAssets] = useState<GeneratedAssetItem[]>([]);
  const [savedProjectId, setSavedProjectId] = useState<string | null>(null);
  const [savingProject, setSavingProject] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [captionDirty, setCaptionDirty] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  const [lightbox, setLightbox] = useState<{
    url: string | null;
    title: string;
    subtitle: string;
  }>({ url: null, title: '', subtitle: '' });

  // Guards against stale async promises overwriting state after switching chats
  const workflowEpochRef = useRef(0);
  const mobilePaneRef = useRef<MobilePane>('chat');
  const sessionAvoidRef = useRef<AvoidPayload>({ palettes: [], directions: [] });
  const syncedMessageIdsRef = useRef<Set<string>>(new Set());
  const messageSyncTimerRef = useRef<number | null>(null);
  const refreshedSignedUrlProjectIdsRef = useRef<Set<string>>(new Set());

  const setMobilePane = useCallback((pane: MobilePane) => {
    mobilePaneRef.current = pane;
    setMobilePaneState(pane);
    if (pane === 'canvas') {
      setMobileCanvasHasUpdate(false);
    }
  }, []);

  const notifyMobileCanvasUpdate = useCallback(() => {
    if (mobilePaneRef.current === 'chat') {
      setMobileCanvasHasUpdate(true);
    }
  }, []);

  const projectsCacheKey = isSignedIn && user ? `projects:${user.uid}` : null;

  const fetchUserProjects = useCallback(
    async (_signal: AbortSignal): Promise<StudioProjectSummary[]> => {
      if (!isSignedIn || !user) return EMPTY_PROJECTS;
      const token = await getIdToken();
      if (!token) return EMPTY_PROJECTS;
      return listProjectsFirestore(token, user.uid);
    },
    [isSignedIn, user, getIdToken],
  );

  const { data: savedProjects, loading: loadingProjects } = useCachedQuery<StudioProjectSummary[]>({
    key: projectsCacheKey,
    fetcher: fetchUserProjects,
    staleTimeMs: 45_000,
    initialData: EMPTY_PROJECTS,
  });

  const selectedResolutionSpecs = useMemo(
    () =>
      selectedResolutions
        .map((id) => getResolutionById(id))
        .filter((r): r is NonNullable<typeof r> => Boolean(r)),
    [selectedResolutions],
  );

  const updateStepEntry = useCallback(
    (stepId: string, updater: (prev: StepProgressEntry) => StepProgressEntry) => {
      setEntries((prev) =>
        prev.map((item) =>
          item.kind === 'step' && item.id === stepId ? updater(item) : item,
        ),
      );
    },
    [],
  );

  const handleTogglePlatform = useCallback(
    (platformId: PlatformId) => {
      const next = togglePlatformSelection(selectedPlatforms, selectedResolutions, platformId);
      setSelectedPlatforms(next.platforms);
      setSelectedResolutions(next.resolutions);
      setValidation(null);
    },
    [selectedPlatforms, selectedResolutions],
  );

  const handleSelectPlatform = useCallback((platformId: PlatformId) => {
    const next = togglePlatformSelection([], [], platformId);
    setSelectedPlatforms(next.platforms);
    setSelectedResolutions(next.resolutions);
    setValidation(null);
  }, []);

  const handleToggleResolution = useCallback(
    (resolutionId: string) => {
      const nextResolutions = toggleResolutionSelection(selectedResolutions, resolutionId);
      setSelectedResolutions(nextResolutions);
      setSelectedPlatforms(derivePlatformsFromResolutions(nextResolutions));
      setValidation(null);
    },
    [selectedResolutions],
  );

  const buildAvoidPayload = useCallback((): AvoidPayload => {
    const palettes: string[][] = [...sessionAvoidRef.current.palettes];
    const directions: string[] = [...sessionAvoidRef.current.directions];

    for (const summary of savedProjects.slice(0, 5)) {
      const proj = getQueryCacheData<StudioProjectRecord>(`project:${summary.id}`);
      if (!proj) continue;
      const hexes = (proj.designDirectives?.palette || [])
        .map((s) => s.hex.trim().toUpperCase())
        .filter((h) => /^#[0-9A-F]{6}$/.test(h))
        .slice(0, 4);
      if (hexes.length >= 3 && palettes.length < 5) {
        palettes.push(hexes);
      }
      const dir =
        proj.designDirectives?.directionSummary ||
        proj.designDirectives?.direction ||
        proj.designDirectives?.composition ||
        '';
      if (dir.trim() && directions.length < 5) {
        directions.push(dir.trim().slice(0, 160));
      }
    }

    return {
      palettes: palettes.slice(0, 5),
      directions: directions.slice(0, 5),
    };
  }, [savedProjects]);

  const recordSessionAvoid = useCallback((nextSynthesis: SynthesisResult) => {
    const hexes = nextSynthesis.designDirectives.palette
      .map((s) => s.hex.trim().toUpperCase())
      .filter((h) => /^#[0-9A-F]{6}$/.test(h))
      .slice(0, 4);
    const dirSummary =
      nextSynthesis.designDirectives.directionSummary ||
      (nextSynthesis.imageFields
        ? `${nextSynthesis.imageFields.subject} — ${nextSynthesis.imageFields.composition}`.slice(0, 160)
        : (nextSynthesis.direction || '').slice(0, 160));

    sessionAvoidRef.current = {
      palettes:
        hexes.length >= 3
          ? [hexes, ...sessionAvoidRef.current.palettes].slice(0, 5)
          : sessionAvoidRef.current.palettes,
      directions: dirSummary
        ? [dirSummary, ...sessionAvoidRef.current.directions].slice(0, 5)
        : sessionAvoidRef.current.directions,
    };
  }, []);

  const fetchMoodboardImage = useCallback(
    async (
      tokenForRender: string | null,
      seed: number,
      stepId?: string,
      expectedEpoch?: number,
    ): Promise<{ imageUrl: string | null; imageKey: string | null; modelUsed?: string }> => {
      const epoch = expectedEpoch ?? workflowEpochRef.current;
      const activeToken = tokenForRender || specToken;
      if (!activeToken) {
        setMoodboardError('Missing signed specification token. Please synthesize again.');
        return { imageUrl: null, imageKey: null };
      }
      setMoodboardLoading(true);
      setMoodboardError(null);
      try {
        const { ok, data } = await renderMoodboardApi({
          specToken: activeToken,
        });
        if (epoch !== workflowEpochRef.current) {
          return { imageUrl: null, imageKey: null };
        }
        if (!ok || !data.previewUrl || !data.imageKey) {
          throw new Error(data.error || 'Moodboard image request failed.');
        }
        const usedModel = data.modelUsed || 'MAI 2.7 Flash (Pollinations)';
        setMoodboardUrl(data.previewUrl);
        setMoodboardKey(data.imageKey);
        setMoodboardModel(usedModel);
        notifyMobileCanvasUpdate();
        if (stepId) {
          updateStepEntry(stepId, (prev) => ({
            ...prev,
            status: 'done',
            title: 'Rendered moodboard proof',
            summary: `Seed ${seed}`,
            details: [
              { label: 'Renderer', value: usedModel },
              { label: 'Locked seed', value: String(seed) },
            ],
          }));
        }
        return { imageUrl: data.previewUrl, imageKey: data.imageKey, modelUsed: usedModel };
      } catch (error) {
        if (epoch !== workflowEpochRef.current) {
          return { imageUrl: null, imageKey: null };
        }
        const errMsg =
          error instanceof Error ? error.message : 'Moodboard image generation failed.';
        setMoodboardUrl(null);
        setMoodboardKey(null);
        setMoodboardError(errMsg);
        if (stepId) {
          updateStepEntry(stepId, (prev) => ({
            ...prev,
            status: 'error',
            title: 'Moodboard renderer returned an error',
            summary: 'Fallback available on canvas',
            details: [
              { label: 'Upstream error', value: errMsg },
              {
                label: 'Recovery',
                value: 'Try again or render a local typographic proof on the right canvas.',
              },
            ],
          }));
        }
        return { imageUrl: null, imageKey: null };
      } finally {
        if (epoch === workflowEpochRef.current) {
          setMoodboardLoading(false);
        }
      }
    },
    [notifyMobileCanvasUpdate, specToken, updateStepEntry],
  );

  const runSynthesisFlow = useCallback(
    async (
      promptText: string,
      clarificationList: ClarificationQuestion[],
      expectedEpoch?: number,
    ) => {
      const epoch = expectedEpoch ?? workflowEpochRef.current;
      setSynthesizing(true);
      setBriefApiError(null);
      setRetryableFailure(null);
      setSaveError(null);

      setEntries((prev) =>
        prev.map((item) =>
          item.kind === 'clarification' ? { ...item, submitted: true } : item,
        ),
      );

      const synthStepId = makeEntryId('step-synth');
      setEntries((prev) => [
        ...prev,
        {
          id: synthStepId,
          kind: 'step',
          title: 'Synthesizing print direction via sys.md',
          status: 'running',
          summary: 'Groq GPT-OSS 120B',
          details: [
            {
              label: 'Anti-slop pass',
              value: 'Deriving concept, palette, and 3-line on-image typography from your brief.',
            },
          ],
          defaultExpanded: false,
        },
      ]);

      try {
        const targetFormats = selectedResolutions
          .map((id) => ALL_RESOLUTIONS.find((r) => r.id === id))
          .filter(Boolean)
          .map((r) => `${r!.platformName} ${r!.label} (${r!.aspectRatio})`);

        const { ok, data } = await synthesizeBriefApi({
          rawPrompt: promptText,
          clarifications: buildClarificationPayload(clarificationList),
          targetFormats,
          avoid: buildAvoidPayload(),
        });

        if (epoch !== workflowEpochRef.current) return;

        if (!ok || !data.synthesis || !data.specToken) {
          throw new Error(data.error || 'De-slop synthesis failed.');
        }

        const nextSeed = data.lockedSeed || 482914;
        const nextSpecToken = data.specToken;
        setSynthesis(data.synthesis);
        setSpecToken(nextSpecToken);
        setLockedSeed(nextSeed);
        recordSessionAvoid(data.synthesis);
        setRevisions([]);
        setCaptionDirty(false);
        setHasUnsavedChanges(false);
        setCanvasTab('moodboard');
        setSynthesizing(false);

        updateStepEntry(synthStepId, (prev) => ({
          ...prev,
          status: 'done',
          title: 'Synthesized print direction via sys.md',
          summary: `${data.synthesis!.providerUsed} · Seed ${nextSeed}`,
          swatches: data.synthesis!.designDirectives.palette.map((s) => s.hex),
          details: [
            { label: 'Title', value: data.synthesis!.title },
            ...(data.synthesis!.concept
              ? [{ label: 'Concept', value: data.synthesis!.concept }]
              : []),
            ...(data.synthesis!.direction
              ? [
                  {
                    label: 'Direction',
                    value: data.synthesis!.energy
                      ? `${data.synthesis!.direction} · ${data.synthesis!.energy} energy`
                      : data.synthesis!.direction,
                  },
                ]
              : []),
            { label: 'Typography', value: data.synthesis!.designDirectives.typographyHierarchy },
            { label: 'Composition', value: data.synthesis!.designDirectives.composition },
            {
              label: 'Stripped clichés',
              value: data.synthesis!.designDirectives.clichesStripped.join(' · '),
            },
          ],
        }));

        const mbStepId = makeEntryId('step-mb');
        setEntries((prev) => [
          ...prev,
          {
            id: mbStepId,
            kind: 'step',
            title: 'Rendering moodboard proof',
            status: 'running',
            summary: `Seed ${nextSeed}`,
            details: [
              { label: 'Renderer', value: 'MAI 2.7 Flash (Pollinations AI)' },
              { label: 'Locked seed', value: String(nextSeed) },
            ],
          },
        ]);

        await fetchMoodboardImage(nextSpecToken, nextSeed, mbStepId, epoch);
        if (epoch !== workflowEpochRef.current) return;

        setEntries((prev) => [
          ...prev,
          {
            id: makeEntryId('assistant-mb'),
            clientMessageId: makeClientMessageId(),
            kind: 'assistant',
            intent: 'synthesize',
            text: `Your moodboard for "${data.synthesis!.title}" is ready on the right. Ask questions, reply with any tweaks, or click Approve & export for your selected formats.`,
            actionHint: 'approve_or_revise',
          },
        ]);
      } catch (error) {
        if (epoch !== workflowEpochRef.current) return;
        const msg = error instanceof Error ? error.message : 'Could not synthesize visual spec.';
        setSynthesizing(false);
        setRetryableFailure({ stage: 'synthesize', message: msg });
        updateStepEntry(synthStepId, (prev) => ({
          ...prev,
          status: 'error',
          title: 'Synthesis failed',
          summary: 'Error',
          details: [{ label: 'Error', value: msg }],
        }));
      }
    },
    [
      buildAvoidPayload,
      fetchMoodboardImage,
      recordSessionAvoid,
      selectedResolutions,
      updateStepEntry,
    ],
  );

  const runInviteDraftingPipeline = useCallback(
    async (
      trimmedPrompt: string,
      options: { appendToThread: boolean; epoch: number; skipUserBubble?: boolean },
    ) => {
      const { appendToThread, epoch, skipUserBubble } = options;
      const platformNames = PLATFORMS.filter((p) => selectedPlatforms.includes(p.id)).map(
        (p) => p.name,
      );
      const formatSummary = `${platformNames.join(', ') || 'Instagram'} · ${
        selectedResolutions.length
      } ${selectedResolutions.length === 1 ? 'format' : 'formats'}`;

      setRawPrompt(trimmedPrompt);
      setActiveHistoricalProject(null);
      if (!appendToThread) {
        setActiveChatKey('live-draft');
        setWorkspaceMode('conversation');
        setMobilePane('chat');
      }
      setMobileCanvasHasUpdate(false);
      setCanvasTab('moodboard');
      setSynthesis(null);
      setSpecToken(null);
      setAssets([]);
      setRevisions([]);
      setMoodboardUrl(null);
      setMoodboardKey(null);
      setMoodboardError(null);
      setRevisionError(null);
      setSavedProjectId(null);
      setSaveError(null);
      setCaptionDirty(false);
      setHasUnsavedChanges(false);
      setBriefApiError(null);
      setRetryableFailure(null);
      setAnalyzingBrief(true);

      const clarifyStepId = makeEntryId('step-clarify');
      const initialEntries: ConversationEntry[] = [
        ...(skipUserBubble
          ? []
          : [
              {
                id: makeEntryId('user-brief'),
                clientMessageId: makeClientMessageId(),
                kind: 'user' as const,
                intent: 'brief',
                text: trimmedPrompt,
                meta: formatSummary,
              },
            ]),
        {
          id: clarifyStepId,
          kind: 'step',
          title: 'Evaluating brief essentials',
          status: 'running',
          summary: 'Checking date, venue, tone, vibe, audience',
          details: [{ label: 'Target platforms', value: formatSummary }],
        },
      ];

      if (appendToThread) {
        setEntries((prev) => [...prev, ...initialEntries]);
      } else {
        setEntries(initialEntries);
      }

      try {
        const { ok, data } = await clarifyBriefApi({
          rawPrompt: trimmedPrompt,
          targetPlatforms: platformNames.length > 0 ? platformNames : ['Instagram'],
        });

        if (epoch !== workflowEpochRef.current) return;

        if (!ok) {
          throw new Error(data.error || 'Could not evaluate event prompt.');
        }

        const nextQuestions = data.questions || [];
        const provider = data.providerUsed || 'Groq (openai/gpt-oss-120b)';
        setQuestions(nextQuestions);
        setAnalyzingBrief(false);

        if (shouldSkipClarificationStep(nextQuestions)) {
          updateStepEntry(clarifyStepId, (prev) => ({
            ...prev,
            status: 'done',
            title: 'Evaluated brief essentials',
            summary: 'Complete brief — skipped clarification',
            details: [
              { label: 'Analyzer', value: provider },
              {
                label: 'Result',
                value: 'All core event details are present. Moving straight to sys.md synthesis.',
              },
            ],
          }));
          await runSynthesisFlow(trimmedPrompt, [], epoch);
        } else {
          updateStepEntry(clarifyStepId, (prev) => ({
            ...prev,
            status: 'done',
            title: 'Evaluated brief essentials',
            summary: `${nextQuestions.length} quick ${
              nextQuestions.length === 1 ? 'question' : 'questions'
            }`,
            details: [
              { label: 'Analyzer', value: provider },
              {
                label: 'Missing details',
                value: dedupeDimensionLabels(nextQuestions.map((q) => q.dimension)).join(' · '),
              },
            ],
          }));
          setEntries((prev) => [
            ...prev,
            {
              id: makeEntryId('clarify-card'),
              kind: 'clarification',
              providerUsed: provider,
              submitted: false,
            },
          ]);
        }
      } catch (error) {
        if (epoch !== workflowEpochRef.current) return;
        const msg = error instanceof Error ? error.message : 'Failed to analyze brief.';
        setAnalyzingBrief(false);
        setRetryableFailure({ stage: 'clarify', message: msg });
        updateStepEntry(clarifyStepId, (prev) => ({
          ...prev,
          status: 'error',
          title: 'Brief evaluation failed',
          summary: 'Error',
          details: [{ label: 'Error', value: msg }],
        }));
      }
    },
    [selectedPlatforms, selectedResolutions, runSynthesisFlow, setMobilePane, updateStepEntry],
  );

  const handleStartBrief = useCallback(async () => {
    const check = validateBriefStep(rawPrompt, selectedPlatforms, selectedResolutions);
    setValidation(check);
    if (!check.valid) return;

    const epoch = workflowEpochRef.current + 1;
    workflowEpochRef.current = epoch;

    await runInviteDraftingPipeline(rawPrompt.trim(), {
      appendToThread: false,
      epoch,
    });
  }, [rawPrompt, selectedPlatforms, selectedResolutions, runInviteDraftingPipeline]);

  const handleRetryFailedStep = useCallback(async () => {
    if (!retryableFailure) return;
    if (retryableFailure.stage === 'clarify') {
      const epoch = workflowEpochRef.current + 1;
      workflowEpochRef.current = epoch;
      await runInviteDraftingPipeline(rawPrompt.trim(), {
        appendToThread: false,
        epoch,
      });
      return;
    }
    await runSynthesisFlow(rawPrompt.trim(), questions);
  }, [questions, rawPrompt, retryableFailure, runInviteDraftingPipeline, runSynthesisFlow]);

  const handleRequestRevision = useCallback(
    async (feedback: string, options?: { skipUserBubble?: boolean }) => {
      if (!synthesis) return;
      const epoch = workflowEpochRef.current;

      setActiveHistoricalProject(null);
      setRevising(true);
      setRevisionError(null);
      setAssets([]);
      setCanvasTab('moodboard');
      setHasUnsavedChanges(true);

      const revNumber = revisions.length + 1;
      const revStepId = makeEntryId('step-rev');
      setEntries((prev) => [
        ...prev,
        ...(options?.skipUserBubble
          ? []
          : [
              {
                id: makeEntryId('user-rev'),
                clientMessageId: makeClientMessageId(),
                kind: 'user' as const,
                intent: 'revise_current',
                text: feedback,
                meta: `Moodboard revision ${revNumber}`,
              },
            ]),
        {
          id: revStepId,
          kind: 'step',
          title: `Applying revision ${revNumber} via sys.md`,
          status: 'running',
          summary: 'Updating visual spec & moodboard',
          details: [{ label: 'Requested adjustment', value: feedback }],
        },
      ]);

      try {
        const targetFormats = selectedResolutionSpecs.map(
          (r) => `${r.platformName} ${r.label} (${r.aspectRatio})`,
        );
        const { ok, data } = await reviseBriefApi({
          currentSynthesis: synthesis,
          feedback,
          targetFormats,
        });

        if (epoch !== workflowEpochRef.current) return;

        if (!ok || !data.synthesis || !data.specToken) {
          throw new Error(data.error || 'Could not apply revision feedback.');
        }

        const nextSeed = data.lockedSeed || lockedSeed + 17;
        const nextSpecToken = data.specToken;
        setSynthesis(data.synthesis);
        setSpecToken(nextSpecToken);
        setLockedSeed(nextSeed);
        recordSessionAvoid(data.synthesis);
        setCaptionDirty(false);
        setRevising(false);

        const rendered = await fetchMoodboardImage(
          nextSpecToken,
          nextSeed,
          undefined,
          epoch,
        );
        if (epoch !== workflowEpochRef.current) return;

        setRevisions((prev) => [
          ...prev,
          {
            revisionNumber: prev.length + 1,
            feedback,
            updatedPrompt: data.synthesis!.deSlopedPrompt,
            updatedCaption: data.synthesis!.invitationCaption,
            moodboardUrl: rendered.imageUrl,
            moodboardKey: rendered.imageKey,
            seed: nextSeed,
            createdAt: new Date().toISOString(),
          },
        ]);

        updateStepEntry(revStepId, (prev) => ({
          ...prev,
          status: 'done',
          title: `Applied moodboard revision ${revNumber}`,
          summary: `Updated seed ${nextSeed}`,
          swatches: data.synthesis!.designDirectives.palette.map((s) => s.hex),
          details: [
            { label: 'Feedback applied', value: feedback },
            { label: 'Updated seed', value: String(nextSeed) },
            { label: 'Typography', value: data.synthesis!.designDirectives.typographyHierarchy },
          ],
        }));

        setEntries((prev) => [
          ...prev,
          {
            id: makeEntryId('assistant-rev'),
            clientMessageId: makeClientMessageId(),
            kind: 'assistant',
            intent: 'revise_current',
            text: 'Updated the moodboard with your notes. Reply again for more changes or questions, or click Approve & export.',
            actionHint: 'approve_or_revise',
          },
        ]);
      } catch (error) {
        if (epoch !== workflowEpochRef.current) return;
        const msg = error instanceof Error ? error.message : 'Revision request failed.';
        setRevisionError(msg);
        setRevising(false);
        updateStepEntry(revStepId, (prev) => ({
          ...prev,
          status: 'error',
          title: `Revision ${revNumber} failed`,
          summary: 'Error',
          details: [{ label: 'Error', value: msg }],
        }));
      }
    },
    [
      fetchMoodboardImage,
      lockedSeed,
      recordSessionAvoid,
      revisions.length,
      selectedResolutionSpecs,
      synthesis,
      updateStepEntry,
    ],
  );

  const handleRenderLocalMoodboard = useCallback(() => {
    if (!synthesis) return;
    const dataUrl = renderLocalMoodboardProof({
      title: synthesis.title,
      onImageText: synthesis.onImageText,
      designDirectives: synthesis.designDirectives,
      seed: lockedSeed,
    });
    if (!dataUrl) return;
    const epoch = workflowEpochRef.current;
    setMoodboardUrl(dataUrl);
    setMoodboardKey(null);
    setMoodboardModel('Studio Typographic Proof (Local PNG)');
    setMoodboardError(null);
    setHasUnsavedChanges(true);

    void (async () => {
      try {
        const uploaded = await uploadPngAssetApi(pngDataUrlToBlob(dataUrl));
        if (epoch !== workflowEpochRef.current) return;
        if (uploaded.ok && uploaded.data.imageKey && uploaded.data.previewUrl) {
          setMoodboardKey(uploaded.data.imageKey);
          setMoodboardUrl(uploaded.data.previewUrl);
        }
      } catch {
        // Keep local preview; persistProjectToDatabase will retry upload on save if needed
      }
    })();
  }, [lockedSeed, synthesis]);

  const generateSingleResolution = useCallback(
    async (
      resolutionId: string,
      _activeSynthesis: SynthesisResult,
      seed: number,
      tokenOverride?: string | null,
      expectedEpoch?: number,
    ): Promise<GeneratedAssetItem | null> => {
      const epoch = expectedEpoch ?? workflowEpochRef.current;
      const spec = getResolutionById(resolutionId);
      if (!spec) return null;

      const activeToken = tokenOverride || specToken;
      if (!activeToken) {
        setAssets((prev) =>
          prev.map((item) =>
            item.resolutionId === resolutionId
              ? {
                  ...item,
                  status: 'error',
                  errorMessage: 'Session token expired. Revise or re-synthesize to render.',
                }
              : item,
          ),
        );
        return null;
      }

      setAssets((prev) =>
        prev.map((item) =>
          item.resolutionId === resolutionId
            ? { ...item, status: 'generating', errorMessage: undefined }
            : item,
        ),
      );

      try {
        const { ok, data } = await renderResolutionApi({
          specToken: activeToken,
          resolutionId,
        });

        if (epoch !== workflowEpochRef.current) return null;

        if (!ok || !data.previewUrl || !data.imageKey) {
          throw new Error(data.error || `Could not generate ${spec.platformName} ${spec.label}.`);
        }

        const readyItem: GeneratedAssetItem = {
          resolutionId: spec.id,
          platform: spec.platformName,
          formatLabel: spec.label,
          aspectRatio: spec.aspectRatio,
          width: spec.width,
          height: spec.height,
          imageUrl: data.previewUrl,
          imageKey: data.imageKey,
          seed: data.seed || seed,
          modelUsed: data.modelUsed || 'MAI 2.7 Flash (Pollinations)',
          status: 'ready',
        };

        setAssets((prev) =>
          prev.map((item) => (item.resolutionId === resolutionId ? readyItem : item)),
        );
        return readyItem;
      } catch (error) {
        if (epoch !== workflowEpochRef.current) return null;
        const errMsg = error instanceof Error ? error.message : 'Generation failed.';
        setAssets((prev) =>
          prev.map((item) =>
            item.resolutionId === resolutionId
              ? { ...item, status: 'error', errorMessage: errMsg }
              : item,
          ),
        );
        return null;
      }
    },
    [specToken],
  );

  const persistProjectToDatabase = useCallback(
    async (activeSynthesis: SynthesisResult, readyList: GeneratedAssetItem[]) => {
      if (!isSignedIn || !user || readyList.length === 0) return;
      setSavingProject(true);
      setSaveError(null);

      try {
        const token = await getIdToken();
        if (!token) return;

        let resolvedMoodboardKey = moodboardKey;
        if (!resolvedMoodboardKey && moodboardUrl?.startsWith('data:image/png;base64,')) {
          const uploaded = await uploadPngAssetApi(pngDataUrlToBlob(moodboardUrl));
          if (uploaded.ok && uploaded.data.imageKey) {
            resolvedMoodboardKey = uploaded.data.imageKey;
          }
        }

        // Generate a compact 320px WebP thumbnail in the browser (replaces native sharp on Workers)
        let resolvedThumbKey: string | null = null;
        if (moodboardUrl) {
          const thumbBlob = await createWebpThumbnailBlob(moodboardUrl, 320);
          if (thumbBlob) {
            const thumbUpload = await uploadImageAssetApi(thumbBlob);
            if (thumbUpload.ok && thumbUpload.data.imageKey) {
              resolvedThumbKey = thumbUpload.data.imageKey;
            }
          }
        }

        const preparedAssets: ProjectUpsertPayload['assets'] = [];
        for (const a of readyList) {
          let key = a.imageKey ?? null;
          if (!key && a.imageUrl.startsWith('data:image/png;base64,')) {
            const uploaded = await uploadPngAssetApi(pngDataUrlToBlob(a.imageUrl));
            if (uploaded.ok && uploaded.data.imageKey) {
              key = uploaded.data.imageKey;
            }
          }
          if (!key) continue;
          preparedAssets.push({
            resolutionId: a.resolutionId,
            platform: a.platform,
            formatLabel: a.formatLabel,
            aspectRatio: a.aspectRatio,
            width: a.width,
            height: a.height,
            imageKey: key,
            seed: a.seed,
            modelUsed: a.modelUsed,
          });
        }

        if (preparedAssets.length === 0) {
          throw new Error('Assets are still uploading. Please try saving again in a moment.');
        }

        const payload: ProjectUpsertPayload = {
          title: activeSynthesis.title,
          rawPrompt: rawPrompt.trim(),
          selectedPlatforms,
          selectedResolutions,
          clarifications: questions.map((q) => ({
            id: q.id,
            dimension: q.dimension,
            question: q.question,
            answer: q.answer,
            skipped: q.skipped,
          })),
          deSlopedPrompt: activeSynthesis.deSlopedPrompt,
          moodboardPrompt: activeSynthesis.moodboardPrompt,
          invitationCaption: activeSynthesis.invitationCaption,
          designDirectives: {
            ...activeSynthesis.designDirectives,
            concept: activeSynthesis.concept ?? activeSynthesis.designDirectives.concept,
            direction: activeSynthesis.direction ?? activeSynthesis.designDirectives.direction,
            energy: activeSynthesis.energy ?? activeSynthesis.designDirectives.energy,
          },
          onImageText: activeSynthesis.onImageText,
          moodboardKey: resolvedMoodboardKey,
          thumbKey: resolvedThumbKey,
          lockedSeed,
          status: 'approved',
          revisions: revisions.map((rev) => ({
            revisionNumber: rev.revisionNumber,
            feedback: rev.feedback,
            updatedPrompt: rev.updatedPrompt,
            updatedCaption: rev.updatedCaption,
            moodboardKey: rev.moodboardKey ?? null,
            seed: rev.seed,
          })),
          assets: preparedAssets,
          ...(!savedProjectId ? { messages: extractPersistableMessages(entries).slice(-50) } : {}),
        };

        const persistedProject = await saveProjectFirestore(
          token,
          user.uid,
          savedProjectId,
          payload,
        );
        const persistedId = persistedProject.id;
        for (const msg of persistedProject.messages || []) {
          syncedMessageIdsRef.current.add(msg.clientMessageId);
        }
        setSavedProjectId(persistedId);
        setActiveChatKey(`project-${persistedId}`);
        setMoodboardUrl(persistedProject.moodboardUrl);
        setMoodboardKey(persistedProject.moodboardKey ?? null);
        setRevisions(persistedProject.revisions || []);
        setAssets(persistedProject.assets);
        setCaptionDirty(false);
        setHasUnsavedChanges(false);
        refreshedSignedUrlProjectIdsRef.current.delete(persistedId);

        setQueryCacheData(`project:${persistedId}`, persistedProject);

        if (projectsCacheKey) {
          const summaryItem: StudioProjectSummary = {
            id: persistedId,
            title: persistedProject.title,
            status: persistedProject.status,
            updatedAt: persistedProject.updatedAt || new Date().toISOString(),
            formatCount: persistedProject.assets.length,
            thumbnailUrl: persistedProject.thumbnailUrl ?? null,
          };
          const exists = savedProjects.some((p) => p.id === persistedId);
          const nextProjects = exists
            ? savedProjects.map((p) => (p.id === persistedId ? summaryItem : p))
            : [summaryItem, ...savedProjects];
          setQueryCacheData(projectsCacheKey, nextProjects);
          invalidateQueryCache(projectsCacheKey);
        }
      } catch (error) {
        setSaveError(error instanceof Error ? error.message : 'Could not save project.');
      } finally {
        setSavingProject(false);
      }
    },
    [
      entries,
      isSignedIn,
      user,
      getIdToken,
      rawPrompt,
      selectedPlatforms,
      selectedResolutions,
      questions,
      moodboardKey,
      moodboardUrl,
      lockedSeed,
      revisions,
      savedProjectId,
      projectsCacheKey,
      savedProjects,
    ],
  );

  const exportFormats = useCallback(
    async (options?: {
      resolutionIds?: string[];
      appendToExisting?: boolean;
      skipUserBubble?: boolean;
    }) => {
      if (!synthesis) return;
      const epoch = workflowEpochRef.current;

      const targetIds = options?.resolutionIds?.length
        ? options.resolutionIds
        : selectedResolutions;
      const targetSpecs = targetIds
        .map((id) => getResolutionById(id))
        .filter((r): r is NonNullable<typeof r> => Boolean(r));

      if (targetSpecs.length === 0) return;

      const existingReady = options?.appendToExisting
        ? assets.filter((a) => a.status === 'ready')
        : [];
      const existingReadyIds = new Set(existingReady.map((a) => a.resolutionId));
      const specsToRender = options?.appendToExisting
        ? targetSpecs.filter((spec) => !existingReadyIds.has(spec.id))
        : targetSpecs;

      if (specsToRender.length === 0) {
        setCanvasTab('outputs');
        setMobilePane('canvas');
        return;
      }

      const queuedAssets: GeneratedAssetItem[] = specsToRender.map((spec) => ({
        resolutionId: spec.id,
        platform: spec.platformName,
        formatLabel: spec.label,
        aspectRatio: spec.aspectRatio,
        width: spec.width,
        height: spec.height,
        imageUrl: '',
        seed: lockedSeed,
        modelUsed: '',
        status: 'queued',
      }));

      setAssets(options?.appendToExisting ? [...existingReady, ...queuedAssets] : queuedAssets);
      setCanvasTab('outputs');
      setMobilePane('canvas');
      setSaveError(null);

      const batchStepId = makeEntryId('step-batch');
      setEntries((prev) => [
        ...prev,
        ...(options?.skipUserBubble
          ? []
          : [
              {
                id: makeEntryId('user-approve'),
                clientMessageId: makeClientMessageId(),
                kind: 'user' as const,
                intent: 'export_formats',
                text: `Approve moodboard and generate ${specsToRender.length} ${
                  specsToRender.length === 1 ? 'format' : 'formats'
                }.`,
                meta: `Locked seed ${lockedSeed}`,
              },
            ]),
        {
          id: batchStepId,
          kind: 'step',
          title: `Generating ${specsToRender.length} multi-resolution ${
            specsToRender.length === 1 ? 'format' : 'formats'
          }`,
          status: 'running',
          summary: `Anchored to seed ${lockedSeed}`,
          details: specsToRender.map((spec) => ({
            label: `${spec.platformName} ${spec.label}`,
            value: `${spec.aspectRatio} · ${spec.width}×${spec.height}px`,
          })),
        },
      ]);

      const results: Array<GeneratedAssetItem | null> = [];
      for (let idx = 0; idx < specsToRender.length; idx += 1) {
        if (epoch !== workflowEpochRef.current) return;
        const spec = specsToRender[idx];
        if (idx > 0) {
          await new Promise((resolve) => window.setTimeout(resolve, 450));
        }
        if (epoch !== workflowEpochRef.current) return;
        const rendered = await generateSingleResolution(
          spec.id,
          synthesis,
          lockedSeed,
          specToken,
          epoch,
        );
        results.push(rendered);
      }

      if (epoch !== workflowEpochRef.current) return;

      const newlyReady = results.filter((item): item is GeneratedAssetItem => Boolean(item));
      const allReady = [...existingReady, ...newlyReady];
      const failedCount = specsToRender.length - newlyReady.length;

      updateStepEntry(batchStepId, (prev) => ({
        ...prev,
        status: failedCount === specsToRender.length ? 'error' : 'done',
        title:
          failedCount === 0
            ? `Generated ${newlyReady.length} multi-resolution ${
                newlyReady.length === 1 ? 'format' : 'formats'
              }`
            : `Generated ${newlyReady.length} of ${specsToRender.length} formats`,
        summary:
          failedCount === 0
            ? `Anchored to seed ${lockedSeed}`
            : `${failedCount} upstream ${
                failedCount === 1 ? 'error' : 'errors'
              } — local proof ready`,
      }));

      setEntries((prev) => [
        ...prev,
        {
          id: makeEntryId('assistant-done'),
          clientMessageId: makeClientMessageId(),
          kind: 'assistant',
          intent: 'export_formats',
          text:
            failedCount === 0
              ? `All ${newlyReady.length} invitation ${
                  newlyReady.length === 1 ? 'format is' : 'formats are'
                } ready to download on the right. You can keep chatting here to ask questions, adjust wording, or generate another invitation.`
              : `${newlyReady.length} of ${specsToRender.length} formats finished. You can retry the rest or create typographic proofs on the right.`,
          actionHint: 'outputs_ready',
        },
      ]);

      notifyMobileCanvasUpdate();

      if (isSignedIn && user && allReady.length > 0) {
        await persistProjectToDatabase(synthesis, allReady);
      }
    },
    [
      assets,
      generateSingleResolution,
      isSignedIn,
      lockedSeed,
      notifyMobileCanvasUpdate,
      persistProjectToDatabase,
      selectedResolutions,
      setMobilePane,
      specToken,
      synthesis,
      updateStepEntry,
      user,
    ],
  );

  const handleApproveAndGenerate = useCallback(async () => {
    await exportFormats();
  }, [exportFormats]);

  const handleSendChatMessage = useCallback(
    async (rawMessage: string) => {
      const trimmed = rawMessage.trim();
      if (!trimmed) return;

      const epoch = workflowEpochRef.current;
      setRevisionError(null);
      setChatSending(true);

      const historySnapshot = entries
        .filter((e) => e.kind === 'user' || e.kind === 'assistant')
        .slice(-12)
        .map((e) => ({
          role: e.kind as 'user' | 'assistant',
          text: e.text,
        }));

      setEntries((prev) => [
        ...prev,
        {
          id: makeEntryId('user-chat'),
          clientMessageId: makeClientMessageId(),
          kind: 'user',
          text: trimmed,
        },
      ]);

      try {
        const { ok, data } = await sendChatTurnApi({
          message: trimmed,
          history: historySnapshot,
          currentSynthesis: synthesis,
          selectedResolutions,
          hasExports: assets.length > 0,
          avoid: buildAvoidPayload(),
        });

        if (epoch !== workflowEpochRef.current) return;

        if (!ok || !data.intent) {
          throw new Error(data.error || 'Could not process your message.');
        }

        setChatSending(false);

        if (data.intent === 'text_reply') {
          let subtitle: string | undefined;
          if (data.updatedCaption && synthesis) {
            setSynthesis((prev) =>
              prev ? { ...prev, invitationCaption: data.updatedCaption! } : prev,
            );
            setCaptionDirty(true);
            setHasUnsavedChanges(true);
            subtitle = 'Updated invitation wording in the Copy tab.';
          }

          setEntries((prev) => [
            ...prev,
            {
              id: makeEntryId('assistant-chat'),
              clientMessageId: makeClientMessageId(),
              kind: 'assistant',
              intent: 'text_reply',
              text: data.reply || 'Let me know what else you would like to work on.',
              subtitle,
            },
          ]);
          return;
        }

        if (data.intent === 'revise_current' && synthesis) {
          await handleRequestRevision(data.revisionFeedback || trimmed, {
            skipUserBubble: true,
          });
          return;
        }

        if (data.intent === 'export_formats' && synthesis) {
          const requestedIds = Array.isArray(data.requestedResolutionIds)
            ? data.requestedResolutionIds.filter((id) => Boolean(getResolutionById(id)))
            : [];
          const mergedIds =
            requestedIds.length > 0
              ? Array.from(new Set([...selectedResolutions, ...requestedIds]))
              : selectedResolutions;

          if (requestedIds.length > 0) {
            setSelectedResolutions(mergedIds);
            setSelectedPlatforms(derivePlatformsFromResolutions(mergedIds));
          }

          if (data.reply) {
            setEntries((prev) => [
              ...prev,
              {
                id: makeEntryId('assistant-export-ack'),
                clientMessageId: makeClientMessageId(),
                kind: 'assistant',
                intent: 'export_formats',
                text: data.reply!,
              },
            ]);
          }

          await exportFormats({
            resolutionIds: requestedIds.length > 0 ? requestedIds : mergedIds,
            appendToExisting: assets.length > 0,
            skipUserBubble: true,
          });
          return;
        }

        // generate_new_invite -> run the exact same invitation creation flow right in this chat!
        if (data.reply) {
          setEntries((prev) => [
            ...prev,
            {
              id: makeEntryId('assistant-new-ack'),
              clientMessageId: makeClientMessageId(),
              kind: 'assistant',
              intent: 'generate_new_invite',
              text: data.reply!,
            },
          ]);
        }

        const nextBrief = (data.newInviteBrief || trimmed).trim();
        await runInviteDraftingPipeline(nextBrief, {
          appendToThread: true,
          epoch,
          skipUserBubble: true,
        });
      } catch (error) {
        if (epoch !== workflowEpochRef.current) return;
        const msg = error instanceof Error ? error.message : 'Could not send message.';
        setChatSending(false);
        setRevisionError(msg);
      }
    },
    [
      assets.length,
      buildAvoidPayload,
      entries,
      exportFormats,
      handleRequestRevision,
      runInviteDraftingPipeline,
      selectedResolutions,
      synthesis,
    ],
  );

  const handleRenderLocalResolution = useCallback(
    (resolutionId: string) => {
      if (!synthesis) return;
      const spec = getResolutionById(resolutionId);
      if (!spec) return;

      const pngDataUrl = renderLocalResolutionProof({
        spec,
        onImageText: synthesis.onImageText,
        designDirectives: synthesis.designDirectives,
        seed: lockedSeed,
      });
      if (!pngDataUrl) return;

      const epoch = workflowEpochRef.current;
      setAssets((prev) =>
        prev.map((item) =>
          item.resolutionId === resolutionId
            ? {
                ...item,
                imageUrl: pngDataUrl,
                imageKey: null,
                modelUsed: 'Studio Typographic Proof (Local PNG)',
                status: 'ready',
                errorMessage: undefined,
              }
            : item,
        ),
      );
      setHasUnsavedChanges(true);

      void (async () => {
        try {
          const uploaded = await uploadPngAssetApi(pngDataUrlToBlob(pngDataUrl));
          if (epoch !== workflowEpochRef.current) return;
          if (uploaded.ok && uploaded.data.imageKey && uploaded.data.previewUrl) {
            setAssets((prev) =>
              prev.map((item) =>
                item.resolutionId === resolutionId
                  ? {
                      ...item,
                      imageKey: uploaded.data.imageKey!,
                      imageUrl: uploaded.data.previewUrl!,
                    }
                  : item,
              ),
            );
          }
        } catch {
          // persistProjectToDatabase retries upload if saved before completion
        }
      })();
    },
    [lockedSeed, synthesis],
  );

  const handleRenderAllLocalFallbacks = useCallback(() => {
    if (!synthesis) return;
    const epoch = workflowEpochRef.current;
    const generatedPairs: Array<{ resolutionId: string; dataUrl: string }> = [];

    setAssets((prev) =>
      prev.map((item) => {
        if (item.status === 'ready') return item;
        const spec = getResolutionById(item.resolutionId);
        if (!spec) return item;
        const dataUrl = renderLocalResolutionProof({
          spec,
          onImageText: synthesis.onImageText,
          designDirectives: synthesis.designDirectives,
          seed: lockedSeed,
        });
        if (dataUrl) {
          generatedPairs.push({ resolutionId: item.resolutionId, dataUrl });
        }
        return {
          ...item,
          imageUrl: dataUrl,
          imageKey: null,
          modelUsed: 'Studio Typographic Proof (Local PNG)',
          status: 'ready',
          errorMessage: undefined,
        };
      }),
    );
    setHasUnsavedChanges(true);

    void (async () => {
      for (const pair of generatedPairs) {
        if (epoch !== workflowEpochRef.current) return;
        try {
          const uploaded = await uploadPngAssetApi(pngDataUrlToBlob(pair.dataUrl));
          if (epoch !== workflowEpochRef.current) return;
          if (uploaded.ok && uploaded.data.imageKey && uploaded.data.previewUrl) {
            setAssets((prev) =>
              prev.map((item) =>
                item.resolutionId === pair.resolutionId
                  ? {
                      ...item,
                      imageKey: uploaded.data.imageKey!,
                      imageUrl: uploaded.data.previewUrl!,
                    }
                  : item,
              ),
            );
          }
        } catch {
          // persistProjectToDatabase retries upload on save
        }
      }
    })();
  }, [lockedSeed, synthesis]);

  const handleCaptionChange = useCallback((caption: string) => {
    setSynthesis((prev) => (prev ? { ...prev, invitationCaption: caption } : prev));
    setCaptionDirty(true);
    setHasUnsavedChanges(true);
  }, []);

  useEffect(() => {
    if (!isSignedIn || !user || !savedProjectId) return;
    const allPersistable = extractPersistableMessages(entries);
    const unsynced = allPersistable.filter(
      (msg) => !syncedMessageIdsRef.current.has(msg.clientMessageId),
    );
    if (unsynced.length === 0) return;

    if (messageSyncTimerRef.current !== null) {
      window.clearTimeout(messageSyncTimerRef.current);
    }

    const projectIdAtSchedule = savedProjectId;
    const uidAtSchedule = user.uid;
    const batch = unsynced.slice(0, 50);

    messageSyncTimerRef.current = window.setTimeout(() => {
      messageSyncTimerRef.current = null;
      void (async () => {
        try {
          const ok = await appendProjectMessagesFirestore(uidAtSchedule, projectIdAtSchedule, batch);
          if (ok) {
            for (const msg of batch) {
              syncedMessageIdsRef.current.add(msg.clientMessageId);
            }
          }
        } catch {
          // Non-fatal background message sync failure
        }
      })();
    }, 1000);

    return () => {
      if (messageSyncTimerRef.current !== null) {
        window.clearTimeout(messageSyncTimerRef.current);
        messageSyncTimerRef.current = null;
      }
    };
  }, [entries, isSignedIn, savedProjectId, user]);

  const handleNewInvitation = useCallback(() => {
    workflowEpochRef.current += 1;
    syncedMessageIdsRef.current = new Set();
    setWorkspaceMode('home');
    setActiveChatKey('new');
    setActiveHistoricalProject(null);
    setEntries([]);
    setRawPrompt('');
    setValidation(null);
    setBriefApiError(null);
    setRetryableFailure(null);
    setAnalyzingBrief(false);
    setSynthesizing(false);
    setRevising(false);
    setChatSending(false);
    setMoodboardLoading(false);
    setSynthesis(null);
    setSpecToken(null);
    setQuestions([]);
    setAssets([]);
    setRevisions([]);
    setMoodboardUrl(null);
    setMoodboardKey(null);
    setMoodboardError(null);
    setRevisionError(null);
    setSavedProjectId(null);
    setSaveError(null);
    setCaptionDirty(false);
    setHasUnsavedChanges(false);
    setMobileCanvasHasUpdate(false);
    setGreetingIndex((prev) => (prev + 1) % HOME_GREETINGS.length);
  }, []);

  const hydrateWorkspaceFromProject = useCallback(
    (project: StudioProjectRecord) => {
      setActiveHistoricalProject(project);
      setActiveChatKey(`project-${project.id}`);
      setWorkspaceMode('conversation');
      setMobilePane('canvas');
      setAnalyzingBrief(false);
      setSynthesizing(false);
      setRevising(false);
      setChatSending(false);
      setRetryableFailure(null);
      setRawPrompt(project.rawPrompt);
      const loadedResolutions = project.selectedResolutions?.length
        ? project.selectedResolutions
        : project.assets.map((a) => a.resolutionId);
      const validPlatformIds = new Set<PlatformId>(PLATFORMS.map((p) => p.id));
      const parsedPlatforms = (project.selectedPlatforms || []).filter((id): id is PlatformId =>
        validPlatformIds.has(id as PlatformId),
      );
      const derivedPlatforms = derivePlatformsFromResolutions(loadedResolutions);
      setSelectedResolutions(loadedResolutions);
      setSelectedPlatforms(
        derivedPlatforms.length > 0
          ? derivedPlatforms
          : parsedPlatforms.length > 0
            ? parsedPlatforms
            : ['instagram'],
      );
      setSynthesis({
        title: project.title,
        concept: project.designDirectives?.concept,
        direction: project.designDirectives?.direction,
        energy: project.designDirectives?.energy,
        deSlopedPrompt: project.deSlopedPrompt,
        moodboardPrompt: project.moodboardPrompt,
        invitationCaption: project.invitationCaption,
        designDirectives: project.designDirectives,
        onImageText: project.onImageText,
        providerUsed: 'Saved Project',
      });
      setQuestions(
        (project.clarifications || []).map((c) => ({
          id: c.id,
          dimension: (c.dimension as ClarificationQuestion['dimension']) || 'visual_vibe',
          label: c.dimension,
          question: c.question,
          placeholder: '',
          answer: c.answer,
          skipped: c.skipped,
        })),
      );
      setLockedSeed(project.lockedSeed);
      setSpecToken(null);
      setMoodboardUrl(project.moodboardUrl);
      setMoodboardKey(project.moodboardKey ?? null);
      setMoodboardModel('Saved Studio Proof');
      setMoodboardLoading(false);
      setMoodboardError(null);
      setRevisions(project.revisions || []);
      setAssets(project.assets.map((a) => ({ ...a, status: 'ready' as const })));
      const projectIdStr = String(project.id || '').trim() || null;
      setSavedProjectId(projectIdStr);
      if (projectIdStr) {
        refreshedSignedUrlProjectIdsRef.current.delete(projectIdStr);
      }
      setSaveError(null);
      setRevisionError(null);
      setCaptionDirty(false);
      setHasUnsavedChanges(false);
      setCanvasTab(project.assets.length > 0 ? 'outputs' : 'moodboard');
      const thread = buildHistoryThreadFromProject(project);
      syncedMessageIdsRef.current = new Set(
        (project.messages || []).map((m) => m.clientMessageId),
      );
      for (const entry of thread) {
        if ((entry.kind === 'user' || entry.kind === 'assistant') && !project.messages?.length) {
          // Synthetic fallback thread entries are marked synced so opening legacy projects doesn't rewrite history
          syncedMessageIdsRef.current.add(entry.clientMessageId || entry.id);
        }
      }
      setEntries(thread);
    },
    [setMobilePane],
  );

  const handleOpenSavedProject = useCallback(
    async (summary: StudioProjectSummary) => {
      if (!user) return;
      const epoch = workflowEpochRef.current + 1;
      workflowEpochRef.current = epoch;

      const detailCacheKey = `project:${summary.id}`;
      // Cached detail is valid for 10 min (well under 15-min signed URL expiry)
      const cached = getQueryCacheData<StudioProjectRecord>(detailCacheKey, 10 * 60 * 1000);
      if (cached) {
        hydrateWorkspaceFromProject(cached);
        return;
      }

      setActiveChatKey(`project-${summary.id}`);
      setWorkspaceMode('conversation');
      setMobilePane('canvas');
      setMoodboardLoading(true);
      setSaveError(null);

      try {
        const token = await getIdToken();
        if (!token || epoch !== workflowEpochRef.current) return;
        const loaded = await getProjectByIdFirestore(token, user.uid, summary.id);
        if (epoch !== workflowEpochRef.current) return;
        if (!loaded) {
          throw new Error('Could not load project details.');
        }
        setQueryCacheData(detailCacheKey, loaded);
        hydrateWorkspaceFromProject(loaded);
      } catch (error) {
        if (epoch !== workflowEpochRef.current) return;
        setMoodboardLoading(false);
        setSaveError(error instanceof Error ? error.message : 'Could not open project.');
      }
    },
    [getIdToken, hydrateWorkspaceFromProject, setMobilePane, user],
  );

  const handleRefreshExpiredImage = useCallback(() => {
    if (!isSignedIn || !user || !savedProjectId) return;
    if (refreshedSignedUrlProjectIdsRef.current.has(savedProjectId)) return;
    refreshedSignedUrlProjectIdsRef.current.add(savedProjectId);
    const targetId = savedProjectId;
    const targetUid = user.uid;
    const epoch = workflowEpochRef.current;

    void (async () => {
      try {
        const token = await getIdToken();
        if (!token || epoch !== workflowEpochRef.current) return;
        const refreshed = await getProjectByIdFirestore(token, targetUid, targetId);
        if (epoch !== workflowEpochRef.current || !refreshed) return;
        setQueryCacheData(`project:${targetId}`, refreshed);
        setMoodboardUrl(refreshed.moodboardUrl);
        setMoodboardKey(refreshed.moodboardKey ?? null);
        setRevisions(refreshed.revisions || []);
        setAssets((prev) =>
          prev.map((item) => {
            const match = refreshed.assets.find((a) => a.resolutionId === item.resolutionId);
            return match ? { ...item, imageUrl: match.imageUrl, imageKey: match.imageKey } : item;
          }),
        );
      } catch {
        // One-shot refresh failed; avoid retry loop
      }
    })();
  }, [getIdToken, isSignedIn, savedProjectId, user]);

  const handleDeleteSavedProject = useCallback(
    async (projectId: string) => {
      if (!user) return;
      const token = await getIdToken();
      if (!token) return;
      const deleted = await deleteProjectFirestore(token, user.uid, projectId);
      if (deleted && projectsCacheKey) {
        invalidateQueryCache(`project:${projectId}`);
        setQueryCacheData(
          projectsCacheKey,
          savedProjects.filter((p) => p.id !== projectId),
        );
        if (savedProjectId === projectId || activeHistoricalProject?.id === projectId) {
          handleNewInvitation();
        }
      }
    },
    [
      activeHistoricalProject?.id,
      getIdToken,
      handleNewInvitation,
      projectsCacheKey,
      savedProjectId,
      savedProjects,
      user,
    ],
  );

  const handleReusePrompt = useCallback(() => {
    const copiedPrompt = activeHistoricalProject?.rawPrompt || rawPrompt;
    handleNewInvitation();
    setRawPrompt(copiedPrompt);
  }, [activeHistoricalProject?.rawPrompt, handleNewInvitation, rawPrompt]);

  const isHistoricalView = Boolean(activeHistoricalProject);
  const generatingAssets = assets.some((a) => a.status === 'queued' || a.status === 'generating');
  const hasPendingClarification = entries.some(
    (entry) => entry.kind === 'clarification' && !entry.submitted,
  );
  // Chat remains open after generation (only paused briefly while an AI/render step is actively running)
  const canChat =
    !analyzingBrief &&
    !synthesizing &&
    !revising &&
    !chatSending &&
    !generatingAssets &&
    !hasPendingClarification;
  const canApproveMoodboard = canChat && Boolean(synthesis) && assets.length === 0;

  const missingSelectedResolutionIds = useMemo(() => {
    if (assets.length === 0) return [];
    const existingIds = new Set(assets.map((a) => a.resolutionId));
    return selectedResolutions.filter((id) => !existingIds.has(id));
  }, [assets, selectedResolutions]);

  const handleExportMissingFormats = useCallback(async () => {
    if (missingSelectedResolutionIds.length === 0) return;
    await exportFormats({
      resolutionIds: missingSelectedResolutionIds,
      appendToExisting: true,
      skipUserBubble: false,
    });
  }, [exportFormats, missingSelectedResolutionIds]);

  const draftingProgress = useMemo(() => {
    const lastErrorStep = [...entries]
      .reverse()
      .find(
        (entry): entry is StepProgressEntry => entry.kind === 'step' && entry.status === 'error',
      );

    let errorStage: DraftingStageId | null = null;
    if (lastErrorStep) {
      if (lastErrorStep.id.startsWith('step-clarify')) errorStage = 'brief';
      else if (lastErrorStep.id.startsWith('step-synth')) errorStage = 'direction';
      else if (lastErrorStep.id.startsWith('step-mb') || lastErrorStep.id.startsWith('step-rev')) {
        errorStage = 'moodboard';
      } else if (lastErrorStep.id.startsWith('step-batch')) errorStage = 'export';
    } else if (moodboardError) {
      errorStage = 'moodboard';
    }

    const errorDetail =
      lastErrorStep?.details.find((d) => d.label === 'Error')?.value || moodboardError || null;

    return deriveDraftingProgress({
      analyzingBrief,
      hasPendingClarification,
      synthesizing,
      hasSynthesis: Boolean(synthesis),
      moodboardLoading,
      revising,
      hasMoodboard: Boolean(moodboardUrl),
      assets,
      errorStage,
      errorMessage: errorDetail,
    });
  }, [
    entries,
    analyzingBrief,
    hasPendingClarification,
    synthesizing,
    synthesis,
    moodboardLoading,
    revising,
    moodboardUrl,
    moodboardError,
    assets,
  ]);

  const headerBreadcrumb =
    workspaceMode === 'spec'
      ? 'sys.md Spec'
      : workspaceMode === 'conversation'
        ? synthesis?.title || 'Drafting invitation'
        : null;

  return {
    authError,
    workspaceMode,
    setWorkspaceMode,
    desktopSidebarOpen,
    setDesktopSidebarOpen,
    mobileSidebarOpen,
    setMobileSidebarOpen,
    mobilePane,
    setMobilePane,
    mobileCanvasHasUpdate,
    greeting: HOME_GREETINGS[greetingIndex],
    headerBreadcrumb,
    savedProjects,
    loadingProjects,
    activeChatKey,
    activeHistoricalProject,
    isHistoricalView,
    entries,
    canvasTab,
    setCanvasTab,
    rawPrompt,
    setRawPrompt: (val: string) => {
      setRawPrompt(val);
      if (validation) setValidation(null);
    },
    selectedPlatforms,
    selectedResolutions,
    selectedResolutionSpecs,
    missingSelectedResolutionIds,
    validation,
    analyzingBrief,
    briefApiError,
    retryableFailure,
    questions,
    setQuestionAnswer: (id: string, answer: string) =>
      setQuestions((prev) => prev.map((q) => (q.id === id ? { ...q, answer } : q))),
    toggleQuestionSkip: (id: string) =>
      setQuestions((prev) => prev.map((q) => (q.id === id ? { ...q, skipped: !q.skipped } : q))),
    synthesizing,
    synthesis,
    specToken,
    lockedSeed,
    moodboardUrl,
    moodboardKey,
    moodboardModel,
    moodboardLoading,
    moodboardError,
    revising,
    chatSending,
    revisionError,
    revisions,
    assets,
    savedProjectId,
    savingProject,
    saveError,
    captionDirty,
    hasUnsavedChanges,
    canChat,
    canApproveMoodboard,
    draftingProgress,
    lightbox,
    setLightbox,
    handleTogglePlatform,
    handleSelectPlatform,
    handleToggleResolution,
    handleStartBrief,
    handleRetryFailedStep,
    runSynthesisFlow,
    fetchMoodboardImage,
    handleRequestRevision,
    handleSendChatMessage,
    handleRenderLocalMoodboard,
    generateSingleResolution,
    persistProjectToDatabase,
    handleApproveAndGenerate,
    handleExportMissingFormats,
    handleRenderLocalResolution,
    handleRenderAllLocalFallbacks,
    handleCaptionChange,
    handleOpenSavedProject,
    handleRefreshExpiredImage,
    handleDeleteSavedProject,
    handleNewInvitation,
    handleReusePrompt,
  };
}
