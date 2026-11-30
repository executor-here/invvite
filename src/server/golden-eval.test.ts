import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { contrastRatio } from '../lib/contrast.ts';
import { findBannedTermViolation } from './banned-terms.ts';
import { formatDateLine, resolveDatesInBrief } from './calendar-context.ts';
import { isCreamAndOlivePalette, isNeonColor, paletteCollidesWithAvoid } from './palettes.ts';
import { compilePrompt, MAX_COMPILED_PROMPT_LENGTH } from './prompt-compiler.ts';
import { normalizeSynthesis, parseSynthesis } from './synthesis-schema.ts';

interface GoldenBrief {
  id: string;
  label: string;
  today: string;
  brief: string;
  expectedDateIso: string | null;
  expectedDateLine: string | null;
}

interface GoldenLlmFixture {
  raw: string | Record<string, unknown>;
  repairResponse?: string;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = path.join(__dirname, '__fixtures__');
const BRIEFS: GoldenBrief[] = JSON.parse(
  fs.readFileSync(path.join(FIXTURES_DIR, 'golden-briefs.json'), 'utf-8'),
);

function assertGoldenInvariants(params: {
  id: string;
  brief: GoldenBrief;
  synthesis: ReturnType<typeof normalizeSynthesis>['synthesis'];
  structured: ReturnType<typeof normalizeSynthesis>['structured'];
  paletteHexes: string[];
  avoidPalettes?: string[][];
}) {
  const { id, brief, structured, paletteHexes, avoidPalettes } = params;
  const prefix = `[brief ${id}]`;

  // 1. Exact weekday accuracy when expectedDateIso is present
  const resolvedDates = resolveDatesInBrief(brief.brief, new Date(`${brief.today}T12:00:00Z`));
  if (brief.expectedDateIso) {
    assert.equal(
      resolvedDates[0],
      brief.expectedDateIso,
      `${prefix} expected resolved ISO ${brief.expectedDateIso}, got ${resolvedDates[0]}`,
    );
    const expectedLine = formatDateLine(brief.expectedDateIso);
    assert.equal(
      structured.onImageText.dateLine,
      expectedLine,
      `${prefix} expected reconciled dateLine "${expectedLine}", got "${structured.onImageText.dateLine}"`,
    );
    if (brief.expectedDateLine) {
      assert.equal(structured.onImageText.dateLine, brief.expectedDateLine);
    }
  } else {
    assert.equal(resolvedDates.length, 0, `${prefix} expected no resolved dates`);
  }

  // 2. Exact 3-field onImageText within bounds
  assert.ok(structured.onImageText.headline.length >= 1 && structured.onImageText.headline.length <= 60);
  assert.ok(structured.onImageText.dateLine.length >= 1 && structured.onImageText.dateLine.length <= 40);
  assert.ok(structured.onImageText.venue.length >= 1 && structured.onImageText.venue.length <= 40);
  assert.deepEqual(Object.keys(structured.onImageText).sort(), ['dateLine', 'headline', 'venue']);

  // 3. Palette: 3-4 valid hexes, WCAG contrast >= 4.5, no cream+olive, no neon, no avoid collision
  assert.ok(paletteHexes.length >= 3 && paletteHexes.length <= 4, `${prefix} expected 3-4 hexes`);
  for (const hex of paletteHexes) {
    assert.match(hex, /^#[0-9A-F]{6}$/, `${prefix} invalid hex ${hex}`);
    assert.equal(isNeonColor(hex), false, `${prefix} neon hex ${hex} must be rejected`);
  }
  const cr = contrastRatio(paletteHexes[0], paletteHexes[1]);
  assert.ok(cr >= 4.5, `${prefix} ground/ink contrast ${cr.toFixed(2)} < 4.5`);
  assert.equal(isCreamAndOlivePalette(paletteHexes), false, `${prefix} cream+olive forbidden`);
  if (avoidPalettes?.length) {
    assert.equal(
      paletteCollidesWithAvoid(paletteHexes, avoidPalettes),
      false,
      `${prefix} palette collided with avoid list`,
    );
  }

  // 4. Compiled prompts (moodboard, 9:16, 16:9): <= 1200 chars, framing last, zero banned terms / No clauses
  const checks = [
    compilePrompt({
      fields: structured.image,
      energy: structured.energy,
      palette: paletteHexes,
      onImageText: structured.onImageText,
      kind: 'moodboard',
    }),
    compilePrompt({
      fields: structured.image,
      energy: structured.energy,
      palette: paletteHexes,
      onImageText: structured.onImageText,
      format: '9:16',
      kind: 'resolution',
    }),
    compilePrompt({
      fields: structured.image,
      energy: structured.energy,
      palette: paletteHexes,
      onImageText: structured.onImageText,
      format: '16:9',
      kind: 'resolution',
    }),
  ];

  for (const compiled of checks) {
    assert.ok(
      compiled.prompt.length <= MAX_COMPILED_PROMPT_LENGTH,
      `${prefix} prompt length ${compiled.prompt.length} exceeded ${MAX_COMPILED_PROMPT_LENGTH}`,
    );
    assert.ok(
      compiled.prompt.endsWith('framing.') ||
        compiled.prompt.endsWith('Overhead 4:3 studio flatlay moodboard, paper swatches and specimen.'),
      `${prefix} missing framing clause at end of prompt: ${compiled.prompt}`,
    );
    assert.equal(
      findBannedTermViolation(compiled.prompt),
      null,
      `${prefix} banned term leaked into prompt: ${findBannedTermViolation(compiled.prompt)}`,
    );
    assert.equal(
      /\bno\s+[a-z]/i.test(compiled.prompt),
      false,
      `${prefix} negation clause leaked into positive prompt: ${compiled.prompt}`,
    );
  }
}

test('offline golden-set eval: all 10 briefs pass weekday, palette, text, repair, and compiler invariants', async () => {
  assert.equal(BRIEFS.length, 10, 'Expected exactly 10 golden briefs');

  for (let idx = 0; idx < BRIEFS.length; idx += 1) {
    const brief = BRIEFS[idx];
    const fixturePath = path.join(FIXTURES_DIR, 'golden-llm-outputs', `${brief.id}.json`);
    const fixture: GoldenLlmFixture = JSON.parse(fs.readFileSync(fixturePath, 'utf-8'));

    let repairCalled = false;
    const { data: parsed } = await parseSynthesis(fixture.raw, {
      lockedSeed: 500000 + idx * 31,
      repairFn: fixture.repairResponse
        ? async () => {
            repairCalled = true;
            return fixture.repairResponse!;
          }
        : undefined,
    });

    if (brief.id === '07' || brief.id === '08') {
      assert.equal(repairCalled, true, `Expected 1-shot repair to fire for brief ${brief.id}`);
    }

    const normalized = normalizeSynthesis(parsed, {
      briefTexts: [brief.brief],
      lockedSeed: 500000 + idx * 31,
      providerUsed: 'golden-fixture',
      today: new Date(`${brief.today}T12:00:00Z`),
    });

    assertGoldenInvariants({
      id: brief.id,
      brief,
      synthesis: normalized.synthesis,
      structured: normalized.structured,
      paletteHexes: normalized.paletteHexes,
    });
  }
});

test('golden-set avoid collision cases: normalizeSynthesis swaps colliding palettes away from avoid list', async () => {
  const brief01 = BRIEFS[0];
  const brief09 = BRIEFS[8];
  const fixture01: GoldenLlmFixture = JSON.parse(
    fs.readFileSync(path.join(FIXTURES_DIR, 'golden-llm-outputs', '01.json'), 'utf-8'),
  );
  const fixture09: GoldenLlmFixture = JSON.parse(
    fs.readFileSync(path.join(FIXTURES_DIR, 'golden-llm-outputs', '09.json'), 'utf-8'),
  );

  // Case 1: Brief 01 raw palette collides with avoidPalettes -> must be swapped to non-colliding accessible palette
  const avoidCase1 = [['#F5EFE6', '#1C1A19', '#8E2B2B', '#C78B45']];
  const parsed1 = await parseSynthesis(fixture01.raw, {
    lockedSeed: 610001,
    avoidPalettes: avoidCase1,
  });
  const norm1 = normalizeSynthesis(parsed1.data, {
    briefTexts: [brief01.brief],
    lockedSeed: 610001,
    providerUsed: 'golden-fixture',
    today: new Date(`${brief01.today}T12:00:00Z`),
    avoidPalettes: avoidCase1,
  });
  assertGoldenInvariants({
    id: 'avoid-01',
    brief: brief01,
    synthesis: norm1.synthesis,
    structured: norm1.structured,
    paletteHexes: norm1.paletteHexes,
    avoidPalettes: avoidCase1,
  });

  // Case 2: Brief 09 raw palette shares 2 colors with avoidPalettes -> must be swapped to non-colliding quiet palette
  const avoidCase2 = [['#F7F5F2', '#1C2430', '#991B1B']];
  const parsed2 = await parseSynthesis(fixture09.raw, {
    lockedSeed: 610002,
    avoidPalettes: avoidCase2,
  });
  const norm2 = normalizeSynthesis(parsed2.data, {
    briefTexts: [brief09.brief],
    lockedSeed: 610002,
    providerUsed: 'golden-fixture',
    today: new Date(`${brief09.today}T12:00:00Z`),
    avoidPalettes: avoidCase2,
  });
  assertGoldenInvariants({
    id: 'avoid-09',
    brief: brief09,
    synthesis: norm2.synthesis,
    structured: norm2.structured,
    paletteHexes: norm2.paletteHexes,
    avoidPalettes: avoidCase2,
  });
});
