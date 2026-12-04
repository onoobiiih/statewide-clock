// Native: logo color extraction is done in the web admin (needs a canvas). The branding
// screen hides the "extract colors" action where this returns false.
export const canExtractPalette = false;
export async function extractPaletteFromUri(_uri: string): Promise<string[] | null> { return null; }
