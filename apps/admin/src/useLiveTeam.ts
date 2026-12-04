import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase, useAuth, useCompanySettings, useRealtime, localDate, zonedToIso } from '@statewide/shared';
import type { Member, Membership, Profile, Shift, WorkSite } from '@statewide/shared';

export type LiveState = 'working' | 'break' | 'traveling' | 'outside' | 'closed' | 'unknown';

export interface LiveMember {
  profile: Profile;
  membership: Membership;
  shift: Shift | null;
  state: LiveState;
  stale: boolean; // no GPS for longer than the configured limit
}

/** Members of the CURRENT company + their current/today shifts + sites, kept live with Realtime. */
export function useLiveTeam() {
  const { companyId } = useAuth();
  const { settings, tz } = useCompanySettings();
  const [members, setMembers] = useState<Member[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [sites, setSites] = useState<WorkSite[]>([]);
  const [loading, setLoading] = useState(true);
  const timer = useRef<any>(null);

  const load = useCallback(async () => {
    if (!companyId) return;
    const today = localDate(new Date(), tz);
    const dayStart = zonedToIso(today, '00:00', tz);
    const [m, s, w] = await Promise.all([
      supabase.from('memberships').select('*, profile:profiles!memberships_user_id_fkey(*)').eq('company_id', companyId),
      supabase.from('shifts').select('*').eq('company_id', companyId)
        .or(`status.neq.closed,clock_in_at.gte."${dayStart}"`).order('clock_in_at', { ascending: false }),
      supabase.from('work_sites').select('*').eq('company_id', companyId).is('deleted_at', null).order('name'),
    ]);
    if (m.data) setMembers((m.data as Member[]).filter((x) => x.profile).sort((a, b) => a.profile.full_name.localeCompare(b.profile.full_name)));
    if (s.data) setShifts(s.data as Shift[]);
    if (w.data) setSites(w.data as WorkSite[]);
    setLoading(false);
  }, [companyId, tz]);

  useEffect(() => { setLoading(true); load(); }, [load]);
  const schedule = useCallback(() => { clearTimeout(timer.current); timer.current = setTimeout(load, 1500); }, [load]);
  useRealtime('team-' + companyId, [['shifts', `company_id=eq.${companyId}`], ['memberships', `company_id=eq.${companyId}`],
    ['work_sites', `company_id=eq.${companyId}`]], schedule, !!companyId);
  useEffect(() => { const id = setInterval(load, 60000); return () => clearInterval(id); }, [load]);

  const live: LiveMember[] = useMemo(() => {
    const staleMs = (settings?.gps_lost_minutes ?? 10) * 60000;
    const byEmp = new Map<string, Shift>();
    for (const s of shifts) {
      const cur = byEmp.get(s.employee_id);
      if (!cur || (cur.status === 'closed' && s.status !== 'closed')) byEmp.set(s.employee_id, s);
    }
    return members.map((m) => {
      const sh = byEmp.get(m.user_id) ?? null;
      let state: LiveState = 'unknown';
      let stale = false;
      if (sh) {
        if (sh.status === 'closed') state = 'closed';
        else {
          // during breaks location is intentionally not collected; never show an old position as current
          stale = sh.status !== 'break' && (!sh.last_seen_at || Date.now() - new Date(sh.last_seen_at).getTime() > staleMs);
          state = sh.outside_area ? 'outside' : sh.status;
        }
      }
      return { profile: m.profile, membership: m, shift: sh, state, stale };
    });
  }, [members, shifts, settings?.gps_lost_minutes]);

  return { members: live, rawMembers: members, sites, shifts, loading, reload: load, settings, tz };
}
