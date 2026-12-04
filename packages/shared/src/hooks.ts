import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, useWindowDimensions } from 'react-native';
import { supabase } from './supabase';
import type { CompanySettings } from './types';
import { DEFAULT_TZ } from './format';
import { useAuth } from './auth';

export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const id = setInterval(() => setNow(new Date()), intervalMs); return () => clearInterval(id); }, [intervalMs]);
  return now;
}

/** Settings and time zone of the company currently selected by the user. */
export function useCompanySettings() {
  const { companyId, company } = useAuth();
  const [s, setS] = useState<CompanySettings | null>(null);
  const load = useCallback(async () => {
    if (!companyId) { setS(null); return; }
    const { data } = await supabase.from('company_settings').select('*').eq('company_id', companyId).maybeSingle();
    if (data) setS(data as CompanySettings);
  }, [companyId]);
  useEffect(() => { load(); }, [load]);
  return { settings: s, tz: company?.timezone ?? DEFAULT_TZ, reload: load };
}

/**
 * Subscribes to Postgres changes (RLS applies) and calls onChange.
 * `tables`: list of [table, filter?]
 */
export function useRealtime(key: string, tables: [string, string?][], onChange: (payload: any) => void, enabled = true) {
  const cb = useRef(onChange);
  cb.current = onChange;
  useEffect(() => {
    if (!enabled) return;
    let ch = supabase.channel(`rt-${key}-${Math.random().toString(36).slice(2)}`);
    for (const [table, filter] of tables) {
      ch = ch.on('postgres_changes' as any, { event: '*', schema: 'public', table, ...(filter ? { filter } : {}) }, (p: any) => cb.current(p));
    }
    ch.subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [key, enabled, JSON.stringify(tables)]);
}

/** Simple async loader with refresh */
export function useLoader<T>(fn: () => Promise<T>, deps: any[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async () => {
    setLoading(true);
    try { setData(await fn()); setError(null); } catch (e: any) { setError(e?.message ?? 'error'); }
    finally { setLoading(false); }
  }, deps);
  useEffect(() => { run(); }, [run]);
  return { data, loading, error, reload: run, setData };
}

/** True on desktop-sized browser windows (used for sidebar navigation). */
export function useIsWideWeb() {
  const { width } = useWindowDimensions();
  return Platform.OS === 'web' && width >= 900;
}
