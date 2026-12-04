import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getLocales } from 'expo-localization';
import { en } from './en';
import { pt } from './pt';
import { es } from './es';
import type { Lang } from '../types';

export type TKey = keyof typeof en;
export type TParams = Record<string, string | number | undefined | null>;
export type TFn = (key: TKey, params?: TParams) => string;

const dict: Record<Lang, Record<TKey, string>> = { en, pt, es };
const KEY = 'onoobi.lang';

export function translate(lang: Lang, key: TKey, params?: TParams) {
  let s = dict[lang]?.[key] ?? en[key] ?? String(key);
  if (params) for (const [k, v] of Object.entries(params)) s = s.split(`{${k}}`).join(String(v ?? ''));
  return s;
}

function deviceLang(): Lang {
  const code = getLocales()[0]?.languageCode;
  return code === 'pt' || code === 'es' ? code : 'en';
}

interface Ctx { lang: Lang; setLang: (l: Lang) => void; t: TFn }
const I18nContext = createContext<Ctx>({ lang: 'en', setLang: () => {}, t: (k, p) => translate('en', k, p) });

export function I18nProvider({ children, onChange }: { children: React.ReactNode; onChange?: (l: Lang) => void }) {
  const [lang, setLangState] = useState<Lang>(deviceLang());
  useEffect(() => { AsyncStorage.getItem(KEY).then((v) => { if (v === 'en' || v === 'pt' || v === 'es') setLangState(v); }).catch(() => {}); }, []);
  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    AsyncStorage.setItem(KEY, l).catch(() => {});
    onChange?.(l);
  }, [onChange]);
  const t = useCallback<TFn>((k, p) => translate(lang, k, p), [lang]);
  return <I18nContext.Provider value={{ lang, setLang, t }}>{children}</I18nContext.Provider>;
}

export const useI18n = () => useContext(I18nContext);

export const LANGS: { code: Lang; label: string }[] = [
  { code: 'en', label: 'English' },
  { code: 'pt', label: 'Português' },
  { code: 'es', label: 'Español' },
];

/** Translation if the key exists, otherwise the fallback (for data-driven keys like plan codes). */
export function tOr(t: TFn, key: string, fallback: string) {
  return key in en ? t(key as TKey) : fallback;
}

/** Error codes returned by the server → user-facing message */
export function errorText(t: TFn, code: string | undefined, extra?: TParams) {
  const k = ('error.' + (code ?? 'generic')) as TKey;
  return k in en ? t(k, extra) : (code && !/^[a-z_]+$/.test(code) ? code : t('error.generic'));
}

/** Notification type → localized title (falls back to the server text) */
export function notificationTitle(t: TFn, type: string, fallback: string) {
  const k = ('notif.' + type) as TKey;
  return k in en ? t(k) : fallback;
}
