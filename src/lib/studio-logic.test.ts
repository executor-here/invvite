import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildClarificationPayload,
  buildPollinationsImageUrl,
  generateDeterministicSeed,
  getUnlockedResolutions,
  isSafeImageUrl,
  sanitizeDownloadFilename,
  shouldSkipClarificationStep,
  togglePlatformSelection,
  toggleResolutionSelection,
  validateBriefStep,
  type ClarificationQuestion,
} from './studio-logic';

test('selecting a platform unlocks its resolutions and selects defaults; unselecting clears them', () => {
  const afterSelect = togglePlatformSelection([], [], 'instagram');
  assert.deepEqual(afterSelect.platforms, ['instagram']);
  assert.deepEqual(afterSelect.resolutions, ['ig-story', 'ig-square']);

  const unlocked = getUnlockedResolutions(afterSelect.platforms);
  assert.equal(unlocked.length, 3);
  assert.deepEqual(
    unlocked.map((r) => r.aspectRatio),
    ['9:16', '1:1', '3:4'],
  );

  const afterAddingPortrait = toggleResolutionSelection(afterSelect.resolutions, 'ig-portrait');
  assert.deepEqual(afterAddingPortrait, ['ig-story', 'ig-square', 'ig-portrait']);

  const afterDeselect = togglePlatformSelection(
    afterSelect.platforms,
    afterAddingPortrait,
    'instagram',
  );
  assert.deepEqual(afterDeselect.platforms, []);
  assert.deepEqual(afterDeselect.resolutions, []);
});

test('brief validation enforces non-empty prompt and selected resolutions', () => {
  const emptyCheck = validateBriefStep('hi', [], []);
  assert.equal(emptyCheck.valid, false);
  assert.ok(emptyCheck.promptError);
  assert.ok(emptyCheck.platformError);

  const missingResolution = validateBriefStep(
    'Autumn ceramics gallery reception in Kyoto',
    ['instagram'],
    [],
  );
  assert.equal(missingResolution.valid, false);
  assert.ok(missingResolution.resolutionError);

  const validCheck = validateBriefStep(
    'Autumn ceramics gallery reception in Kyoto',
    ['instagram'],
    ['ig-story'],
  );
  assert.equal(validCheck.valid, true);
});

test('clarification payload excludes skipped and blank questions, and empty array skips step', () => {
  assert.equal(shouldSkipClarificationStep([]), true);

  const questions: ClarificationQuestion[] = [
    {
      id: 'q1',
      dimension: 'date',
      label: 'Date & Time',
      question: 'When is the event?',
      placeholder: 'Friday Nov 14, 7pm',
      answer: 'Friday Nov 14 at 19:00',
      skipped: false,
    },
    {
      id: 'q2',
      dimension: 'venue',
      label: 'Venue',
      question: 'Where is it hosted?',
      placeholder: 'Studio loft',
      answer: 'Ignored because skipped',
      skipped: true,
    },
    {
      id: 'q3',
      dimension: 'tone',
      label: 'Tone',
      question: 'What tone fits?',
      placeholder: 'Quiet editorial',
      answer: '   ',
      skipped: false,
    },
  ];

  assert.equal(shouldSkipClarificationStep(questions), false);
  const merged = buildClarificationPayload(questions);
  assert.deepEqual(merged, [
    {
      dimension: 'date',
      question: 'When is the event?',
      answer: 'Friday Nov 14 at 19:00',
    },
  ]);
});

test('download filename sanitizer produces clean png filenames', () => {
  assert.equal(
    sanitizeDownloadFilename('Structural Light: Opening!', 'Instagram', 'Story', '9:16'),
    'structural-light-opening-instagram-story-9x16.png',
  );
});

test('safe image URL check blocks javascript and allows trusted asset/image data URLs', () => {
  assert.equal(isSafeImageUrl('/src/assets/images/test.jpg'), true);
  assert.equal(isSafeImageUrl('data:image/png;base64,iVBORw0KGgo='), true);
  assert.equal(isSafeImageUrl('https://gen.pollinations.ai/image/test'), true);
  assert.equal(isSafeImageUrl('javascript:alert(1)'), false);
  assert.equal(isSafeImageUrl('data:text/html,<script>alert(1)</script>'), false);
});

test('Pollinations URL builder locks seed, dimensions, and rejects disallowed hosts', () => {
  const seed = generateDeterministicSeed('Structural Light Opening');
  assert.ok(seed >= 100000 && seed <= 999999);

  const built = buildPollinationsImageUrl({
    baseUrl: 'https://gen.pollinations.ai',
    prompt: 'Swiss grid exhibition poster',
    model: 'mai-2.7-flash',
    width: 768,
    height: 1344,
    seed,
    referenceImageUrl: 'https://gen.pollinations.ai/image/moodboard?seed=123',
  });

  const parsed = new URL(built);
  assert.equal(parsed.hostname, 'gen.pollinations.ai');
  assert.equal(parsed.searchParams.get('model'), 'mai-2.7-flash');
  assert.equal(parsed.searchParams.get('seed'), String(seed));
  assert.equal(parsed.searchParams.get('width'), '768');
  assert.equal(parsed.searchParams.get('height'), '1344');
  assert.equal(parsed.searchParams.get('nologo'), 'true');
  assert.ok(parsed.searchParams.get('image')?.startsWith('https://gen.pollinations.ai/'));

  assert.throws(() =>
    buildPollinationsImageUrl({
      baseUrl: 'http://169.254.169.254',
      prompt: 'test',
      model: 'mai-2.7-flash',
      width: 512,
      height: 512,
      seed: 123456,
    }),
  );
});
