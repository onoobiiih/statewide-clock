import React, { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { router } from 'expo-router';
import {
  Body, Button, Card, Empty, EventTimeline, FadeIn, Label, Row, Screen, Segmented, Sheet, StatusPill, Title,
  addDays, formatDate, formatMinutes, formatTime, localDate, shiftIntervals, summarize, supabase, useAuth,
  useCompanySettings, useI18n, useLoader, useTheme, spacing,
} from '@statewide/shared';
import type { Shift, TimeEvent, WorkSite } from '@statewide/shared';

type ShiftWithEvents = Shift & { time_events: TimeEvent[] };

export default function History() {
  const { t, lang } = useI18n();
  const { theme } = useTheme();
  const { profile, companyId } = useAuth();
  const { settings, tz } = useCompanySettings();
  const [days, setDays] = useState<'7' | '30' | '90'>('30');
  const [open, setOpen] = useState<ShiftWithEvents | null>(null);

  const { data, loading, reload } = useLoader(async () => {
    const from = addDays(localDate(new Date(), tz), -Number(days));
    const [s, sites] = await Promise.all([
      supabase.from('shifts').select('*, time_events!time_events_shift_id_fkey(*)').eq('employee_id', profile!.id).eq('company_id', companyId!)
        .gte('clock_in_at', from).order('clock_in_at', { ascending: false }),
      supabase.from('work_sites').select('id,name').eq('company_id', companyId!),
    ]);
    return { shifts: (s.data ?? []) as ShiftWithEvents[], sites: (sites.data ?? []) as Pick<WorkSite, 'id' | 'name'>[] };
  }, [days, profile?.id, companyId, tz]);

  const siteName = useMemo(() => {
    const m = new Map((data?.sites ?? []).map((s) => [s.id, s.name]));
    return (id: string | null) => (id ? m.get(id) ?? '—' : '—');
  }, [data]);

  const pb = settings?.paid_break_max_minutes ?? 20;
  const tp = settings?.travel_pay_mode !== 'unpaid';
  const rows = (data?.shifts ?? []).map((s) => ({ s, sum: summarize(shiftIntervals(s.time_events, s.status !== 'closed'), pb, tp) }));
  const total = rows.reduce((a, r) => a + r.sum.paid, 0);

  return (
    <Screen refreshing={loading} onRefresh={reload}>
      <Title sub={t('history.subtitle')}>{t('tab.history')}</Title>
      <Segmented value={days} onChange={setDays} options={[
        { value: '7', label: t('history.days', { n: 7 }) },
        { value: '30', label: t('history.days', { n: 30 }) },
        { value: '90', label: t('history.days', { n: 90 }) },
      ]} />
      <Card>
        <Label>{t('history.total')}</Label>
        <Text style={{ fontSize: 28, fontWeight: '800', color: theme.text }}>{formatMinutes(total)}</Text>
        <Body muted>{t('history.shifts_count', { n: rows.length })}</Body>
      </Card>
      {!loading && rows.length === 0 && <Empty icon="calendar-outline" text={t('history.empty')} />}
      {rows.map(({ s, sum }, i) => (
        <FadeIn key={s.id} delay={Math.min(i, 10) * 30}>
          <Card onPress={() => setOpen(s)} style={{ gap: 6 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Body bold>{formatDate(s.clock_in_at, lang, tz, true)}</Body>
              <Text style={{ fontWeight: '800', fontSize: 16, color: theme.text }}>{formatMinutes(sum.paid)}</Text>
            </Row>
            <Body muted>
              {formatTime(s.clock_in_at, lang, tz)} – {s.clock_out_at ? formatTime(s.clock_out_at, lang, tz) : t('history.open')}
              {sum.breakPaid + sum.breakUnpaid > 0 ? ` · ${t('history.break')} ${formatMinutes(sum.breakPaid + sum.breakUnpaid)}` : ''}
              {sum.travel > 0 ? ` · ${t('history.travel')} ${formatMinutes(sum.travel)}` : ''}
            </Body>
            <Row gap={2} style={{ flexWrap: 'wrap' }}>
              {s.status !== 'closed' && <StatusPill status={s.status} label={t(('status.' + s.status) as any)} />}
              {s.has_pending && <StatusPill status="unknown" label={t('badge.pending')} />}
              {s.time_events.some((e) => e.source === 'correction' || e.source === 'manual_admin') && <StatusPill status="traveling" label={t('badge.corrected')} />}
            </Row>
          </Card>
        </FadeIn>
      ))}

      <Sheet visible={!!open} onClose={() => setOpen(null)} title={open ? formatDate(open.clock_in_at, lang, tz, true) : ''}>
        {open && (
          <View style={{ gap: spacing(3) }}>
            <EventTimeline events={open.time_events} siteName={siteName} tz={tz} />
            <Body muted style={{ fontSize: 12 }}>{t('history.readonly')}</Body>
            <Button title={t('requests.new')} icon="create-outline" variant="secondary" onPress={() => {
              const s = open; setOpen(null);
              router.push({ pathname: '/requests', params: { shift_id: s.id, date: localDate(new Date(s.clock_in_at), tz) } });
            }} />
          </View>
        )}
      </Sheet>
    </Screen>
  );
}
