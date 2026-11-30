import assert from 'node:assert/strict';
import test from 'node:test';
import { BANNED_PROMPT_TERMS, findBannedTermViolation } from './banned-terms.ts';
import { compilePrompt, MAX_COMPILED_PROMPT_LENGTH } from './prompt-compiler.ts';

const BASE_FIELDS = {
  subject: 'Hand-carved linocut fig branch occupying half the canvas',
  composition: 'Asymmetric Swiss poster grid with generous quiet outer margins',
  materials: 'Uncoated 300gsm cotton rag stock and matte carbon black relief ink',
  lighting: 'Even overhead archival studio daylight with subtle paper grain',
};

const BASE_TEXT = {
  headline: 'Maya Turns 30',
  dateLine: 'Saturday, November 28',
  venue: 'Greenhouse Studio',
};

test('compilePrompt stays <= 1200 chars, ends with framing, and never contains banned terms or No clauses', () => {
  const result = compilePrompt({
    fields: {
      subject: 'Hand-carved linocut fig branch with neon gradients and glossy 3D balloons. No confetti bursts or sparkles.',
      composition: 'Asymmetric poster grid without lens flares or chrome spheres',
      materials: 'Cotton rag stock, avoid glassmorphism and golden swirls',
      lighting: 'Soft directional daylight, no airbrushed skin',
    },
    energy: 'warm',
    palette: ['#FDF3E7', '#2B1810', '#C4532D'],
    onImageText: BASE_TEXT,
    format: '9:16',
    kind: 'resolution',
    includeOnImageText: true,
  });

  assert.ok(result.prompt.length <= MAX_COMPILED_PROMPT_LENGTH);
  assert.ok(
    result.prompt.endsWith('Vertical 9:16 full-bleed edge-to-edge poster framing.'),
    `expected prompt to end with framing, got: ${result.prompt}`,
  );
  assert.equal(findBannedTermViolation(result.prompt), null);
  for (const term of BANNED_PROMPT_TERMS) {
    assert.equal(
      result.prompt.toLowerCase().includes(term.toLowerCase()),
      false,
      `prompt unexpectedly included banned term: ${term}`,
    );
  }
  assert.ok(result.negativePrompt.includes('confetti bursts'));
  assert.ok(result.prompt.includes('Maya Turns 30'));
});

test('compilePrompt reserves negative space when includeOnImageText is false', () => {
  const result = compilePrompt({
    fields: BASE_FIELDS,
    energy: 'quiet',
    palette: ['#F5F7FA', '#16243B', '#4B6B94'],
    onImageText: BASE_TEXT,
    format: '16:9',
    kind: 'resolution',
    includeOnImageText: false,
  });

  assert.ok(result.prompt.includes('Clean uncluttered negative space reserved for typography.'));
  assert.equal(result.prompt.includes('Maya Turns 30'), false);
  assert.ok(result.prompt.endsWith('Widescreen 16:9 full-bleed edge-to-edge banner framing.'));
});

test('compilePrompt trims long fields at word boundaries and drops sections cleanly without exceeding 1200 chars', () => {
  const longText = 'Editorial letterpress botanical woodblock illustration '.repeat(25);
  const result = compilePrompt({
    fields: {
      subject: longText,
      composition: longText,
      materials: longText,
      lighting: longText,
    },
    energy: 'loud',
    palette: ['#FFF5E4', '#141414', '#E03121', '#1D4ED8'],
    onImageText: BASE_TEXT,
    format: '3:4',
    kind: 'resolution',
  });

  assert.ok(result.prompt.length <= MAX_COMPILED_PROMPT_LENGTH);
  assert.ok(result.prompt.endsWith('Portrait 3:4 full-bleed edge-to-edge poster framing.'));
});

test('compilePrompt compiles moodboard flatlay with 4:3 framing', () => {
  const result = compilePrompt({
    fields: BASE_FIELDS,
    energy: 'warm',
    palette: ['#FDF3E7', '#2B1810', '#C4532D'],
    onImageText: BASE_TEXT,
    kind: 'moodboard',
  });

  assert.ok(result.prompt.endsWith('Overhead 4:3 studio flatlay moodboard, paper swatches and specimen.'));
  assert.ok(result.prompt.includes('Palette: #FDF3E7, #2B1810, #C4532D.'));
});
