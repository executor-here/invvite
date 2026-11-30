export type DraftingStageId = 'brief' | 'direction' | 'moodboard' | 'export';

export type DraftingStepState = 'completed' | 'active' | 'upcoming' | 'error';

export interface DraftingStepItem {
  id: DraftingStageId;
  number: string;
  label: string;
  state: DraftingStepState;
}

export interface DraftingStageCopyMap {
  brief: string;
  brief_clarify: string;
  direction: string;
  moodboard: string;
  moodboard_revising: string;
  moodboard_ready: string;
  export: string;
  export_done: string;
  error: string;
}

export const DRAFTING_STAGES: ReadonlyArray<{
  id: DraftingStageId;
  number: string;
  label: string;
}> = [
  { id: 'brief', number: '01', label: 'Reading brief' },
  { id: 'direction', number: '02', label: 'Art direction' },
  { id: 'moodboard', number: '03', label: 'Moodboard' },
  { id: 'export', number: '04', label: 'Export' },
];

export const STAGE_COPY: DraftingStageCopyMap = {
  brief: 'Checking what we still need to know.',
  brief_clarify: 'Answer a few quick details below to shape the direction.',
  direction: 'Choosing type, palette and mood.',
  moodboard: 'Sketching a few directions.',
  moodboard_revising: 'Updating the moodboard with your notes.',
  moodboard_ready: 'Moodboard ready for review.',
  export: 'Rendering your selected invitation formats.',
  export_done: 'Your invitation formats are ready to download.',
  error: 'Something interrupted this step — try again below.',
};

const DIMENSION_LABELS: Record<string, string> = {
  date: 'Date & time',
  date_time: 'Date & time',
  datetime: 'Date & time',
  time: 'Time',
  venue: 'Venue',
  location: 'Venue',
  tone: 'Tone',
  visual_vibe: 'Visual vibe',
  vibe: 'Visual vibe',
  style: 'Visual vibe',
  audience: 'Audience',
  guests: 'Guests',
  guest_count: 'Guest count',
  dress_code: 'Dress code',
  rsvp: 'RSVP',
};

export function formatDimensionLabel(rawKey: string): string {
  const normalized = rawKey.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (!normalized) return 'Detail';
  if (DIMENSION_LABELS[normalized]) {
    return DIMENSION_LABELS[normalized];
  }
  const words = normalized.split('_').filter(Boolean);
  if (words.length === 0) return 'Detail';
  const joined = words.join(' ');
  return joined.charAt(0).toUpperCase() + joined.slice(1);
}

export function dedupeDimensionLabels(rawKeys: ReadonlyArray<string>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const key of rawKeys) {
    const label = formatDimensionLabel(key);
    const dedupeKey = label.toLowerCase();
    if (!seen.has(dedupeKey)) {
      seen.add(dedupeKey);
      result.push(label);
    }
  }
  return result;
}

export interface DraftingProgressInput {
  analyzingBrief: boolean;
  hasPendingClarification: boolean;
  synthesizing: boolean;
  hasSynthesis: boolean;
  moodboardLoading: boolean;
  revising: boolean;
  hasMoodboard: boolean;
  assets: ReadonlyArray<{ status: string }>;
  errorStage?: DraftingStageId | null;
  errorMessage?: string | null;
}

export interface DraftingProgressState {
  steps: DraftingStepItem[];
  activeStage: DraftingStageId | null;
  isBusy: boolean;
  statusSentence: string;
}

export function deriveDraftingProgress(input: DraftingProgressInput): DraftingProgressState {
  const {
    analyzingBrief,
    hasPendingClarification,
    synthesizing,
    hasSynthesis,
    moodboardLoading,
    revising,
    hasMoodboard,
    assets,
    errorStage,
    errorMessage,
  } = input;

  const hasAssets = assets.length > 0;
  const generatingAssets = assets.some(
    (item) => item.status === 'queued' || item.status === 'generating',
  );
  const allAssetsErrored = hasAssets && assets.every((item) => item.status === 'error');

  let activeStage: DraftingStageId | null = 'brief';
  let isBusy = false;
  let statusSentence = STAGE_COPY.brief;
  const states: Record<DraftingStageId, DraftingStepState> = {
    brief: 'upcoming',
    direction: 'upcoming',
    moodboard: 'upcoming',
    export: 'upcoming',
  };

  if (analyzingBrief) {
    states.brief = 'active';
    activeStage = 'brief';
    isBusy = true;
    statusSentence = STAGE_COPY.brief;
  } else if (hasPendingClarification && !synthesizing && !hasSynthesis) {
    states.brief = 'active';
    activeStage = 'brief';
    isBusy = false;
    statusSentence = STAGE_COPY.brief_clarify;
  } else if (synthesizing) {
    states.brief = 'completed';
    states.direction = 'active';
    activeStage = 'direction';
    isBusy = true;
    statusSentence = STAGE_COPY.direction;
  } else if (hasSynthesis && (moodboardLoading || revising)) {
    states.brief = 'completed';
    states.direction = 'completed';
    states.moodboard = 'active';
    activeStage = 'moodboard';
    isBusy = true;
    statusSentence = revising ? STAGE_COPY.moodboard_revising : STAGE_COPY.moodboard;
  } else if (hasAssets && generatingAssets) {
    states.brief = 'completed';
    states.direction = 'completed';
    states.moodboard = 'completed';
    states.export = 'active';
    activeStage = 'export';
    isBusy = true;
    statusSentence = STAGE_COPY.export;
  } else if (hasAssets) {
    states.brief = 'completed';
    states.direction = 'completed';
    states.moodboard = 'completed';
    states.export = allAssetsErrored ? 'error' : 'completed';
    activeStage = allAssetsErrored ? 'export' : null;
    isBusy = false;
    statusSentence = allAssetsErrored ? STAGE_COPY.error : STAGE_COPY.export_done;
  } else if (hasSynthesis) {
    states.brief = 'completed';
    states.direction = 'completed';
    states.moodboard = hasMoodboard ? 'completed' : errorStage === 'moodboard' ? 'error' : 'active';
    activeStage = hasMoodboard ? null : 'moodboard';
    isBusy = false;
    statusSentence = hasMoodboard
      ? STAGE_COPY.moodboard_ready
      : errorMessage || STAGE_COPY.error;
  } else if (errorStage) {
    const stageOrder: DraftingStageId[] = ['brief', 'direction', 'moodboard', 'export'];
    const errIdx = stageOrder.indexOf(errorStage);
    stageOrder.forEach((stage, idx) => {
      if (idx < errIdx) states[stage] = 'completed';
      else if (idx === errIdx) states[stage] = 'error';
      else states[stage] = 'upcoming';
    });
    activeStage = errorStage;
    isBusy = false;
    statusSentence = errorMessage || STAGE_COPY.error;
  }

  return {
    steps: DRAFTING_STAGES.map((stage) => ({
      ...stage,
      state: states[stage.id],
    })),
    activeStage,
    isBusy,
    statusSentence,
  };
}
