import { contrastRatio, hexToRgb, normalizeHex } from '../lib/contrast.ts';
import type { PaletteSwatch } from '../lib/studio-logic.ts';

export type EnergyLevel = 'quiet' | 'warm' | 'loud';

export interface CuratedPalette {
  id: string;
  name: string;
  energy: EnergyLevel;
  hexes: [string, string, string] | [string, string, string, string];
  swatchNames: string[];
  roles: string[];
}

export const CURATED_PALETTES: readonly CuratedPalette[] = [
  // Quiet (5 palettes)
  {
    id: 'quiet-indigo-linen',
    name: 'Indigo Linen',
    energy: 'quiet',
    hexes: ['#F5F7FA', '#16243B', '#4B6B94', '#C5D1E0'],
    swatchNames: ['Chalk Rag', 'Prussian Ink', 'Slate Cobalt', 'Mist Tint'],
    roles: ['Paper ground', 'Primary ink', 'Editorial accent', 'Secondary tint'],
  },
  {
    id: 'quiet-oxblood-parchment',
    name: 'Oxblood & Chalk',
    energy: 'quiet',
    hexes: ['#FAF6F4', '#261419', '#7A2E3A', '#D6B8B3'],
    swatchNames: ['Porcelain Stock', 'Espresso Plum', 'Oxblood Press', 'Blush Wash'],
    roles: ['Paper ground', 'Primary ink', 'Editorial accent', 'Secondary tint'],
  },
  {
    id: 'quiet-slate-silver',
    name: 'Slate Press',
    energy: 'quiet',
    hexes: ['#EEF1F4', '#181C22', '#4F5D75', '#BFC7D1'],
    swatchNames: ['Dove Vellum', 'Graphite Black', 'Steel Ink', 'Pewter Rule'],
    roles: ['Paper ground', 'Primary ink', 'Editorial accent', 'Secondary tint'],
  },
  {
    id: 'quiet-midnight-silver',
    name: 'Nocturne Vellum',
    energy: 'quiet',
    hexes: ['#121824', '#F2F4F8', '#8DA4C8', '#2B374B'],
    swatchNames: ['Midnight Rag', 'Chalk White', 'Moonlit Slate', 'Deep Navy'],
    roles: ['Paper ground', 'Primary ink', 'Editorial accent', 'Secondary tint'],
  },
  {
    id: 'quiet-mulberry-stone',
    name: 'Mulberry Stone',
    energy: 'quiet',
    hexes: ['#F6F3F7', '#23192D', '#6D447B', '#CEC0D6'],
    swatchNames: ['Alabaster Press', 'Aubergine Ink', 'Mulberry Dye', 'Lilac Dust'],
    roles: ['Paper ground', 'Primary ink', 'Editorial accent', 'Secondary tint'],
  },

  // Warm (5 palettes)
  {
    id: 'warm-terracotta-clay',
    name: 'Terracotta Kiln',
    energy: 'warm',
    hexes: ['#FDF3E7', '#2B1810', '#C4532D', '#E6A15C'],
    swatchNames: ['Apricot Rag', 'Roast Umber', 'Terracotta Ink', 'Ochre Sun'],
    roles: ['Paper ground', 'Primary ink', 'Editorial accent', 'Secondary tint'],
  },
  {
    id: 'warm-marigold-cobalt',
    name: 'Marigold & Cobalt',
    energy: 'warm',
    hexes: ['#FFF6DF', '#1A2444', '#D97724', '#2F5597'],
    swatchNames: ['Butter Paper', 'Ultramarine Dark', 'Marigold Riso', 'Cobalt Stamp'],
    roles: ['Paper ground', 'Primary ink', 'Editorial accent', 'Secondary tint'],
  },
  {
    id: 'warm-persimmon-plum',
    name: 'Persimmon & Plum',
    energy: 'warm',
    hexes: ['#FFF1EB', '#2F1528', '#D94F30', '#F0A28A'],
    swatchNames: ['Peach Cotton', 'Damson Ink', 'Persimmon Press', 'Coral Wash'],
    roles: ['Paper ground', 'Primary ink', 'Editorial accent', 'Secondary tint'],
  },
  {
    id: 'warm-saffron-espresso',
    name: 'Saffron & Espresso',
    energy: 'warm',
    hexes: ['#FBF0D9', '#241712', '#B86B19', '#8C3B2B'],
    swatchNames: ['Warm Biscuit', 'Espresso Ink', 'Saffron Gold', 'Sienna Clay'],
    roles: ['Paper ground', 'Primary ink', 'Editorial accent', 'Secondary tint'],
  },
  {
    id: 'warm-coastal-ochre',
    name: 'Harbor & Ochre',
    energy: 'warm',
    hexes: ['#F3F7F9', '#142B3C', '#D67C29', '#3D7A99'],
    swatchNames: ['Salt Paper', 'Harbor Ink', 'Amber Buoy', 'Aegean Print'],
    roles: ['Paper ground', 'Primary ink', 'Editorial accent', 'Secondary tint'],
  },

  // Loud (5 palettes)
  {
    id: 'loud-vermilion-poster',
    name: 'Vermilion Poster',
    energy: 'loud',
    hexes: ['#FFF5E4', '#141414', '#E03121', '#1D4ED8'],
    swatchNames: ['Poster Newsprint', 'Carbon Black', 'Signal Vermilion', 'Poster Cobalt'],
    roles: ['Paper ground', 'Primary ink', 'Editorial accent', 'Secondary tint'],
  },
  {
    id: 'loud-cobalt-tangerine',
    name: 'Cobalt & Tangerine',
    energy: 'loud',
    hexes: ['#1428A0', '#FFF7E8', '#F26419', '#F6AE2D'],
    swatchNames: ['Klein Cobalt', 'Warm Chalk', 'Tangerine Riso', 'Sunburst Yellow'],
    roles: ['Paper ground', 'Primary ink', 'Editorial accent', 'Secondary tint'],
  },
  {
    id: 'loud-crimson-ink',
    name: 'Crimson Zine',
    energy: 'loud',
    hexes: ['#C9182B', '#FFF8F0', '#141418', '#F4B41A'],
    swatchNames: ['Poster Crimson', 'Paper White', 'Jet Black', 'Chrome Yellow'],
    roles: ['Paper ground', 'Primary ink', 'Editorial accent', 'Secondary tint'],
  },
  {
    id: 'loud-emerald-magenta',
    name: 'Kelly & Rose Riso',
    energy: 'loud',
    hexes: ['#F7F9F4', '#102418', '#0E7A4B', '#C92A6D'],
    swatchNames: ['Zine Stock', 'Pine Carbon', 'Kelly Press', 'Riso Rose'],
    roles: ['Paper ground', 'Primary ink', 'Editorial accent', 'Secondary tint'],
  },
  {
    id: 'loud-charcoal-citron',
    name: 'Nocturne Citron',
    energy: 'loud',
    hexes: ['#18181F', '#F7F3E3', '#E8B817', '#D63E2F'],
    swatchNames: ['Pressroom Black', 'Newsprint Cream', 'Citron Ink', 'Red Stamp'],
    roles: ['Paper ground', 'Primary ink', 'Editorial accent', 'Secondary tint'],
  },
];

function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  switch (max) {
    case rn:
      h = (gn - bn) / d + (gn < bn ? 6 : 0);
      break;
    case gn:
      h = (bn - rn) / d + 2;
      break;
    default:
      h = (rn - gn) / d + 4;
      break;
  }
  return { h: h * 60, s, l };
}

function isCreamTone(hex: string): boolean {
  const { r, g, b } = hexToRgb(hex);
  const { h, l } = rgbToHsl(r, g, b);
  const chroma = (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
  return l >= 0.85 && l <= 0.98 && chroma >= 0.015 && chroma <= 0.16 && h >= 28 && h <= 65;
}

function isOliveTone(hex: string): boolean {
  const { r, g, b } = hexToRgb(hex);
  const { h, s, l } = rgbToHsl(r, g, b);
  return h >= 62 && h <= 118 && s >= 0.12 && s <= 0.52 && l >= 0.18 && l <= 0.52;
}

export function isCreamAndOlivePalette(hexes: string[]): boolean {
  const normalized = hexes
    .map((h) => normalizeHex(h))
    .filter((h): h is string => Boolean(h));
  if (normalized.length < 2) return false;
  const hasCream = normalized.some(isCreamTone);
  const hasOlive = normalized.some(isOliveTone);
  return hasCream && hasOlive;
}

export function isNeonColor(hex: string): boolean {
  const norm = normalizeHex(hex);
  if (!norm) return false;
  const { r, g, b } = hexToRgb(norm);
  const { h, s, l } = rgbToHsl(r, g, b);
  // Electric cyan, hot neon magenta, acid green, neon purple
  const isElectricHue =
    (h >= 165 && h <= 198) ||
    (h >= 275 && h <= 325) ||
    (h >= 82 && h <= 145);
  return s >= 0.88 && l >= 0.44 && l <= 0.65 && isElectricHue;
}

export function palettesShareTwoOrMoreHexes(a: string[], b: string[]): boolean {
  const setA = new Set(a.map((h) => normalizeHex(h)).filter((h): h is string => Boolean(h)));
  let shared = 0;
  for (const hex of b) {
    const norm = normalizeHex(hex);
    if (norm && setA.has(norm)) {
      shared += 1;
      if (shared >= 2) return true;
    }
  }
  return false;
}

export function paletteCollidesWithAvoid(hexes: string[], avoidPalettes?: string[][]): boolean {
  if (!avoidPalettes || avoidPalettes.length === 0) return false;
  return avoidPalettes.some((avoid) => palettesShareTwoOrMoreHexes(hexes, avoid));
}

export function isValidAccessiblePalette(hexes: string[], avoidPalettes?: string[][]): boolean {
  if (hexes.length < 3 || hexes.length > 4) return false;
  const normalized = hexes.map((h) => normalizeHex(h));
  if (normalized.some((h) => h === null)) return false;
  const validHexes = normalized as string[];
  if (contrastRatio(validHexes[0], validHexes[1]) < 4.5) return false;
  if (isCreamAndOlivePalette(validHexes)) return false;
  if (validHexes.some(isNeonColor)) return false;
  if (paletteCollidesWithAvoid(validHexes, avoidPalettes)) return false;
  return true;
}

export function selectFallbackPalette(
  energy: EnergyLevel,
  lockedSeed: number,
  avoidPalettes?: string[][],
): CuratedPalette {
  const byEnergy = CURATED_PALETTES.filter((p) => p.energy === energy);
  const pool = byEnergy.length > 0 ? byEnergy : [...CURATED_PALETTES];
  const nonColliding = pool.filter((p) => !paletteCollidesWithAvoid(p.hexes, avoidPalettes));
  const candidates =
    nonColliding.length > 0
      ? nonColliding
      : CURATED_PALETTES.filter((p) => !paletteCollidesWithAvoid(p.hexes, avoidPalettes));
  const finalPool = candidates.length > 0 ? candidates : pool;
  const idx = Math.abs(Math.round(lockedSeed || 0)) % finalPool.length;
  return finalPool[idx];
}

export function curatedPaletteToSwatches(palette: CuratedPalette): PaletteSwatch[] {
  return palette.hexes.map((hex, idx) => ({
    hex,
    name: palette.swatchNames[idx] || `Color ${idx + 1}`,
    role: palette.roles[idx] || (idx === 0 ? 'Ground' : idx === 1 ? 'Ink' : 'Accent'),
  }));
}

export function hexArrayToSwatches(hexes: string[]): PaletteSwatch[] {
  const defaultNames = ['Paper Ground', 'Primary Ink', 'Editorial Accent', 'Secondary Accent'];
  const defaultRoles = ['Ground', 'Ink', 'Accent', 'Secondary'];
  return hexes.slice(0, 4).map((hex, idx) => ({
    hex: normalizeHex(hex) || '#181A1C',
    name: defaultNames[idx] || `Color ${idx + 1}`,
    role: defaultRoles[idx] || 'Accent',
  }));
}
