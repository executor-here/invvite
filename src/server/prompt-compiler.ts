import { RENDER_TEXT_IN_IMAGE } from '../lib/studio-logic.ts';
import {
  buildNegativePromptString,
  findBannedTermViolation,
  sanitizePositiveField,
} from './banned-terms.ts';
import type { EnergyLevel } from './palettes.ts';
import type { SpecImageFields, SpecOnImageText } from './spec-token.ts';

export const MAX_COMPILED_PROMPT_LENGTH = 1200;

export type CompileKind = 'moodboard' | 'resolution';
export type PromptAspectRatio = '9:16' | '1:1' | '3:4' | '16:9' | '4:3';

export interface CompilePromptInput {
  fields: SpecImageFields;
  energy: EnergyLevel;
  palette: string[];
  onImageText?: SpecOnImageText;
  format?: PromptAspectRatio;
  kind: CompileKind;
  includeOnImageText?: boolean;
}

export interface CompiledPromptResult {
  prompt: string;
  negativePrompt: string;
  dropped: string[];
}

const ENERGY_DESCRIPTORS: Record<EnergyLevel, string> = {
  quiet: 'Restrained quiet editorial mood, generous margins.',
  warm: 'Warm tactile craft, inviting handmade print feel.',
  loud: 'Bold expressive poster impact, crisp high-contrast ink.',
};

const FORMAT_FRAMING: Record<PromptAspectRatio, string> = {
  '4:3': 'Overhead 4:3 studio flatlay moodboard, paper swatches and specimen.',
  '9:16': 'Vertical 9:16 full-bleed edge-to-edge poster framing.',
  '1:1': 'Square 1:1 full-bleed edge-to-edge poster framing.',
  '3:4': 'Portrait 3:4 full-bleed edge-to-edge poster framing.',
  '16:9': 'Widescreen 16:9 full-bleed edge-to-edge banner framing.',
};

function trimAtWordBoundary(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const slice = clean.slice(0, maxLen);
  const lastSpace = slice.lastIndexOf(' ');
  const candidate = lastSpace >= Math.floor(maxLen * 0.6) ? slice.slice(0, lastSpace) : slice;
  return candidate.replace(/[,;:\-\s]+$/, '').trim();
}

function ensureSentence(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

function buildPaletteSection(palette: string[]): string {
  const valid = palette
    .map((h) => h.trim().toUpperCase())
    .filter((h) => /^#[0-9A-F]{6}$/.test(h))
    .slice(0, 4);
  if (valid.length === 0) return '';
  return trimAtWordBoundary(`Palette: ${valid.join(', ')}.`, 70);
}

function buildTextSection(
  kind: CompileKind,
  includeOnImageText: boolean,
  onImageText?: SpecOnImageText,
): string {
  if (!includeOnImageText) {
    return 'Clean uncluttered negative space reserved for typography.';
  }
  if (!onImageText) {
    return 'Clean uncluttered negative space reserved for typography.';
  }

  const headline = sanitizePositiveField(onImageText.headline || '').slice(0, 60);
  const dateLine = sanitizePositiveField(onImageText.dateLine || '').slice(0, 40);
  const venue = sanitizePositiveField(onImageText.venue || '').slice(0, 40);

  if (kind === 'moodboard') {
    const raw = `Type specimen card reads "${headline}" with date "${dateLine}" and venue "${venue}".`;
    return trimAtWordBoundary(raw, 200);
  }

  const raw = `Crisp legible typography limited to three lines: "${headline}", "${dateLine}", "${venue}".`;
  return trimAtWordBoundary(raw, 200);
}

export function compilePrompt(input: CompilePromptInput): CompiledPromptResult {
  const includeOnImageText = input.includeOnImageText ?? RENDER_TEXT_IN_IMAGE;
  const aspect: PromptAspectRatio =
    input.kind === 'moodboard' ? '4:3' : input.format ?? '1:1';

  const framingSection = trimAtWordBoundary(FORMAT_FRAMING[aspect] || FORMAT_FRAMING['1:1'], 80);

  const subjectText = ensureSentence(
    trimAtWordBoundary(sanitizePositiveField(input.fields.subject || ''), 160),
  );
  const compositionText = ensureSentence(
    trimAtWordBoundary(sanitizePositiveField(input.fields.composition || ''), 160),
  );
  const materialsText = ensureSentence(
    trimAtWordBoundary(sanitizePositiveField(input.fields.materials || ''), 120),
  );
  const lightingText = ensureSentence(
    trimAtWordBoundary(sanitizePositiveField(input.fields.lighting || ''), 120),
  );
  const paletteText = buildPaletteSection(input.palette);
  const energyText = trimAtWordBoundary(
    ENERGY_DESCRIPTORS[input.energy] || ENERGY_DESCRIPTORS.warm,
    50,
  );
  const textSection = buildTextSection(input.kind, includeOnImageText, input.onImageText);

  // Priority-ordered optional sections (dropped from the end upward if total exceeds 1200).
  // Framing is ALWAYS appended last and NEVER dropped.
  const sections: Array<{ key: string; value: string }> = [
    { key: 'subject', value: subjectText },
    { key: 'composition', value: compositionText },
    { key: 'materials', value: materialsText },
    { key: 'lighting', value: lightingText },
    { key: 'palette', value: paletteText },
    { key: 'energy', value: energyText },
    { key: 'text', value: textSection },
  ].filter((s) => s.value.length > 0);

  const dropped: string[] = [];

  const assemble = (active: Array<{ key: string; value: string }>) =>
    [...active.map((s) => s.value), framingSection].filter(Boolean).join(' ');

  let prompt = assemble(sections);
  while (prompt.length > MAX_COMPILED_PROMPT_LENGTH && sections.length > 0) {
    const removed = sections.pop()!;
    dropped.push(removed.key);
    prompt = assemble(sections);
  }

  // Final safety cap while preserving the framing section at the end
  if (prompt.length > MAX_COMPILED_PROMPT_LENGTH) {
    prompt = framingSection.slice(0, MAX_COMPILED_PROMPT_LENGTH);
  }

  const violation = findBannedTermViolation(prompt);
  if (violation) {
    // Defense-in-depth scrub if a concatenated boundary accidentally formed a forbidden phrase
    const bodyWithoutFraming = sections
      .map((s) => ensureSentence(sanitizePositiveField(s.value)))
      .filter(Boolean)
      .join(' ');
    prompt = [bodyWithoutFraming, framingSection].filter(Boolean).join(' ');
    const secondCheck = findBannedTermViolation(prompt);
    if (secondCheck) {
      throw new Error(`Compiled prompt violated banned-term guard: ${secondCheck}`);
    }
  }

  return {
    prompt,
    negativePrompt: buildNegativePromptString(),
    dropped,
  };
}
