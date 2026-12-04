import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ShiftStatus } from './types';
import { ensureContrast, mix, onColor, readableFill, shade, isHex } from './colors';

/** ONUBI platform identity (used on public pages and when no company brand is loaded). */
export const ONUBI = {
  name: 'ONUBI Timesheet',
  company: 'ONUBI Solutions',
  signature: 'Powered by ONUBI Solutions',
  slogan: 'Your Workforce. Your Time. Your Control.',
  version: '3.0 — Multi-Company Workforce Management',
  primary: '#1D5FE0',     // ONUBI blue (logo swoosh)
  secondary: '#0B1533',   // ONUBI navy (logo lettering)
  accent: '#12B8F0',      // ONUBI cyan highlight
};

export interface Brand {
  primary?: string;
  secondary?: string;
  accent?: string;
  button_style?: 'rounded' | 'pill' | 'square';
  theme?: 'system' | 'light' | 'dark';
}

type Mode = 'light' | 'dark';

function buildTheme(mode: Mode, brand: Brand) {
  const p = readableFill(isHex(brand.primary ?? '') ? brand.primary! : ONUBI.primary);
  const s = isHex(brand.secondary ?? '') ? brand.secondary! : ONUBI.secondary;
  const a = isHex(brand.accent ?? '') ? brand.accent! : ONUBI.accent;
  const light = mode === 'light';
  const bg = light ? '#F7F7F8' : '#0B0D12';
  const card = light ? '#FFFFFF' : '#14161D';
  return {
    mode,
    primary: p,
    primaryPressed: shade(p, -0.08),
    onPrimary: onColor(p),
    primarySoft: light ? mix(p, '#FFFFFF', 0.9) : mix(p, '#0B0D12', 0.78),
    primaryText: ensureContrast(p, card),            // brand color safe for text/icons on cards
    secondary: s,
    accent: a,
    bg,
    card,
    cardAlt: light ? '#F1F2F4' : '#1B1E27',
    border: light ? '#E6E7EB' : '#252833',
    text: light ? '#0F1115' : '#F4F5F7',
    textMuted: light ? '#6B7080' : '#9095A3',
    input: light ? '#FFFFFF' : '#1B1E27',
    success: '#16A34A',
    warning: '#EAB308',
    orange: '#F97316',
    danger: '#DC2626',
    neutral: '#9CA3AF',
    overlay: light ? 'rgba(15,17,21,0.35)' : 'rgba(0,0,0,0.6)',
    buttonRadius: brand.button_style === 'pill' ? 999 : brand.button_style === 'square' ? 6 : 12,
  };
}

export type Theme = ReturnType<typeof buildTheme>;
export type ThemePref = 'system' | 'light' | 'dark';

export function statusColor(theme: Theme, status: ShiftStatus | 'outside' | 'unknown') {
  switch (status) {
    case 'working': return theme.success;
    case 'break': return theme.warning;
    case 'traveling': return '#3B82F6';
    case 'outside': return theme.orange;
    case 'closed': return theme.danger;
    default: return theme.neutral;
  }
}

export const spacing = (n: number) => n * 4;
export const radius = { sm: 8, md: 12, lg: 16, xl: 22, pill: 999 };

interface Ctx { theme: Theme; pref: ThemePref; setPref: (p: ThemePref) => void; brand: Brand; setBrand: (b: Brand | null) => void }
const ThemeContext = createContext<Ctx>({
  theme: buildTheme('light', {}), pref: 'system', setPref: () => {}, brand: {}, setBrand: () => {},
});
const KEY = 'onoobi.theme';

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const system = useColorScheme();
  const [pref, setPrefState] = useState<ThemePref>('system');
  const [brand, setBrandState] = useState<Brand>({});
  useEffect(() => { AsyncStorage.getItem(KEY).then((v) => v && setPrefState(v as ThemePref)).catch(() => {}); }, []);
  const setPref = (p: ThemePref) => { setPrefState(p); AsyncStorage.setItem(KEY, p).catch(() => {}); };
  const setBrand = (b: Brand | null) => setBrandState(b ?? {});
  const theme = useMemo(() => {
    // user choice wins; otherwise the company's preferred theme; otherwise the device setting
    const mode: Mode = pref !== 'system' ? pref
      : brand.theme && brand.theme !== 'system' ? brand.theme
        : (system ?? 'light') === 'dark' ? 'dark' : 'light';
    return buildTheme(mode, brand);
  }, [pref, system, brand]);
  return <ThemeContext.Provider value={{ theme, pref, setPref, brand, setBrand }}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);
export { buildTheme };

/** Renders children with a draft brand (Company Branding live preview) without touching the real theme. */
export function BrandPreview({ brand, mode, children }: { brand: Brand; mode: Mode; children: React.ReactNode }) {
  const parent = useContext(ThemeContext);
  const theme = useMemo(() => buildTheme(mode, brand), [mode, JSON.stringify(brand)]);
  return <ThemeContext.Provider value={{ ...parent, theme, brand }}>{children}</ThemeContext.Provider>;
}
