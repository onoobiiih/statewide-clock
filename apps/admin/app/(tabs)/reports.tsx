import React, { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import {
  Banner, Body, Button, Card, Chip, DateTimeField, Empty, Label, ListItem, Row, Screen, Segmented,
  addDays, brandingUrl, ONOOBI, useAuth, Title, computePayroll, formatDateTime, formatHours, formatUSD, localDate, startOfMonth, supabase,
  useCompanySettings, useI18n, useLoader, useTheme, weekStart, spacing,
} from '@statewide/shared';
import type { DailyHoursRow, WorkSite } from '@statewide/shared';
import { exportCsv, exportPdf, exportXlsx, ReportMeta } from '../../src/exporters';

type Preset = 'today' | 'week' | 'last_week' | 'month' | 'custom';

export default function Reports() {
  const { t, lang } = useI18n();
  const { theme } = useTheme();
  const { settings, tz } = useCompanySettings();
  const { companyId, company, can } = useAuth();
  const today = localDate(new Date(), tz);
  const wk = weekStart(today, settings?.week_start_dow ?? 0);
  const [preset, setPreset] = useState<Preset>('week');
  const [cFrom, setCFrom] = useState(new Date(Date.now() - 13 * 86400000));
  const [cTo, setCTo] = useState(new Date());
  const [emp, setEmp] = useState<string | null>(null);
  const [view, setView] = useState<'employees' | 'sites'>('employees');
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const [from, to] = useMemo((): [string, string] => {
    switch (preset) {
      case 'today': return [today, today];
      case 'week': return [wk, today];
      case 'last_week': return [addDays(wk, -7), addDays(wk, -1)];
      case 'month': return [startOfMonth(today), today];
      default: return [localDate(cFrom, tz), localDate(cTo, tz)];
    }
  }, [preset, today, wk, cFrom, cTo, tz]);

  const { data, loading, reload } = useLoader(async () => {
    // weekly overtime needs the whole first week, so fetch from its start and trim afterwards
    const fetchFrom = weekStart(from, settings?.week_start_dow ?? 0);
    const [h, p, s] = await Promise.all([
      supabase.rpc('hours_daily', { p_company_id: companyId, p_from: fetchFrom, p_to: to, p_employee: emp }),
      supabase.from('memberships').select('user_id, hourly_rate, status, profile:profiles!memberships_user_id_fkey(full_name)').eq('company_id', companyId!),
      supabase.from('work_sites').select('id,name,project_code').eq('company_id', companyId!),
    ]);
    if (h.error) throw h.error;
    const employees = ((p.data ?? []) as any[]).map((m) => ({ id: m.user_id as string, full_name: (m.profile?.full_name ?? '—') as string, hourly_rate: Number(m.hourly_rate), active: m.status === 'active' }));
    return { rows: (h.data ?? []) as DailyHoursRow[], employees, sites: (s.data ?? []) as WorkSite[] };
  }, [from, to, emp, companyId, settings?.week_start_dow]);

  const result = useMemo(() => {
    if (!data || !settings) return null;
    const full = computePayroll(data.rows, data.employees.map((e) => ({ id: e.id, full_name: e.full_name, hourly_rate: e.hourly_rate })), settings);
    // keep only days inside the selected range (OT already computed with full-week context)
    const inRange = (d: string) => d >= from && d <= to;
    const employees = full.employees.map((e) => {
      const days = e.days.filter((d) => inRange(d.date));
      const sum = (f: (x: typeof days[number]) => number) => Math.round(days.reduce((a, d) => a + f(d), 0) * 100) / 100;
      const regular_h = sum((d) => d.regular_h), overtime_h = sum((d) => d.overtime_h);
      return { ...e, days, work_h: sum((d) => d.work_h), break_paid_h: sum((d) => d.break_paid_h), break_unpaid_h: sum((d) => d.break_unpaid_h),
        travel_h: sum((d) => d.travel_h), paid_h: sum((d) => d.paid_h), regular_h, overtime_h,
        regular_pay: Math.round(regular_h * e.hourly_rate * 100) / 100,
        overtime_pay: Math.round(overtime_h * e.hourly_rate * Number(settings.ot_multiplier) * 100) / 100,
        gross_pay: sum((d) => d.pay), pending: days.some((d) => d.pending) };
    }).filter((e) => e.days.length);
    const sites = computePayroll(data.rows.filter((r) => inRange(r.work_date)), data.employees.map((e) => ({ id: e.id, full_name: e.full_name, hourly_rate: e.hourly_rate })), settings).sites;
    const r2 = (n: number) => Math.round(n * 100) / 100;
    return {
      employees, sites,
      totals: {
        paid_h: r2(employees.reduce((a, e) => a + e.paid_h, 0)), overtime_h: r2(employees.reduce((a, e) => a + e.overtime_h, 0)),
        travel_h: r2(employees.reduce((a, e) => a + e.travel_h, 0)), gross_pay: r2(employees.reduce((a, e) => a + e.gross_pay, 0)),
      },
    };
  }, [data, settings, from, to]);

  const siteName = (id: string | null) => data?.sites.find((s) => s.id === id)?.name ?? t('reports.no_site');

  const meta = (): ReportMeta => ({
    company: company?.branding?.display_name || company?.trade_name || '', companyCode: company?.code,
    companyDetails: [company?.address, company?.city, company?.state, company?.phone].filter(Boolean).join(', '),
    brandColor: theme.primary, logoUrl: brandingUrl(company?.branding?.logo_light_path || company?.branding?.logo_path), signature: ONOOBI.signature,
    from, to, generatedAt: formatDateTime(new Date(), lang, tz), siteName,
    labels: {
      title: t('reports.title'), employee: t('reports.col_employee'), rate: t('reports.col_rate'), work: t('reports.col_work'),
      break_paid: t('reports.col_break_paid'), break_unpaid: t('reports.col_break_unpaid'), travel: t('reports.col_travel'),
      paid: t('reports.col_paid'), regular: t('reports.col_regular'), overtime: t('reports.col_overtime'), gross: t('reports.col_gross'),
      pending: t('reports.col_pending'), date: t('reports.col_date'), site: t('reports.col_site'), cost: t('reports.col_cost'),
      summary_sheet: t('reports.sheet_summary'), daily_sheet: t('reports.sheet_daily'), sites_sheet: t('reports.sheet_sites'),
      footer: t('reports.footer'),
    },
  });

  const doExport = async (kind: 'pdf' | 'xlsx' | 'csv') => {
    if (!result) return;
    setErr(null); setBusy(kind);
    try {
      const m = meta();
      if (kind === 'pdf') await exportPdf(result, m);
      else if (kind === 'xlsx') await exportXlsx(result, m);
      else await exportCsv(result, m);
    } catch (e: any) { setErr(e.message); } finally { setBusy(null); }
  };

  return (
    <Screen refreshing={loading} onRefresh={reload}>
      <Title sub={t('reports.subtitle')}>{t('nav.reports')}</Title>
      <Row gap={2} style={{ flexWrap: 'wrap' }}>
        {(['today', 'week', 'last_week', 'month', 'custom'] as Preset[]).map((p) => (
          <Chip key={p} label={t(`reports.preset_${p}`)} selected={preset === p} onPress={() => setPreset(p)} />
        ))}
      </Row>
      {preset === 'custom' && (
        <Card style={{ gap: spacing(2) }}>
          <DateTimeField mode="date" label={t('reports.from')} value={cFrom} onChange={setCFrom} maximumDate={new Date()} />
          <DateTimeField mode="date" label={t('reports.to')} value={cTo} onChange={setCTo} maximumDate={new Date()} />
        </Card>
      )}
      <Row gap={2} style={{ flexWrap: 'wrap' }}>
        <Chip label={t('reports.all_employees')} selected={!emp} onPress={() => setEmp(null)} />
        {data?.employees.filter((e) => e.active).map((e) => <Chip key={e.id} label={e.full_name} selected={emp === e.id} onPress={() => setEmp(e.id)} />)}
      </Row>

      <Card style={{ gap: spacing(2) }}>
        <Body muted>{from} → {to} · USD</Body>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing(4) }}>
          <Kpi label={t('reports.col_paid')} value={formatHours(result?.totals.paid_h ?? 0)} />
          <Kpi label={t('reports.col_overtime')} value={formatHours(result?.totals.overtime_h ?? 0)} color={theme.danger} />
          <Kpi label={t('reports.col_travel')} value={formatHours(result?.totals.travel_h ?? 0)} />
          {can('payroll.view') && <Kpi label={t('reports.col_gross')} value={formatUSD(result?.totals.gross_pay ?? 0)} color={theme.success} />}
        </View>
        <Body muted style={{ fontSize: 12 }}>{t('reports.rules', {
          w: settings?.ot_weekly_threshold_h ?? 40, m: settings?.ot_multiplier ?? 1.5,
          d: settings?.ot_daily_threshold_h ? t('reports.daily_rule', { h: settings.ot_daily_threshold_h }) : '',
          tr: settings?.travel_pay_mode === 'unpaid' ? t('reports.travel_unpaid') : t('reports.travel_paid'),
        })}</Body>
      </Card>

      <Row gap={2}>
        <Button style={{ flex: 1 }} title="PDF" icon="document-text-outline" variant="secondary" loading={busy === 'pdf'} onPress={() => doExport('pdf')} />
        <Button style={{ flex: 1 }} title="Excel" icon="grid-outline" variant="secondary" loading={busy === 'xlsx'} onPress={() => doExport('xlsx')} />
        <Button style={{ flex: 1 }} title="CSV" icon="list-outline" variant="secondary" loading={busy === 'csv'} onPress={() => doExport('csv')} />
      </Row>
      {err ? <Banner tone="danger" text={err} /> : null}
      {result?.employees.some((e) => e.pending) && <Banner tone="warning" text={t('reports.has_pending')} />}

      <Segmented value={view} onChange={setView} options={[{ value: 'employees', label: t('reports.by_employee') }, { value: 'sites', label: t('reports.by_site') }]} />
      <Card>
        {view === 'employees' ? (
          <>
            {!result?.employees.length && <Empty icon="stats-chart-outline" text={t('reports.empty')} />}
            {result?.employees.map((e) => (
              <ListItem key={e.employee_id} icon="person-outline" title={e.full_name}
                subtitle={`${t('reports.col_regular')} ${e.regular_h.toFixed(2)}h · ${t('reports.col_overtime')} ${e.overtime_h.toFixed(2)}h · ${t('reports.col_travel')} ${e.travel_h.toFixed(2)}h${e.pending ? ' · ⚠︎' : ''}`}
                right={<Text style={{ fontWeight: '800', color: theme.text }}>{formatUSD(e.gross_pay)}</Text>} />
            ))}
          </>
        ) : (
          <>
            {!result?.sites.length && <Empty icon="business-outline" text={t('reports.empty')} />}
            {result?.sites.map((s) => (
              <ListItem key={s.site_id ?? 'none'} icon="business-outline" title={siteName(s.site_id)}
                subtitle={formatHours(s.paid_h)} right={<Text style={{ fontWeight: '800', color: theme.text }}>{formatUSD(s.cost)}</Text>} />
            ))}
          </>
        )}
      </Card>
      <Label>{t('reports.disclaimer')}</Label>
    </Screen>
  );
}

function Kpi({ label, value, color }: { label: string; value: string; color?: string }) {
  const { theme } = useTheme();
  return (
    <View style={{ minWidth: '40%' }}>
      <Text style={{ fontSize: 22, fontWeight: '800', color: color ?? theme.text }}>{value}</Text>
      <Text style={{ color: theme.textMuted, fontSize: 12, fontWeight: '600' }}>{label}</Text>
    </View>
  );
}
