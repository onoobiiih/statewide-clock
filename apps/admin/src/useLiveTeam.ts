import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase, useCompanySettings, useRealtime, localDate, zonedToIso, addDays } from '@statewide/shared';
import type { Profile, Shift, WorkSite } from '@statewide/shared';

export type LiveState = 'working' | 'break' | 'traveling' | 'outside' | 'closed' | 'unknown';

export interface LiveMember {
  profile: Profile;
  shift: Shift | null;
  state: LiveState;
  stale: boolean; // no GPS for longer than the configured limit
}

/** Employees + their current/today shifts + sites, kept live with Realtime. */
export function useLiveTeam() {
  const { settings, tz } = useCompanySettings();
  const [employees, setEmployees] = useState<Profile[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [sites, setSites] = useState<WorkSite[]>([]);
  const [loading, setLoading] = useState(true);
  const timer = useRef<any>(null);

  const load = useCallback(async () => {
    const today = localDate(new Date(), tz);
    const dayStart = zonedToIso(today, '00:00', tz);
    const [e, s, w] = await Promise.all([
      supabase.from('profiles').select('*').eq('role', 'employee').order('full_name'),
      supabase.from('shifts').select('*').or(`status.neq.closed,clock_in_at.gte."${dayStart}"`).order('clock_in_at', { ascending: false }),
      supabase.from('work_sites').select('*').is('deleted_at', null).order('name'),
    ]);
    if (e.data) setEmployees(e.data as Profile[]);
    if (s.data) setShifts(s.data as Shift[]);
    if (w.data) setSites(w.data as WorkSite[]);
    setLoading(false);
  }, [tz]);

  useEffect(() => { load(); }, [load]);
  // debounce bursts of realtime events (every GPS ping updates a shift row)
  const schedule = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(load, 1500);
  }, [load]);
  useRealtime('team', [['shifts'], ['profiles'], ['work_sites']], schedule);
  useEffect(() => { const id = setInterval(load, 60000); return () => clearInterval(id); }, [load]);

  const members: LiveMember[] = useMemo(() => {
    const staleMs = (settings?.gps_lost_minutes ?? 10) * 60000;
    const byEmp = new Map<string, Shift>();
    for (const s of shifts) {
      const cur = byEmp.get(s.employee_id);
      if (!cur || (cur.status === 'closed' && s.status !== 'closed')) byEmp.set(s.employee_id, s);
    }
    return employees.map((p) => {
      const sh = byEmp.get(p.id) ?? null;
      let state: LiveState = 'unknown';
      let stale = false;
      if (sh) {
        if (sh.status === 'closed') state = 'closed';
        else {
          stale = !sh.last_seen_at || Date.now() - new Date(sh.last_seen_at).getTime() > staleMs;
          state = sh.outside_area ? 'outside' : sh.status;
        }
      }
      return { profile: p, shift: sh, state, stale };
    });
  }, [employees, shifts, settings?.gps_lost_minutes]);

  return { members, sites, shifts, employees, loading, reload: load, settings, tz, yesterday: addDays(localDate(new Date(), tz), -1) };
}
