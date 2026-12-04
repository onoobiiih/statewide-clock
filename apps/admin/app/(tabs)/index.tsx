import React, { useCallback, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { router } from 'expo-router';
import {
  Avatar, Body, Card, Empty, FadeIn, Label, ListItem, Logo, Row, Screen, StatTile, StatusPill,
  computePayroll, formatDateTime, formatHours, formatMinutes, localDate, notificationTitle, supabase,
  useI18n, useLoader, useRealtime, useTheme, weekStart, statusColor, spacing,
} from '@statewide/shared';
import type { AppNotification, DailyHoursRow, DashboardStats } from '@statewide/shared';
import { useLiveTeam } from '../../src/useLiveTeam';
import { LiveMap, MapLegend, memberColor } from '../../src/LiveMap';

export default function Dashboard() {
  const { t, lang } = useI18n();
  const { theme } = useTheme();
  const team = useLiveTeam();
  const { tz, settings } = team;
  const debounce = useRef<any>(null);

  const { data, reload, loading } = useLoader(async () => {
    const today = localDate(new Date(), tz);
    const wk = weekStart(today, settings?.week_start_dow ?? 0);
    const [stats, alerts, hours] = await Promise.all([
      supabase.rpc('dashboard_stats'),
      supabase.from('notifications').select('*').is('recipient_id', null).order('created_at', { ascending: false }).limit(6),
      supabase.rpc('hours_daily', { p_from: wk, p_to: today }),
    ]);
    let weekOt = 0;
    if (settings && hours.data) {
      weekOt = computePayroll(hours.data as DailyHoursRow[], team.employees.map((e) => ({ id: e.id, full_name: e.full_name, hourly_rate: e.hourly_rate })), settings).totals.overtime_h;
    }
    return { stats: stats.data as DashboardStats | null, alerts: (alerts.data ?? []) as AppNotification[], weekOt };
  }, [tz, settings?.week_start_dow, team.employees.length]);

  const refresh = useCallback(() => { clearTimeout(debounce.current); debounce.current = setTimeout(reload, 1500); }, [reload]);
  useRealtime('dash', [['shifts'], ['notifications'], ['correction_requests']], refresh);

  const s = data?.stats;
  const active = team.members.filter((m) => m.shift && m.shift.status !== 'closed');

  return (
    <Screen refreshing={loading} onRefresh={() => { reload(); team.reload(); }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Logo size={34} subtitle={t('app.admin')} />
      </Row>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing(3) }}>
        <StatTile icon="people" label={t('dash.total')} value={s?.total_employees ?? '—'} color="#6366F1" onPress={() => router.push('/employees')} />
        <StatTile icon="hammer" label={t('dash.working')} value={s?.working ?? '—'} color={statusColor(theme, 'working')} onPress={() => router.push('/map')} />
        <StatTile icon="cafe" label={t('dash.on_break')} value={s?.on_break ?? '—'} color={statusColor(theme, 'break')} />
        <StatTile icon="time-outline" label={t('dash.not_clocked')} value={s?.not_clocked_in ?? '—'} color={theme.neutral} />
        <StatTile icon="alarm" label={t('dash.late')} value={s?.late ?? '—'} color={theme.danger} />
        <StatTile icon="walk" label={t('dash.outside')} value={s?.outside_area ?? '—'} color={theme.orange} onPress={() => router.push('/map')} />
        <StatTile icon="stopwatch" label={t('dash.hours_today')} value={s ? formatHours(s.hours_today) : '—'} color="#0EA5E9" onPress={() => router.push('/reports')} />
        <StatTile icon="trending-up" label={t('dash.overtime_week')} value={data ? formatHours(data.weekOt) : '—'} color="#F43F5E" onPress={() => router.push('/reports')} />
        <StatTile icon="business" label={t('dash.active_sites')} value={s ? `${s.sites_in_use}/${s.active_sites}` : '—'} color={theme.primary} onPress={() => router.push('/sites')} />
        <StatTile icon="notifications" label={t('dash.alerts')} value={s?.unread_alerts ?? '—'} color="#8B5CF6" onPress={() => router.push('/notifications')} />
      </View>

      {(s?.pending_corrections ?? 0) + (s?.pending_events ?? 0) > 0 && (
        <Card onPress={() => router.push('/corrections')} style={{ borderColor: theme.orange }}>
          <ListItem icon="alert-circle" title={t('dash.pending_review')}
            subtitle={t('dash.pending_review_sub', { c: s?.pending_corrections ?? 0, e: s?.pending_events ?? 0 })} />
        </Card>
      )}

      <FadeIn>
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          <View style={{ padding: spacing(4), paddingBottom: spacing(2), gap: 8 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Label>{t('dash.live_map')}</Label>
              <Text style={{ color: theme.primary, fontWeight: '700' }} onPress={() => router.push('/map')}>{t('common.open')}</Text>
            </Row>
            <MapLegend />
          </View>
          <LiveMap members={team.members} sites={team.sites} height={260} onSelect={(m) => m.shift && router.push(`/shift/${m.shift.id}`)} />
        </Card>
      </FadeIn>

      <Card>
        <Label>{t('dash.on_the_clock')} ({active.length})</Label>
        {active.length === 0 && <Empty icon="moon-outline" text={t('dash.nobody')} />}
        {active.map((m) => (
          <ListItem key={m.profile.id}
            left={<Avatar path={m.profile.avatar_path} name={m.profile.full_name} size={40} ring={memberColor(theme, m)} />}
            title={m.profile.full_name}
            subtitle={`${team.sites.find((x) => x.id === m.shift!.current_site_id)?.name ?? t('status.traveling')} · ${formatMinutes((Date.now() - new Date(m.shift!.clock_in_at).getTime()) / 60000)}`}
            right={<StatusPill status={m.stale ? 'unknown' : m.shift!.status} outside={m.state === 'outside'}
              label={m.stale ? t('legend.unknown') : m.state === 'outside' ? t('legend.outside') : t(`status.${m.shift!.status}`)} />}
            onPress={() => router.push(`/shift/${m.shift!.id}`)} />
        ))}
      </Card>

      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <Label>{t('dash.recent_alerts')}</Label>
          <Text style={{ color: theme.primary, fontWeight: '700' }} onPress={() => router.push('/notifications')}>{t('common.see_all')}</Text>
        </Row>
        {!data?.alerts.length && <Empty icon="notifications-off-outline" text={t('notif.empty')} />}
        {data?.alerts.map((n) => (
          <ListItem key={n.id} icon={n.read_at ? 'notifications-outline' : 'notifications'}
            title={notificationTitle(t, n.type, n.title)} subtitle={`${n.body} · ${formatDateTime(n.created_at, lang, tz)}`} />
        ))}
      </Card>
      <Body muted style={{ textAlign: 'center', fontSize: 12 }}>{t('dash.server_time')}: {s ? formatDateTime(s.server_time, lang, tz) : '—'}</Body>
    </Screen>
  );
}
