import assert from 'node:assert/strict';
import test from 'node:test';
import { contrastRatio } from '../lib/contrast.ts';
import {
  CURATED_PALETTES,
  isCreamAndOlivePalette,
  isNeonColor,
  isValidAccessiblePalette,
  selectFallbackPalette,
  type EnergyLevel,
} from './palettes.ts';

test('curated palettes provide at least 5 accessible, non-cream-olive, non-neon palettes per energy', () => {
  const energies: EnergyLevel[] = ['quiet', 'warm', 'loud'];
  for (const energy of energies) {
    const group = CURATED_PALETTES.filter((p) => p.energy === energy);
    assert.ok(group.length >= 5, `expected >= 5 palettes for ${energy}, got ${group.length}`);

    for (const p of group) {
      assert.ok(p.hexes.length >= 3 && p.hexes.length <= 4, `${p.id} must have 3-4 hexes`);
      for (const hex of p.hexes) {
        assert.match(hex, /^#[0-9A-F]{6}$/, `${p.id} invalid hex ${hex}`);
        assert.equal(isNeonColor(hex), false, `${p.id} contains neon hex ${hex}`);
      }
      const ratio = contrastRatio(p.hexes[0], p.hexes[1]);
      assert.ok(ratio >= 4.5, `${p.id} contrast ratio ${ratio.toFixed(2)} < 4.5`);
      assert.equal(isCreamAndOlivePalette(p.hexes), false, `${p.id} looks like cream+olive`);
      assert.equal(isValidAccessiblePalette(p.hexes), true, `${p.id} failed validation`);
    }
  }
});

test('isCreamAndOlivePalette detects cream and olive combinations', () => {
  assert.equal(isCreamAndOlivePalette(['#F5F2EB', '#181A1C', '#4D5B44']), true);
  assert.equal(isCreamAndOlivePalette(['#FAF7F0', '#1C1D1B', '#556B2F']), true);
  assert.equal(isCreamAndOlivePalette(['#FDF3E7', '#2B1810', '#C4532D']), false);
});

test('selectFallbackPalette avoids colliding palettes deterministically', () => {
  const first = selectFallbackPalette('warm', 101);
  const second = selectFallbackPalette('warm', 101, [first.hexes]);
  assert.notEqual(second.id, first.id);
});
