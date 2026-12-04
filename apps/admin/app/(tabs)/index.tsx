import React, { useCallback, useRef } from 'react';
import { Pressable, Text, View, useWindowDimensions } from 'react-native';
import { router } from 'expo-router';
import {
  Avatar, Banner, Body, Card, Empty, FadeIn, Label, ListItem, Row, Screen, Signature, StatusPill,
  computePayroll, formatDateTime, formatHours, formatMinutes, formatUSD, localDate, notificationTitle, supabase,
  useAuth, useI18n, useLoader, useRealtime, useTheme, weekStart, spacing, radius,
} from '@statewide/shared';
import type { AppNotification, DailyHoursRow, DashboardStats } from '@statewide/shared';
import { useLiveTeam } from '../../src/useLiveTeam';
import { LiveMap, MapLegend, memberColor } from '../../src/LiveMap';

/** Overview: a calm page — key numbers, who is on the clock, live map and recent activity. */
export default function Overview() {
  const { t, lang } = useI18n();
  const { theme } = useTheme();
  const { company, companyId, profile, can } = useAuth();
  const team = useLiveTeam();
  const { tz, settings } = team;
  const { width } = useWindowDimensions();
  const wide = width >= 1000;
  const debounce = useRef<any>(null);

  const { data, reload, loading } = useLoader(async () => {
    if (!companyId) return null;
    const today = localDate(new Date(), tz);
    const wk = weekStart(today, settings?.week_start_dow ?? 0);
    const [stats, alerts, hours] = await Promise.all([
      supabase.rpc('dashboard_stats', { p_company_id: companyId }),
      supabase.from('notifications').select('*').eq('company_id', companyId).is('recipient_id', null)
        .order('created_at', { ascending: false }).limit(8),
      supabase.rpc('hours_daily', { p_company_id: companyId, p_from: wk, p_to: today }),
    ]);
    let week = { hours: 0, ot: 0, cost: 0 };
    if (settings && hours.data) {
      const r = computePayroll(hours.data as DailyHoursRow[], team.rawMembers.map((m) => ({ id: m.user_id, full_name: m.profile.full_name, hourly_rate: Number(m.hourly_rate) })), settings);
      week = { hours: r.totals.paid_h, ot: r.totals.overtime_h, cost: r.totals.gross_pay };
    }
    return { stats: stats.data as DashboardStats | null, alerts: (alerts.data ?? []) as AppNotification[], week };
  }, [companyId, tz, settings?.week_start_dow, team.rawMembers.length]);

  const refresh = useCallback(() => { clearTimeout(debounce.current); debounce.current = setTimeout(reload, 1500); }, [reload]);
  useRealtime('overview-' + companyId, [['shifts', `company_id=eq.${companyId}`], ['notifications', `company_id=eq.${companyId}`],
    ['correction_requests', `company_id=eq.${companyId}`]], refresh, !!companyId);

  const s = data?.stats;
  const active = team.members.filter((m) => m.shift && m.shift.status !== 'closed');
  const pendingReview = (s?.pending_corrections ?? 0) + (s?.pending_events ?? 0);
  const kpis: { label: string; value: string | number; onPress?: () => void; tone?: string }[] = [
    { label: t('dash.working'), value: s?.working ?? '—', onPress: () => router.push('/map'), tone: theme.success },
    { label: t('dash.on_break'), value: s?.on_break ?? '—', tone: theme.warning },
    { label: t('dash.off_clock'), value: s ? Math.max(0, s.total_employees - s.working - s.on_break - s.traveling) : '—' },
    { label: t('dash.late'), value: s?.late ?? '—', tone: s?.late ? theme.danger : undefined },
    { label: t('dash.hours_today'), value: s ? formatHours(s.hours_today) : '—' },
    { label: t('dash.hours_week'), value: data ? formatHours(data.week.hours) : '—', onPress: () => router.push('/reports') },
    { label: t('dash.overtime_week'), value: data ? formatHours(data.week.ot) : '—', tone: data?.week.ot ? theme.orange : undefined },
    ...(can('payroll.view') ? [{ label: t('dash.labor_cost_week'), value: data ? formatUSD(data.week.cost) : '—', onPress: () => router.push('/reports') }] : []),
    { label: t('dash.active_sites'), value: s ? `${s.sites_in_use}/${s.active_sites}` : '—', onPress: () => router.push('/sites') },
  ];

  return (
    <Screen refreshing={loading} onRefresh={() => { reload(); team.reload(); }}>
      <View style={{ gap: 4, marginBottom: spacing(2) }}>
        <Text style={{ fontSize: 28, fontWeight: '800', color: theme.text, letterSpacing: -0.6 }}>{t('nav.overview')}</Text>
        <Body muted>{t('dash.hello', { name: profile?.full_name.split(' ')[0] ?? '' })} · {company?.branding?.display_name || company?.trade_name}</Body>
      </View>

      {company?.status === 'suspended' && <Banner tone="danger" text={t('dash.suspended')} />}
      {company?.status === 'trial' && company.trial_ends_at && (
        <Banner tone="info" text={t('dash.trial_until', { d: formatDateTime(company.trial_ends_at, lang, tz) })} />
      )}

      {/* key numbers: one quiet grid, no colored boxes */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', borderWidth: 1, borderColor: theme.border, borderRadius: radius.lg, backgroundColor: theme.card, overflow: 'hidden' }}>
        {kpis.map((k, i) => (
          <Pressable key={k.label} onPress={k.onPress} disabled={!k.onPress} style={({ pressed }) => ({
            flexBasis: wide ? '20%' : '50%', flexGrow: 1, padding: spacing(4), gap: 4, opacity: pressed ? 0.6 : 1,
            borderColor: theme.border, borderRightWidth: 1, borderBottomWidth: 1, marginRight: -1, marginBottom: -1,
          })}>
            <Text style={{ fontSize: 12, color: theme.textMuted, fontWeight: '600' }}>{k.label}</Text>
            <Text style={{ fontSize: 24, fontWeight: '800', color: k.tone ?? theme.text, fontVariant: ['tabular-nums'] }}>{k.value}</Text>
          </Pressable>
        ))}
      </View>

      {pendingReview > 0 && can('timesheets.approve') && (
        <Card onPress={() => router.push('/timesheets')} style={{ borderColor: theme.orange }}>
          <ListItem icon="alert-circle-outline" title={t('dash.pending_review')}
            subtitle={t('dash.pending_review_sub', { c: s?.pending_corrections ?? 0, e: s?.pending_events ?? 0 })} />
        </Card>
      )}

      <View style={{ flexDirection: wide ? 'row' : 'column', gap: spacing(3) }}>
        {can('map.view') && (
          <FadeIn style={{ flex: 3 }}>
            <Card style={{ padding: 0, overflow: 'hidden' }}>
              <Row style={{ justifyContent: 'space-between', padding: spacing(4), paddingBottom: spacing(2) }}>
                <Label>{t('nav.live_map')}</Label>
                <Text style={{ color: theme.primaryText, fontWeight: '700' }} onPress={() => router.push('/map')}>{t('common.open')}</Text>
              </Row>
              <View style={{ paddingHorizontal: spacing(4), paddingBottom: spacing(2) }}><MapLegend /></View>
              <LiveMap members={team.members} sites={team.sites} height={wide ? 360 : 260}
                onSelect={(m) => m.shift && router.push(`/shift/${m.shift.id}`)} />
            </Card>
          </FadeIn>
        )}
        <Card style={{ flex: 2 }}>
          <Label>{t('dash.on_the_clock')} ({active.length})</Label>
          {active.length === 0 && <Empty icon="moon-outline" text={t('dash.nobody')} />}
          {active.map((m) => (
            <ListItem key={m.profile.id}
              left={<Avatar path={m.profile.avatar_path} name={m.profile.full_name} size={38} ring={memberColor(theme, m)} />}
              title={m.profile.full_name}
              subtitle={`${team.sites.find((x) => x.id === m.shift!.current_site_id)?.name ?? t('status.traveling')} · ${formatMinutes((Date.now() - new Date(m.shift!.clock_in_at).getTime()) / 60000)}`}
              right={<StatusPill status={m.stale ? 'unknown' : m.shift!.status} outside={m.state === 'outside'}
                label={m.stale ? t('legend.unknown') : m.state === 'outside' ? t('legend.outside') : t(`status.${m.shift!.status}`)} />}
              onPress={() => router.push(`/shift/${m.shift!.id}`)} />
          ))}
        </Card>
      </View>

      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <Label>{t('dash.recent_activity')}</Label>
          <Text style={{ color: theme.primaryText, fontWeight: '700' }} onPress={() => router.push('/notifications')}>{t('common.see_all')}</Text>
        </Row>
        {!data?.alerts.length && <Empty icon="notifications-off-outline" text={t('notif.empty')} />}
        {data?.alerts.map((n) => (
          <ListItem key={n.id} icon={n.read_at ? 'ellipse-outline' : 'ellipse'}
            title={notificationTitle(t, n.type, n.title)} subtitle={`${n.body} · ${formatDateTime(n.created_at, lang, tz)}`} />
        ))}
      </Card>
      <Body muted style={{ textAlign: 'center', fontSize: 12 }}>{t('dash.server_time')}: {s ? formatDateTime(s.server_time, lang, tz) : '—'}</Body>
      <Signature />
    </Screen>
  );
}
