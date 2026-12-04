// Color utilities for Company Branding: contrast-safe palettes (WCAG 2.1) and logo color extraction.

export type RGB = [number, number, number];

export function hexToRgb(hex: string): RGB | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec((hex || '').trim());
  if (!m) return null;
  let h = m[1]!;
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex([r, g, b]: RGB) {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`.toUpperCase();
}

export const isHex = (v: string) => hexToRgb(v) !== null;

export function luminance(hex: string) {
  const rgb = hexToRgb(hex) ?? [0, 0, 0];
  const [r, g, b] = rgb.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  }) as RGB;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string) {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function rgbToHsl([r, g, b]: RGB): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h /= 6;
  }
  return [h, s, l];
}

function hslToRgb(h: number, s: number, l: number): RGB {
  if (s === 0) return [l * 255, l * 255, l * 255];
  const hue = (p: number, q: number, t: number) => {
    if (t < 0) t += 1; if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [hue(p, q, h + 1 / 3) * 255, hue(p, q, h) * 255, hue(p, q, h - 1 / 3) * 255];
}

/** Lighten (+) or darken (-) a color by an absolute lightness amount (0..1). */
export function shade(hex: string, amount: number) {
  const rgb = hexToRgb(hex); if (!rgb) return hex;
  const [h, s, l] = rgbToHsl(rgb);
  return rgbToHex(hslToRgb(h, s, Math.max(0, Math.min(1, l + amount))));
}

/** Mix a color with another (t = 0 → a, 1 → b). */
export function mix(a: string, b: string, t: number) {
  const x = hexToRgb(a) ?? [0, 0, 0], y = hexToRgb(b) ?? [0, 0, 0];
  return rgbToHex([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]);
}

/** Text color (white or near-black) with the best contrast on a background. */
export function onColor(bg: string) {
  return contrast(bg, '#FFFFFF') >= contrast(bg, '#111827') ? '#FFFFFF' : '#111827';
}

/**
 * Adjusts a brand color until it reaches the target contrast against a background
 * (used for brand-colored text/icons on light and dark surfaces). Keeps the hue.
 */
export function ensureContrast(color: string, background: string, target = 4.5) {
  if (!isHex(color)) return color;
  let c = color;
  const darken = luminance(background) > 0.5;
  for (let i = 0; i < 40 && contrast(c, background) < target; i++) c = shade(c, darken ? -0.025 : 0.025);
  return c;
}

/**
 * Buttons filled with the brand color must keep readable labels: if neither white nor
 * dark text reaches 4.5:1, the fill is darkened slightly.
 */
export function readableFill(color: string) {
  if (!isHex(color)) return color;
  let c = color;
  for (let i = 0; i < 30 && contrast(c, onColor(c)) < 4.5; i++) c = shade(c, luminance(c) > 0.4 ? 0.03 : -0.03);
  return c;
}

/**
 * Extracts the main brand colors from RGBA pixels (e.g. a logo drawn on a small canvas).
 * Ignores transparent, near-white, near-black and gray pixels; buckets by hue/lightness and
 * returns the most frequent saturated colors, most dominant first.
 */
export function paletteFromPixels(data: ArrayLike<number>, max = 4): string[] {
  const buckets = new Map<string, { n: number; r: number; g: number; b: number }>();
  for (let i = 0; i + 3 < data.length; i += 4) {
    const r = data[i]!, g = data[i + 1]!, b = data[i + 2]!, a = data[i + 3]!;
    if (a < 128) continue;
    const [h, s, l] = rgbToHsl([r, g, b]);
    if (l > 0.94 || l < 0.06 || s < 0.18) continue;
    const key = `${Math.round(h * 18)}:${Math.round(l * 4)}`;
    const cur = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    cur.n++; cur.r += r; cur.g += g; cur.b += b;
    buckets.set(key, cur);
  }
  const sorted = [...buckets.values()].sort((x, y) => y.n - x.n)
    .map((v) => rgbToHex([v.r / v.n, v.g / v.n, v.b / v.n]));
  const out: string[] = [];
  for (const c of sorted) {
    if (out.every((o) => colorDistance(o, c) > 60)) out.push(c);
    if (out.length >= max) break;
  }
  return out;
}

function colorDistance(a: string, b: string) {
  const x = hexToRgb(a)!, y = hexToRgb(b)!;
  return Math.sqrt((x[0] - y[0]) ** 2 + (x[1] - y[1]) ** 2 + (x[2] - y[2]) ** 2);
}

export interface BrandPalette { primary: string; secondary: string; accent: string }

/** Builds a balanced palette from extracted colors (falls back to complementary shades). */
export function paletteFromColors(colors: string[]): BrandPalette {
  const primary = readableFill(colors[0] ?? '#4F46E5');
  const rgb = hexToRgb(primary)!;
  const [h] = rgbToHsl(rgb);
  const secondary = colors[1] ?? rgbToHex(hslToRgb(h, 0.25, 0.22));            // deep neutral of the same hue
  const accent = colors[2] ?? rgbToHex(hslToRgb((h + 0.5) % 1, 0.75, 0.5));      // complementary
  return { primary, secondary, accent };
}
