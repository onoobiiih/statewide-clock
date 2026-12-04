// Web: draws the uploaded logo on a small canvas and reads its dominant colors.
import { paletteFromPixels } from './colors';

export const canExtractPalette = true;
export async function extractPaletteFromUri(uri: string): Promise<string[] | null> {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = uri;
  await img.decode();
  const size = 96;
  const canvas = document.createElement('canvas');
  const scale = Math.min(size / img.naturalWidth, size / img.naturalHeight, 1);
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return paletteFromPixels(data);
}
