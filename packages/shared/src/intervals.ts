import type { TimeEvent } from './types';

export interface Interval {
  kind: 'work' | 'break' | 'travel';
  site_id: string | null;
  target_site_id: string | null;
  start: string;
  end: string | null;
  minutes: number;
  pending: boolean;
}

/** Mirrors the SQL view v_shift_intervals for display purposes. */
export function effectiveEvents(events: TimeEvent[]) {
  return events
    .filter((e) => !e.superseded_by && e.validation_status !== 'rejected')
    .sort((a, b) => a.event_time.localeCompare(b.event_time));
}

export function shiftIntervals(events: TimeEvent[], open: boolean, now = new Date()): Interval[] {
  const ev = effectiveEvents(events);
  const out: Interval[] = [];
  ev.forEach((e, i) => {
    if (e.type === 'clock_out') return;
    const next = ev[i + 1];
    const end = next ? next.event_time : open ? now.toISOString() : null;
    out.push({
      kind: e.type === 'start_break' ? 'break' : e.type === 'site_depart' ? 'travel' : 'work',
      site_id: e.site_id, target_site_id: e.target_site_id, start: e.event_time, end,
      minutes: end ? (new Date(end).getTime() - new Date(e.event_time).getTime()) / 60000 : 0,
      pending: e.validation_status === 'pending',
    });
  });
  return out;
}

export function summarize(intervals: Interval[], paidBreakMax = 20, travelPaid = true) {
  let work = 0, breakPaid = 0, breakUnpaid = 0, travel = 0;
  for (const i of intervals) {
    if (i.kind === 'work') work += i.minutes;
    else if (i.kind === 'break') { breakPaid += Math.min(i.minutes, paidBreakMax); breakUnpaid += Math.max(0, i.minutes - paidBreakMax); }
    else travel += i.minutes;
  }
  return { work, breakPaid, breakUnpaid, travel, paid: work + breakPaid + (travelPaid ? travel : 0) };
}
