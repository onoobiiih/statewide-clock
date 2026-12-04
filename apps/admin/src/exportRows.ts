import type { PayrollResult } from '@statewide/shared';

export interface ReportMeta {
  company: string;
  companyCode?: string;
  companyDetails?: string;   // address / contact line
  brandColor?: string;
  logoUrl?: string | null;
  signature?: string;
  from: string;
  to: string;
  generatedAt: string;
  siteName: (id: string | null) => string;
  labels: Record<string, string>; // translated column headers
}

export function employeeRows(r: PayrollResult, m: ReportMeta) {
  const L = m.labels;
  return r.employees.map((e) => ({
    [L.employee]: e.full_name,
    [L.rate]: e.hourly_rate,
    [L.work]: e.work_h,
    [L.break_paid]: e.break_paid_h,
    [L.break_unpaid]: e.break_unpaid_h,
    [L.travel]: e.travel_h,
    [L.paid]: e.paid_h,
    [L.regular]: e.regular_h,
    [L.overtime]: e.overtime_h,
    [L.gross]: e.gross_pay,
    [L.pending]: e.pending ? 'YES' : '',
  }));
}

export function dailyRows(r: PayrollResult, m: ReportMeta) {
  const L = m.labels;
  return r.employees.flatMap((e) => e.days.map((d) => ({
    [L.employee]: e.full_name, [L.date]: d.date, [L.work]: d.work_h, [L.break_paid]: d.break_paid_h,
    [L.break_unpaid]: d.break_unpaid_h, [L.travel]: d.travel_h, [L.regular]: d.regular_h, [L.overtime]: d.overtime_h,
    [L.gross]: d.pay, [L.pending]: d.pending ? 'YES' : '',
  })));
}

export function siteRows(r: PayrollResult, m: ReportMeta) {
  const L = m.labels;
  return r.sites.map((s) => ({ [L.site]: m.siteName(s.site_id), [L.paid]: s.paid_h, [L.cost]: s.cost }));
}

export function toCsv(rows: Record<string, unknown>[]) {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]!);
  const esc = (v: unknown) => {
    const s = v == null ? '' : String(v);
    // neutralise spreadsheet formula injection
    const safe = /^[=+\-@]/.test(s) && isNaN(Number(s)) ? `'${s}` : s;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return [cols.map(esc).join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n');
}


const h = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const usd = (v: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(v);

export const fileName = (m: ReportMeta, ext: string) => `ONOOBI-Timesheet_${m.companyCode ?? ''}_${m.from}_${m.to}.${ext}`;

export function csvText(r: PayrollResult, m: ReportMeta) {
  return '\uFEFF' + toCsv(dailyRows(r, m)) + '\n\n' + toCsv(employeeRows(r, m)) + '\n\n' + toCsv(siteRows(r, m));
}

export function reportHtml(r: PayrollResult, m: ReportMeta) {
  const L = m.labels;
  const table = (rows: Record<string, unknown>[], money: string[]) => {
    if (!rows.length) return `<p class="muted">—</p>`;
    const cols = Object.keys(rows[0]!);
    return `<table><thead><tr>${cols.map((c) => `<th>${h(c)}</th>`).join('')}</tr></thead><tbody>${
      rows.map((row) => `<tr>${cols.map((c) => `<td class="${typeof row[c] === 'number' ? 'num' : ''}">${
        money.includes(c) && typeof row[c] === 'number' ? usd(row[c] as number) : h(row[c])}</td>`).join('')}</tr>`).join('')
    }</tbody></table>`;
  };
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    @page { margin: 18mm 12mm; }
    body { font-family: -apple-system, Helvetica, Arial, sans-serif; color: #16181D; font-size: 10px; }
    header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 3px solid ${m.brandColor ?? '#4F46E5'}; padding-bottom: 8px; margin-bottom: 14px; }
    h1 { margin: 0; font-size: 20px; } h1 span { color: ${m.brandColor ?? '#4F46E5'}; }
    h2 { font-size: 13px; margin: 18px 0 6px; color: ${m.brandColor ?? '#4F46E5'}; }
    .muted { color: #6B7280; }
    .kpis { display: flex; gap: 10px; margin: 8px 0 4px; }
    .kpi { flex: 1; background: #F2F3F5; border-radius: 8px; padding: 8px 10px; }
    .kpi b { display: block; font-size: 16px; }
    table { width: 100%; border-collapse: collapse; }
    th { background: #F2F3F5; text-align: left; padding: 5px; font-size: 9px; text-transform: uppercase; }
    td { padding: 5px; border-bottom: 1px solid #E4E6EA; }
    td.num { text-align: right; font-variant-numeric: tabular-nums; }
    footer { margin-top: 18px; font-size: 8px; color: #6B7280; }
  </style></head><body>
    <header>
      <div>${m.logoUrl ? `<img src="${h(m.logoUrl)}" style="height:40px;margin-bottom:6px"/>` : `<h1>${h(m.company)}</h1>`}
        <div class="muted">${h([m.company, m.companyCode].filter(Boolean).join(' · '))}</div>
        ${m.companyDetails ? `<div class="muted">${h(m.companyDetails)}</div>` : ''}</div>
      <div style="text-align:right"><b>${h(L.title)}</b><br/>${h(m.from)} → ${h(m.to)}</div>
    </header>
    <div class="kpis">
      <div class="kpi">${h(L.paid)}<b>${r.totals.paid_h.toFixed(2)} h</b></div>
      <div class="kpi">${h(L.overtime)}<b>${r.totals.overtime_h.toFixed(2)} h</b></div>
      <div class="kpi">${h(L.travel)}<b>${r.totals.travel_h.toFixed(2)} h</b></div>
      <div class="kpi">${h(L.gross)}<b>${usd(r.totals.gross_pay)}</b></div>
    </div>
    <h2>${h(L.summary_sheet)}</h2>${table(employeeRows(r, m), [L.rate, L.gross])}
    <h2>${h(L.sites_sheet)}</h2>${table(siteRows(r, m), [L.cost])}
    <h2>${h(L.daily_sheet)}</h2>${table(dailyRows(r, m), [L.gross])}
    <footer>${h(L.footer)} · ${h(m.generatedAt)}<br/>${h(m.signature ?? 'Powered by ONOOBI Technologies')}</footer>
  </body></html>`;
  return html;
}
