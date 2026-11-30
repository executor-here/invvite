import { z } from 'zod';
import { normalizeHex } from '../lib/contrast.ts';
import type { DesignDirectives, OnImageText, SynthesisResult } from '../lib/studio-logic.ts';
import { sanitizePositiveField } from './banned-terms.ts';
import { reconcileDateLine } from './calendar-context.ts';
import {
  curatedPaletteToSwatches,
  hexArrayToSwatches,
  isCreamAndOlivePalette,
  isNeonColor,
  isValidAccessiblePalette,
  paletteCollidesWithAvoid,
  selectFallbackPalette,
  type EnergyLevel,
} from './palettes.ts';
import { compilePrompt } from './prompt-compiler.ts';
import type { SpecImageFields } from './spec-token.ts';

export const HexColorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9A-Fa-f]{6}$/, 'Expected 6-character hex color #RRGGBB')
  .transform((val) => val.toUpperCase());

export const EnergySchema = z.enum(['quiet', 'warm', 'loud']);

export const AvoidSchema = z.object({
  palettes: z
    .array(z.array(HexColorSchema).min(3).max(4))
    .max(5)
    .default([]),
  directions: z
    .array(z.string().trim().min(1).max(160))
    .max(5)
    .default([]),
});

export type AvoidSpec = z.infer<typeof AvoidSchema>;

export const StructuredOnImageTextSchema = z.object({
  headline: z.string().trim().min(1).max(60),
  dateLine: z.string().trim().min(1).max(40),
  venue: z.string().trim().min(1).max(40),
});

export const StructuredImageFieldsSchema = z.object({
  subject: z.string().trim().min(1).max(160),
  composition: z.string().trim().min(1).max(160),
  materials: z.string().trim().min(1).max(120),
  lighting: z.string().trim().min(1).max(120),
});

export const StructuredSynthesisSchema = z.object({
  title: z.string().trim().min(1).max(80),
  concept: z.string().trim().min(1).max(200),
  energy: EnergySchema,
  printDirection: z.string().trim().min(1).max(200),
  palette: z.array(HexColorSchema).min(3).max(4),
  onImageText: StructuredOnImageTextSchema,
  image: StructuredImageFieldsSchema,
  caption: z.string().trim().min(1).max(1200),
});

export type StructuredSynthesis = z.infer<typeof StructuredSynthesisSchema>;

export class SynthesisFailedError extends Error {
  readonly status = 502;
  readonly code = 'synthesis_failed' as const;
  readonly retryable = true;

  constructor(message = 'Could not produce a valid invitation specification.') {
    super(message);
    this.name = 'SynthesisFailedError';
  }
}

function extractJsonString(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return trimmed;
  }
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) {
    return fenced[1].trim();
  }
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

/**
 * Normalizes harmless field aliases before strict Zod validation (e.g. venueLine -> venue,
 * invitationCaption -> caption, direction -> printDirection, swatch objects -> hex strings)
 * without loosening required constraints.
 */
function preprocessRawCandidate(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
  const rec = { ...(raw as Record<string, unknown>) };

  if (typeof rec.caption !== 'string' && typeof rec.invitationCaption === 'string') {
    rec.caption = rec.invitationCaption;
  }
  if (typeof rec.printDirection !== 'string' && typeof rec.direction === 'string') {
    rec.printDirection = rec.direction;
  }

  if (rec.onImageText && typeof rec.onImageText === 'object' && !Array.isArray(rec.onImageText)) {
    const oit = { ...(rec.onImageText as Record<string, unknown>) };
    if (typeof oit.venue !== 'string' && typeof oit.venueLine === 'string') {
      oit.venue = oit.venueLine;
    }
    rec.onImageText = oit;
  }

  if (Array.isArray(rec.palette)) {
    rec.palette = rec.palette.map((item) => {
      if (typeof item === 'string') return item;
      if (item && typeof item === 'object' && typeof (item as { hex?: unknown }).hex === 'string') {
        return (item as { hex: string }).hex;
      }
      return item;
    });
  }

  return rec;
}

function tryParseJson(raw: string | unknown): { ok: true; value: unknown; rawText: string } | { ok: false; rawText: string; error: string } {
  if (typeof raw !== 'string') {
    return { ok: true, value: raw, rawText: JSON.stringify(raw ?? null) };
  }
  const extracted = extractJsonString(raw);
  try {
    return { ok: true, value: JSON.parse(extracted), rawText: raw };
  } catch (err) {
    return {
      ok: false,
      rawText: raw,
      error: err instanceof Error ? err.message : 'Invalid JSON',
    };
  }
}

function fallbackNonCriticalFields(
  candidate: Record<string, unknown>,
  lockedSeed: number,
  avoidPalettes?: string[][],
): StructuredSynthesis {
  // Critical fields MUST be valid — otherwise throw SynthesisFailedError
  const oitParsed = StructuredOnImageTextSchema.safeParse(candidate.onImageText);
  const captionParsed = z.string().trim().min(1).max(1200).safeParse(candidate.caption);

  if (!oitParsed.success || !captionParsed.success) {
    throw new SynthesisFailedError(
      'Model response was missing required invitation text or caption fields.',
    );
  }

  const energyParsed = EnergySchema.safeParse(candidate.energy);
  const energy: EnergyLevel = energyParsed.success ? energyParsed.data : 'warm';

  const titleRaw =
    typeof candidate.title === 'string' && candidate.title.trim().length > 0
      ? candidate.title.trim().slice(0, 80)
      : oitParsed.data.headline.slice(0, 80);

  const conceptRaw =
    typeof candidate.concept === 'string' && candidate.concept.trim().length > 0
      ? candidate.concept.trim().slice(0, 200)
      : `Bespoke editorial print invitation celebrating ${oitParsed.data.headline}.`.slice(0, 200);

  const printDirectionRaw =
    typeof candidate.printDirection === 'string' && candidate.printDirection.trim().length > 0
      ? candidate.printDirection.trim().slice(0, 200)
      : 'Risograph zine overprint with bold display typography and tactile paper grain.';

  const paletteParsed = z.array(HexColorSchema).min(3).max(4).safeParse(candidate.palette);
  const fallbackPalette = selectFallbackPalette(energy, lockedSeed, avoidPalettes);
  const palette =
    paletteParsed.success && isValidAccessiblePalette(paletteParsed.data, avoidPalettes)
      ? paletteParsed.data
      : [...fallbackPalette.hexes];

  const rawImg =
    candidate.image && typeof candidate.image === 'object'
      ? (candidate.image as Record<string, unknown>)
      : {};

  const image: SpecImageFields = {
    subject:
      typeof rawImg.subject === 'string' && rawImg.subject.trim().length > 0
        ? rawImg.subject.trim().slice(0, 160)
        : `Bold graphic print emblem inspired by ${oitParsed.data.headline}`,
    composition:
      typeof rawImg.composition === 'string' && rawImg.composition.trim().length > 0
        ? rawImg.composition.trim().slice(0, 160)
        : 'Asymmetric Swiss poster grid with generous quiet margins and clear focal hierarchy',
    materials:
      typeof rawImg.materials === 'string' && rawImg.materials.trim().length > 0
        ? rawImg.materials.trim().slice(0, 120)
        : 'Uncoated 300gsm cotton rag stock with crisp matte spot ink impression',
    lighting:
      typeof rawImg.lighting === 'string' && rawImg.lighting.trim().length > 0
        ? rawImg.lighting.trim().slice(0, 120)
        : 'Even diffused studio daylight revealing subtle paper tooth',
  };

  return {
    title: titleRaw,
    concept: conceptRaw,
    energy,
    printDirection: printDirectionRaw,
    palette,
    onImageText: oitParsed.data,
    image,
    caption: captionParsed.data,
  };
}

export type RepairSynthesisFn = (args: {
  invalidJson: string;
  issues: string;
}) => Promise<string | unknown>;

export interface ParseSynthesisOptions {
  repairFn?: RepairSynthesisFn;
  lockedSeed: number;
  avoidPalettes?: string[][];
}

export async function parseSynthesis(
  rawInput: string | unknown,
  options: ParseSynthesisOptions,
): Promise<{ data: StructuredSynthesis; repaired: boolean }> {
  const { repairFn, lockedSeed, avoidPalettes } = options;

  let current = tryParseJson(rawInput);
  let repaired = false;

  const tryValidate = (val: unknown) =>
    StructuredSynthesisSchema.safeParse(preprocessRawCandidate(val));

  let validation = current.ok ? tryValidate(current.value) : null;

  if (!current.ok || !validation?.success) {
    if (repairFn) {
      const issuesSummary = !current.ok
        ? `JSON parse error: ${current.error}`
        : JSON.stringify(validation && !validation.success ? validation.error.issues : []);
      const repairedRaw = await repairFn({
        invalidJson: current.rawText.slice(0, 4000),
        issues: issuesSummary.slice(0, 2000),
      });
      repaired = true;
      current = tryParseJson(repairedRaw);
      validation = current.ok ? tryValidate(current.value) : null;
    }
  }

  let structured: StructuredSynthesis;
  if (current.ok && validation?.success) {
    structured = validation.data;
  } else if (current.ok && current.value && typeof current.value === 'object') {
    structured = fallbackNonCriticalFields(
      preprocessRawCandidate(current.value) as Record<string, unknown>,
      lockedSeed,
      avoidPalettes,
    );
  } else {
    throw new SynthesisFailedError('Model returned unparseable synthesis JSON.');
  }

  // Post-check palette against contrast >= 4.5, cream+olive, neon, and avoid list
  if (!isValidAccessiblePalette(structured.palette, avoidPalettes)) {
    const reasons: string[] = [];
    if (isCreamAndOlivePalette(structured.palette)) {
      reasons.push('Palette is cream-and-olive which is forbidden');
    }
    if (structured.palette.some(isNeonColor)) {
      reasons.push('Palette contains neon color which is forbidden');
    }
    if (paletteCollidesWithAvoid(structured.palette, avoidPalettes)) {
      reasons.push('Palette shares 2 or more colors with a previously used palette in avoid list');
    }
    if (reasons.length === 0) {
      reasons.push('Ground (index 0) and Ink (index 1) contrast ratio must be >= 4.5:1');
    }

    if (repairFn && !repaired) {
      try {
        const repairedRaw = await repairFn({
          invalidJson: JSON.stringify(structured),
          issues: `Palette validation failed: ${reasons.join('; ')}. Return corrected JSON with a fresh 3-4 hex palette.`,
        });
        repaired = true;
        const parsedAgain = tryParseJson(repairedRaw);
        const revalidated = parsedAgain.ok ? tryValidate(parsedAgain.value) : null;
        if (revalidated?.success && isValidAccessiblePalette(revalidated.data.palette, avoidPalettes)) {
          structured = revalidated.data;
        }
      } catch {
        // Fall through to deterministic fallback palette
      }
    }

    if (!isValidAccessiblePalette(structured.palette, avoidPalettes)) {
      const curated = selectFallbackPalette(structured.energy, lockedSeed, avoidPalettes);
      structured = {
        ...structured,
        palette: [...curated.hexes],
      };
    }
  }

  return { data: structured, repaired };
}

export function normalizeSynthesis(
  structured: StructuredSynthesis,
  options: {
    briefTexts: string[];
    lockedSeed: number;
    providerUsed: string;
    today?: Date;
    avoidPalettes?: string[][];
  },
): {
  synthesis: SynthesisResult;
  structured: StructuredSynthesis;
  paletteHexes: string[];
} {
  const reconciledDateLine = reconcileDateLine(
    structured.onImageText.dateLine,
    options.briefTexts,
    options.today,
  );

  const cleanFields: SpecImageFields = {
    subject:
      sanitizePositiveField(structured.image.subject).slice(0, 160) ||
      `Editorial print emblem for ${structured.title}`,
    composition:
      sanitizePositiveField(structured.image.composition).slice(0, 160) ||
      'Asymmetric poster grid with generous quiet margins',
    materials:
      sanitizePositiveField(structured.image.materials).slice(0, 120) ||
      'Uncoated cotton rag paper with crisp matte spot ink',
    lighting:
      sanitizePositiveField(structured.image.lighting).slice(0, 120) ||
      'Even diffused studio daylight',
  };

  let paletteHexes = structured.palette
    .map((h) => normalizeHex(h))
    .filter((h): h is string => Boolean(h));

  let swatches = hexArrayToSwatches(paletteHexes);
  if (!isValidAccessiblePalette(paletteHexes, options.avoidPalettes)) {
    const curated = selectFallbackPalette(
      structured.energy,
      options.lockedSeed,
      options.avoidPalettes,
    );
    paletteHexes = [...curated.hexes];
    swatches = curatedPaletteToSwatches(curated);
  }

  const finalOnImage = {
    headline: sanitizePositiveField(structured.onImageText.headline).slice(0, 60) || structured.title.slice(0, 60),
    dateLine: reconciledDateLine.slice(0, 40) || structured.onImageText.dateLine.slice(0, 40),
    venue: sanitizePositiveField(structured.onImageText.venue).slice(0, 40) || structured.onImageText.venue.slice(0, 40),
  };

  const finalStructured: StructuredSynthesis = {
    ...structured,
    palette: paletteHexes,
    onImageText: finalOnImage,
    image: cleanFields,
  };

  const compiledMoodboard = compilePrompt({
    fields: cleanFields,
    energy: finalStructured.energy,
    palette: paletteHexes,
    onImageText: finalOnImage,
    kind: 'moodboard',
  });

  const compiledDefaultArtwork = compilePrompt({
    fields: cleanFields,
    energy: finalStructured.energy,
    palette: paletteHexes,
    onImageText: finalOnImage,
    format: '1:1',
    kind: 'resolution',
  });

  const clientOnImageText: OnImageText = {
    headline: finalOnImage.headline,
    dateLine: finalOnImage.dateLine,
    venueLine: finalOnImage.venue,
  };

  const shortDirection = `${cleanFields.subject} — ${cleanFields.composition}`.slice(0, 160);

  const designDirectives: DesignDirectives = {
    concept: finalStructured.concept,
    direction: finalStructured.printDirection.slice(0, 160),
    energy: finalStructured.energy,
    composition: cleanFields.composition,
    typographyHierarchy: finalStructured.printDirection,
    palette: swatches,
    lightingTexture: `${cleanFields.materials}. ${cleanFields.lighting}`,
    negativeConstraints: compiledDefaultArtwork.negativePrompt.split(', ').slice(0, 8),
    clichesStripped: [
      'Compiled artwork strictly from structured sys.md fields',
      'Separated banned visual tropes into negative prompt',
    ],
    directionSummary: shortDirection,
  };

  const synthesis: SynthesisResult = {
    title: finalStructured.title,
    concept: finalStructured.concept,
    direction: finalStructured.printDirection,
    energy: finalStructured.energy,
    onImageText: clientOnImageText,
    designDirectives,
    deSlopedPrompt: compiledDefaultArtwork.prompt,
    moodboardPrompt: compiledMoodboard.prompt,
    invitationCaption: finalStructured.caption,
    providerUsed: options.providerUsed,
    imageFields: cleanFields,
  };

  return {
    synthesis,
    structured: finalStructured,
    paletteHexes,
  };
}
