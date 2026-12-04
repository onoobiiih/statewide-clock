// Run: npx tsx packages/shared/src/payroll.test.ts
import assert from 'node:assert/strict';
import { computePayroll, weekStart } from './payroll';
import type { DailyHoursRow } from './types';

const settings = { week_start_dow: 0, ot_weekly_threshold_h: 40, ot_daily_threshold_h: null, ot_multiplier: 1.5, travel_pay_mode: 'paid' as const };
const emp = [{ id: 'e1', full_name: 'Ana', hourly_rate: 20 }];
const day = (date: string, work: number, extra: Partial<DailyHoursRow> = {}): DailyHoursRow => ({
  employee_id: 'e1', work_date: date, site_id: 's1', work_minutes: work * 60, break_paid_minutes: 0,
  break_unpaid_minutes: 0, travel_minutes: 0, pending: false, ...extra,
});

// weekStart: 2026-12-04 is a Friday → week starts Sunday 2026-11-29
assert.equal(weekStart('2026-12-04', 0), '2026-11-29');
assert.equal(weekStart('2026-11-29', 0), '2026-11-29');
assert.equal(weekStart('2026-12-04', 1), '2026-11-30');

// 5 x 9h = 45h → 40 regular + 5 OT, OT falls on the last day
{
  const rows = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'].map((d) => day(d, 9));
  const r = computePayroll(rows, emp, settings);
  const e = r.employees[0];
  assert.equal(e.regular_h, 40);
  assert.equal(e.overtime_h, 5);
  assert.equal(e.gross_pay, 40 * 20 + 5 * 30);
  assert.equal(e.days[3].overtime_h, 0);
  assert.equal(e.days[4].overtime_h, 5);
  assert.equal(r.sites[0].cost, 950);
}

// Two different weeks never mix
{
  const rows = [day('2026-11-28', 30), day('2026-11-29', 30)]; // Sat (week A) and Sun (week B)
  const r = computePayroll(rows, emp, settings);
  assert.equal(r.employees[0].overtime_h, 0);
}

// Daily OT (8h) + weekly OT without double counting
{
  const rows = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'].map((d) => day(d, 10));
  const r = computePayroll(rows, emp, { ...settings, ot_daily_threshold_h: 8 });
  // daily OT = 2h x 5 = 10h; regular = 8h x 5 = 40h → no extra weekly OT
  assert.equal(r.employees[0].overtime_h, 10);
  assert.equal(r.employees[0].regular_h, 40);
}

// Paid breaks + travel paid/unpaid, cost split across sites
{
  const rows = [
    day('2026-12-01', 4, { site_id: 'A', break_paid_minutes: 15, break_unpaid_minutes: 30, travel_minutes: 30 }),
    day('2026-12-01', 3.5, { site_id: 'B' }),
  ];
  const paid = computePayroll(rows, emp, settings);
  assert.equal(paid.employees[0].paid_h, 8.25);
  const unpaid = computePayroll(rows, emp, { ...settings, travel_pay_mode: 'unpaid' });
  assert.equal(unpaid.employees[0].paid_h, 7.75);
  assert.equal(unpaid.employees[0].travel_h, 0.5);
  const a = paid.sites.find((s) => s.site_id === 'A')!;
  const b = paid.sites.find((s) => s.site_id === 'B')!;
  assert.equal(a.paid_h, 4.75);
  assert.equal(a.cost + b.cost, 8.25 * 20);
}

console.log('payroll tests passed');
