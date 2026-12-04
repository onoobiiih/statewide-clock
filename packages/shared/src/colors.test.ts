// Run: npx tsx packages/shared/src/colors.test.ts
import assert from 'node:assert/strict';
import { contrast, ensureContrast, onColor, paletteFromColors, paletteFromPixels, readableFill } from './colors';

assert.ok(Math.abs(contrast('#FFFFFF', '#000000') - 21) < 0.01);
assert.equal(onColor('#D7262E'), '#FFFFFF');
assert.equal(onColor('#FDE047'), '#111827');

// a pale yellow brand color used as text on white must be darkened to reach 4.5:1
const fixed = ensureContrast('#FDE047', '#FFFFFF');
assert.ok(contrast(fixed, '#FFFFFF') >= 4.5, `contrast ${contrast(fixed, '#FFFFFF')}`);
// the same color on a dark surface is already fine
assert.equal(ensureContrast('#FDE047', '#0B0D12'), '#FDE047');

// every fill keeps a readable label
for (const c of ['#22C55E', '#FDE047', '#38BDF8', '#D7262E', '#9CA3AF']) {
  const f = readableFill(c);
  assert.ok(contrast(f, onColor(f)) >= 4.5, `${c} → ${f}`);
}

// logo: 70% red, 20% white background, 10% blue
const px: number[] = [];
for (let i = 0; i < 70; i++) px.push(215, 38, 46, 255);
for (let i = 0; i < 20; i++) px.push(255, 255, 255, 255);
for (let i = 0; i < 10; i++) px.push(30, 64, 175, 255);
const pal = paletteFromPixels(px);
assert.equal(pal.length, 2);
assert.equal(pal[0], '#D7262E');
const p = paletteFromColors(pal);
assert.equal(p.primary, '#D7262E');
assert.equal(p.secondary, '#1E40AF');

console.log('color tests passed');
