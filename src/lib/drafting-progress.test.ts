import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STAGE_COPY,
  dedupeDimensionLabels,
  deriveDraftingProgress,
  formatDimensionLabel,
} from './drafting-progress';

test('formatDimensionLabel maps raw keys to human labels', () => {
  assert.equal(formatDimensionLabel('visual_vibe'), 'Visual vibe');
  assert.equal(formatDimensionLabel('date'), 'Date & time');
  assert.equal(formatDimensionLabel('venue'), 'Venue');
  assert.equal(formatDimensionLabel('tone'), 'Tone');
  assert.equal(formatDimensionLabel('audience'), 'Audience');
  assert.equal(formatDimensionLabel('color_palette'), 'Color palette');
  assert.equal(formatDimensionLabel(''), 'Detail');
});

test('dedupeDimensionLabels deduplicates mapped human labels while preserving order', () => {
  assert.deepEqual(
    dedupeDimensionLabels(['visual_vibe', 'vibe', 'date', 'date_time', 'venue', 'tone']),
    ['Visual vibe', 'Date & time', 'Venue', 'Tone'],
  );
});

test('deriveDraftingProgress tracks Reading brief active state with busy spinner', () => {
  const result = deriveDraftingProgress({
    analyzingBrief: true,
    hasPendingClarification: false,
    synthesizing: false,
    hasSynthesis: false,
    moodboardLoading: false,
    revising: false,
    hasMoodboard: false,
    assets: [],
  });

  assert.equal(result.activeStage, 'brief');
  assert.equal(result.isBusy, true);
  assert.equal(result.statusSentence, STAGE_COPY.brief);
  assert.deepEqual(
    result.steps.map((s) => s.state),
    ['active', 'upcoming', 'upcoming', 'upcoming'],
  );
});

test('deriveDraftingProgress pauses spinner while waiting for clarification answers', () => {
  const result = deriveDraftingProgress({
    analyzingBrief: false,
    hasPendingClarification: true,
    synthesizing: false,
    hasSynthesis: false,
    moodboardLoading: false,
    revising: false,
    hasMoodboard: false,
    assets: [],
  });

  assert.equal(result.activeStage, 'brief');
  assert.equal(result.isBusy, false);
  assert.equal(result.statusSentence, STAGE_COPY.brief_clarify);
  assert.deepEqual(
    result.steps.map((s) => s.state),
    ['active', 'upcoming', 'upcoming', 'upcoming'],
  );
});

test('deriveDraftingProgress advances through Art direction, Moodboard, and Export', () => {
  const direction = deriveDraftingProgress({
    analyzingBrief: false,
    hasPendingClarification: false,
    synthesizing: true,
    hasSynthesis: false,
    moodboardLoading: false,
    revising: false,
    hasMoodboard: false,
    assets: [],
  });
  assert.equal(direction.activeStage, 'direction');
  assert.equal(direction.isBusy, true);
  assert.equal(direction.statusSentence, STAGE_COPY.direction);
  assert.deepEqual(
    direction.steps.map((s) => s.state),
    ['completed', 'active', 'upcoming', 'upcoming'],
  );

  const moodboard = deriveDraftingProgress({
    analyzingBrief: false,
    hasPendingClarification: false,
    synthesizing: false,
    hasSynthesis: true,
    moodboardLoading: true,
    revising: false,
    hasMoodboard: false,
    assets: [],
  });
  assert.equal(moodboard.activeStage, 'moodboard');
  assert.equal(moodboard.isBusy, true);
  assert.equal(moodboard.statusSentence, STAGE_COPY.moodboard);
  assert.deepEqual(
    moodboard.steps.map((s) => s.state),
    ['completed', 'completed', 'active', 'upcoming'],
  );

  const exporting = deriveDraftingProgress({
    analyzingBrief: false,
    hasPendingClarification: false,
    synthesizing: false,
    hasSynthesis: true,
    moodboardLoading: false,
    revising: false,
    hasMoodboard: true,
    assets: [{ status: 'generating' }],
  });
  assert.equal(exporting.activeStage, 'export');
  assert.equal(exporting.isBusy, true);
  assert.equal(exporting.statusSentence, STAGE_COPY.export);
  assert.deepEqual(
    exporting.steps.map((s) => s.state),
    ['completed', 'completed', 'completed', 'active'],
  );

  const finished = deriveDraftingProgress({
    analyzingBrief: false,
    hasPendingClarification: false,
    synthesizing: false,
    hasSynthesis: true,
    moodboardLoading: false,
    revising: false,
    hasMoodboard: true,
    assets: [{ status: 'ready' }],
  });
  assert.equal(finished.activeStage, null);
  assert.equal(finished.isBusy, false);
  assert.equal(finished.statusSentence, STAGE_COPY.export_done);
  assert.deepEqual(
    finished.steps.map((s) => s.state),
    ['completed', 'completed', 'completed', 'completed'],
  );
});
