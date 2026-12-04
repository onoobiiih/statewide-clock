import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import {
  supabase, useAuth, useCompanySettings, useRealtime, localDate, weekStart, computePayroll,
} from '@statewide/shared';
import type { DailyHoursRow, Shift, WorkSite, ShiftStatus } from '@statewide/shared';
import { flushQueue, getFailed, getQueue, QueuedEvent, FailedEvent } from './clock';

/** Everything the Home screen needs, including optimistic state from records queued offline. */
export function useMyDay() {
  const { profile, membership, companyId } = useAuth();
  const { settings, tz } = useCompanySettings();
  const [shift, setShift] = useState<Shift | null>(null);
  const [sites, setSites] = useState<WorkSite[]>([]);
  const [rows, setRows] = useState<DailyHoursRow[]>([]);
  const [queue, setQueue] = useState<QueuedEvent[]>([]);
  const [failed, setFailed] = useState<FailedEvent[]>([]);
  const [online, setOnline] = useState(true);
  const [loadedAt, setLoadedAt] = useState(Date.now());
  const [loading, setLoading] = useState(true);
  const [departTarget, setDepartTarget] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!profile || !companyId) return;
    const today = localDate(new Date(), tz);
    const wk = weekStart(today, settings?.week_start_dow ?? 0);
    const [s, a, h, q, f] = await Promise.all([
      supabase.from('shifts').select('*').eq('employee_id', profile.id).neq('status', 'closed').maybeSingle(),
      supabase.from('work_sites').select('*').eq('company_id', companyId).eq('active', true).is('deleted_at', null).order('name'),
      supabase.rpc('hours_daily', { p_company_id: companyId, p_from: wk, p_to: today, p_employee: profile.id }),
      getQueue(), getFailed(),
    ]);
    if (!s.error) {
      const raw = (s.data as Shift) ?? null;
      const sh = raw && raw.company_id === companyId ? raw : null;  // an open shift in another company is not shown here
      setShift(sh);
      if (sh?.status === 'traveling') {
        const { data: dep } = await supabase.from('time_events').select('target_site_id')
          .eq('shift_id', sh.id).eq('type', 'site_depart').order('event_time', { ascending: false }).limit(1).maybeSingle();
        setDepartTarget(dep?.target_site_id ?? null);
      } else setDepartTarget(null);
    }
    if (!a.error) setSites((a.data as WorkSite[]).filter((x) => (!x.start_date || x.start_date <= today) && (!x.end_date || x.end_date >= today)));
    if (!h.error) setRows((h.data as DailyHoursRow[]) ?? []);
    setQueue(q); setFailed(f);
    setLoadedAt(Date.now());
    setLoading(false);
  }, [profile?.id, companyId, tz, settings?.week_start_dow]);

  useEffect(() => { load(); }, [load]);

  // sync offline records when the connection returns / app comes to foreground
  useEffect(() => {
    const unsub = NetInfo.addEventListener(async (st) => {
      const on = st.isConnected !== false;
      setOnline(on);
      if (on && profile) { const r = await flushQueue(profile.id, tz); if (r.sent || r.failed) load(); }
    });
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') load(); });
    const timer = setInterval(load, 60000);
    return () => { unsub(); sub.remove(); clearInterval(timer); };
  }, [profile?.id, load, tz]);

  useRealtime('myshift', [['shifts', profile ? `employee_id=eq.${profile.id}` : undefined], ['site_assignments', profile ? `employee_id=eq.${profile.id}` : undefined]],
    () => load(), !!profile);

  // Effective status = server state + queued offline actions
  const effective = useMemo(() => {
    let status: ShiftStatus | 'none' = shift ? shift.status : 'none';
    let siteId = shift?.current_site_id ?? null;
    let clockIn = shift?.clock_in_at ?? null;
    let targetSite: string | null = shift?.status === 'traveling' ? departTarget : null;
    for (const ev of queue.filter((q) => q.company_id === companyId)) {
      switch (ev.type) {
        case 'clock_in': status = 'working'; siteId = ev.site_id; clockIn = ev.client_time; break;
        case 'start_break': status = 'break'; break;
        case 'end_break': status = 'working'; break;
        case 'site_depart': status = 'traveling'; targetSite = ev.site_id; siteId = null; break;
        case 'site_arrive': status = 'working'; siteId = ev.site_id; break;
        case 'clock_out': status = 'none'; siteId = null; clockIn = null; break;
      }
    }
    return { status: status === 'closed' ? 'none' : status, siteId, clockIn, targetSite } as {
      status: ShiftStatus | 'none'; siteId: string | null; clockIn: string | null; targetSite: string | null;
    };
  }, [shift, queue, departTarget]);

  const today = localDate(new Date(), tz);
  const sinceLoadMin = (Date.now() - loadedAt) / 60000;
  const runningExtra = effective.status === 'working' || effective.status === 'traveling' ? sinceLoadMin : 0;
  const paidMinutes = (r: DailyHoursRow) => Number(r.work_minutes) + Number(r.break_paid_minutes)
    + (settings?.travel_pay_mode === 'unpaid' ? 0 : Number(r.travel_minutes));
  const todayMinutes = rows.filter((r) => r.work_date === today).reduce((a, r) => a + paidMinutes(r), 0) + runningExtra;
  const weekMinutes = rows.reduce((a, r) => a + paidMinutes(r), 0) + runningExtra;

  const weekPay = useMemo(() => {
    if (!profile || !settings) return null;
    return computePayroll(rows, [{ id: profile.id, full_name: profile.full_name, hourly_rate: Number(membership?.hourly_rate ?? 0) }], settings).employees[0] ?? null;
  }, [rows, profile, settings, membership?.hourly_rate]);

  return { profile, membership, companyId, settings, tz, shift, sites, effective, todayMinutes, weekMinutes, weekPay, queue, failed, online, loading, reload: load };
}
