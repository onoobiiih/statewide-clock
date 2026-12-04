import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ShiftStatus } from './types';

export const brand = {
  red: '#D7262E',
  redDark: '#A81D24',
  white: '#FFFFFF',
  gray: '#F2F3F5',
};

const light = {
  mode: 'light' as 'light' | 'dark',
  primary: brand.red,
  primaryPressed: brand.redDark,
  onPrimary: '#FFFFFF',
  primarySoft: '#FDECEC',
  bg: '#F6F7F9',
  card: '#FFFFFF',
  cardAlt: '#F2F3F5',
  border: '#E4E6EA',
  text: '#16181D',
  textMuted: '#6B7280',
  input: '#FFFFFF',
  success: '#16A34A',
  warning: '#EAB308',
  orange: '#F97316',
  danger: '#DC2626',
  neutral: '#9CA3AF',
  overlay: 'rgba(0,0,0,0.4)',
};

const dark: typeof light = {
  ...light,
  mode: 'dark',
  primary: '#E5484D',
  primaryPressed: '#C9353A',
  primarySoft: '#3B1517',
  bg: '#0F1115',
  card: '#181B21',
  cardAlt: '#20242B',
  border: '#2A2E36',
  text: '#F3F4F6',
  textMuted: '#9CA3AF',
  input: '#20242B',
  overlay: 'rgba(0,0,0,0.6)',
};

export type Theme = typeof light;
export type ThemePref = 'system' | 'light' | 'dark';

/** Map colors used by status indicators (spec section 5). */
export function statusColor(theme: Theme, status: ShiftStatus | 'outside' | 'unknown') {
  switch (status) {
    case 'working': return theme.success;     // green
    case 'break': return theme.warning;       // yellow
    case 'traveling': return '#3B82F6';       // blue: moving between sites
    case 'outside': return theme.orange;      // orange
    case 'closed': return theme.danger;       // red
    default: return theme.neutral;            // gray
  }
}

export const spacing = (n: number) => n * 4;
export const radius = { sm: 8, md: 12, lg: 18, xl: 24, pill: 999 };

interface Ctx { theme: Theme; pref: ThemePref; setPref: (p: ThemePref) => void }
const ThemeContext = createContext<Ctx>({ theme: light, pref: 'system', setPref: () => {} });
const KEY = 'sw.theme';

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const system = useColorScheme();
  const [pref, setPrefState] = useState<ThemePref>('system');
  useEffect(() => { AsyncStorage.getItem(KEY).then((v) => v && setPrefState(v as ThemePref)).catch(() => {}); }, []);
  const setPref = (p: ThemePref) => { setPrefState(p); AsyncStorage.setItem(KEY, p).catch(() => {}); };
  const theme = useMemo(() => {
    const m = pref === 'system' ? system ?? 'light' : pref;
    return m === 'dark' ? dark : light;
  }, [pref, system]);
  return <ThemeContext.Provider value={{ theme, pref, setPref }}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);
