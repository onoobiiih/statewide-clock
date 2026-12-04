// Pure payroll calculations (no React / no network) — unit tested in payroll.test.ts
import type { CompanySettings, DailyHoursRow } from './types';

export type PayrollSettings = Pick<CompanySettings,
  'week_start_dow' | 'ot_weekly_threshold_h' | 'ot_daily_threshold_h' | 'ot_multiplier' | 'travel_pay_mode'>;

export interface EmployeeRate { id: string; full_name: string; hourly_rate: number }

export interface DayResult {
  employee_id: string;
  date: string;
  week_start: string;
  work_h: number;
  break_paid_h: number;
  break_unpaid_h: number;
  travel_h: number;
  paid_h: number;
  regular_h: number;
  overtime_h: number;
  pay: number;
  pending: boolean;
}

export interface EmployeeSummary {
  employee_id: string;
  full_name: string;
  hourly_rate: number;
  work_h: number;
  break_paid_h: number;
  break_unpaid_h: number;
  travel_h: number;
  paid_h: number;
  regular_h: number;
  overtime_h: number;
  regular_pay: number;
  overtime_pay: number;
  gross_pay: number;
  pending: boolean;
  days: DayResult[];
}

export interface SiteCost { site_id: string | null; paid_h: number; cost: number }

export interface PayrollResult {
  employees: EmployeeSummary[];
  sites: SiteCost[];
  totals: { paid_h: number; overtime_h: number; travel_h: number; gross_pay: number };
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Start of the work week (YYYY-MM-DD) containing `date`. */
export function weekStart(date: string, weekStartDow: number): string {
  const d = new Date(date + 'T00:00:00Z');
  const diff = (d.getUTCDay() - weekStartDow + 7) % 7;
  d.setUTCDate(d.getUTCDate() - diff);
  return d.toISOString().slice(0, 10);
}

/**
 * Computes regular and overtime hours.
 * - Daily OT (optional, e.g. California-style): minutes beyond the daily threshold.
 * - Weekly OT (FLSA 40h rule): regular minutes beyond the weekly threshold, counted in
 *   chronological order so hours are never counted twice as overtime.
 * - Paid time = work + paid short breaks + travel (when travel_pay_mode = 'paid').
 */
export function computePayroll(rows: DailyHoursRow[], employees: EmployeeRate[], settings: PayrollSettings): PayrollResult {
  const rate = new Map(employees.map((e) => [e.id, e]));
  const travelPaid = settings.travel_pay_mode === 'paid';
  const weeklyThr = Number(settings.ot_weekly_threshold_h) * 60;
  const dailyThr = settings.ot_daily_threshold_h == null ? null : Number(settings.ot_daily_threshold_h) * 60;
  const mult = Number(settings.ot_multiplier);

  // group by employee → date
  const byEmp = new Map<string, Map<string, DailyHoursRow[]>>();
  for (const r of rows) {
    if (!byEmp.has(r.employee_id)) byEmp.set(r.employee_id, new Map());
    const days = byEmp.get(r.employee_id)!;
    if (!days.has(r.work_date)) days.set(r.work_date, []);
    days.get(r.work_date)!.push(r);
  }

  const siteCost = new Map<string | null, { paid: number; cost: number }>();
  const employeesOut: EmployeeSummary[] = [];

  for (const [empId, days] of byEmp) {
    const emp = rate.get(empId);
    const hourly = Number(emp?.hourly_rate ?? 0);
    const dates = [...days.keys()].sort();
    const weekRegular = new Map<string, number>();
    const dayResults: DayResult[] = [];

    for (const date of dates) {
      const parts = days.get(date)!;
      const work = sum(parts, (p) => Number(p.work_minutes));
      const bPaid = sum(parts, (p) => Number(p.break_paid_minutes));
      const bUnpaid = sum(parts, (p) => Number(p.break_unpaid_minutes));
      const travel = sum(parts, (p) => Number(p.travel_minutes));
      const paid = work + bPaid + (travelPaid ? travel : 0);

      const dailyOt = dailyThr == null ? 0 : Math.max(0, paid - dailyThr);
      let regular = paid - dailyOt;
      const wk = weekStart(date, settings.week_start_dow);
      const before = weekRegular.get(wk) ?? 0;
      const weeklyOt = Math.max(0, before + regular - weeklyThr) - Math.max(0, before - weeklyThr);
      regular -= weeklyOt;
      weekRegular.set(wk, before + regular);
      const ot = dailyOt + weeklyOt;
      const pay = (regular / 60) * hourly + (ot / 60) * hourly * mult;

      // allocate the day's cost to sites proportionally to paid minutes
      for (const p of parts) {
        const pPaid = Number(p.work_minutes) + Number(p.break_paid_minutes) + (travelPaid ? Number(p.travel_minutes) : 0);
        const share = paid > 0 ? pPaid / paid : 0;
        const cur = siteCost.get(p.site_id) ?? { paid: 0, cost: 0 };
        cur.paid += pPaid; cur.cost += pay * share;
        siteCost.set(p.site_id, cur);
      }

      dayResults.push({
        employee_id: empId, date, week_start: wk,
        work_h: r2(work / 60), break_paid_h: r2(bPaid / 60), break_unpaid_h: r2(bUnpaid / 60),
        travel_h: r2(travel / 60), paid_h: r2(paid / 60), regular_h: r2(regular / 60), overtime_h: r2(ot / 60),
        pay: r2(pay), pending: parts.some((p) => p.pending),
      });
    }

    const regH = sum(dayResults, (d) => d.regular_h);
    const otH = sum(dayResults, (d) => d.overtime_h);
    employeesOut.push({
      employee_id: empId,
      full_name: emp?.full_name ?? '—',
      hourly_rate: hourly,
      work_h: r2(sum(dayResults, (d) => d.work_h)),
      break_paid_h: r2(sum(dayResults, (d) => d.break_paid_h)),
      break_unpaid_h: r2(sum(dayResults, (d) => d.break_unpaid_h)),
      travel_h: r2(sum(dayResults, (d) => d.travel_h)),
      paid_h: r2(sum(dayResults, (d) => d.paid_h)),
      regular_h: r2(regH),
      overtime_h: r2(otH),
      regular_pay: r2(regH * hourly),
      overtime_pay: r2(otH * hourly * mult),
      gross_pay: r2(regH * hourly + otH * hourly * mult),
      pending: dayResults.some((d) => d.pending),
      days: dayResults,
    });
  }

  employeesOut.sort((a, b) => a.full_name.localeCompare(b.full_name));
  const sites = [...siteCost.entries()].map(([site_id, v]) => ({ site_id, paid_h: r2(v.paid / 60), cost: r2(v.cost) }))
    .sort((a, b) => b.cost - a.cost);

  return {
    employees: employeesOut,
    sites,
    totals: {
      paid_h: r2(sum(employeesOut, (e) => e.paid_h)),
      overtime_h: r2(sum(employeesOut, (e) => e.overtime_h)),
      travel_h: r2(sum(employeesOut, (e) => e.travel_h)),
      gross_pay: r2(sum(employeesOut, (e) => e.gross_pay)),
    },
  };
}

function sum<T>(arr: T[], f: (x: T) => number) {
  return arr.reduce((acc, x) => acc + (Number.isFinite(f(x)) ? f(x) : 0), 0);
}
