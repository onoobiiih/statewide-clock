import React, { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import {
  Avatar, Banner, confirmAsk, Body, Button, Card, DateTimeField, EventTimeline, Field, Label, Row, Screen, Sheet, StatusPill,
  errorText, formatDate, formatMinutes, formatTime, shiftIntervals, summarize, supabase, useCompanySettings,
  useI18n, useLoader, useRealtime, useTheme, spacing,
} from '@statewide/shared';
import type { LocationPing, Membership, Profile, Shift, TimeEvent, WorkSite } from '@statewide/shared';
import { LiveMap } from '../../src/LiveMap';

export default function ShiftDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, lang } = useI18n();
  const { theme } = useTheme();
  const { settings, tz } = useCompanySettings();
  const [closeOpen, setCloseOpen] = useState(false);

  const { data, reload } = useLoader(async () => {
    const { data: shift } = await supabase.from('shifts').select('*').eq('id', id).single();
    const [p, ev, pings, sites, mem] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', shift!.employee_id).single(),
      supabase.from('time_events').select('*').eq('shift_id', id).order('event_time'),
      supabase.from('location_pings').select('*').eq('shift_id', id).order('recorded_at').limit(5000),
      supabase.from('work_sites').select('*').eq('company_id', shift!.company_id),
      supabase.from('memberships').select('*').eq('company_id', shift!.company_id).eq('user_id', shift!.employee_id).single(),
    ]);
    return {
      shift: shift as Shift, profile: p.data as Profile, events: (ev.data ?? []) as TimeEvent[],
      pings: (pings.data ?? []) as LocationPing[], sites: (sites.data ?? []) as WorkSite[], membership: mem.data as Membership,
    };
  }, [id]);

  useRealtime('shift-' + id, [['location_pings', `shift_id=eq.${id}`], ['time_events', `shift_id=eq.${id}`], ['shifts', `id=eq.${id}`]], reload);

  const siteName = useMemo(() => {
    const m = new Map((data?.sites ?? []).map((s) => [s.id, s.name]));
    return (sid: string | null) => (sid ? m.get(sid) ?? '—' : '—');
  }, [data?.sites]);

  if (!data) return <Screen><Body muted>{t('common.loading')}</Body></Screen>;
  const { shift, profile, events, pings, sites, membership } = data;
  const open = shift.status !== 'closed';
  const sum = summarize(shiftIntervals(events, open), settings?.paid_break_max_minutes ?? 20, settings?.travel_pay_mode !== 'unpaid');
  const usedSites = sites.filter((s) => events.some((e) => e.site_id === s.id || e.target_site_id === s.id));
  const trail = pings.map((p) => ({ latitude: p.latitude, longitude: p.longitude }));
  const outsideCount = pings.filter((p) => p.inside_area === false).length;
  const pending = events.filter((e) => e.validation_status === 'pending');
  const member = { profile, membership, shift, state: (shift.outside_area ? 'outside' : shift.status) as any, stale: false };

  return (
    <Screen edges={['bottom']}>
      <Stack.Screen options={{ title: formatDate(shift.clock_in_at, lang, tz) }} />
      <Row gap={3}>
        <Avatar path={profile.avatar_path} name={profile.full_name} size={52} />
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 18, fontWeight: '800', color: theme.text }}>{profile.full_name}</Text>
          <StatusPill status={shift.status} outside={shift.outside_area} label={shift.outside_area ? t('legend.outside') : t(`status.${shift.status}`)} />
        </View>
      </Row>

      <Card style={{ padding: 0, overflow: 'hidden' }}>
        <LiveMap members={open ? [member] : []} sites={usedSites} trail={trail} height={300} />
        <View style={{ padding: spacing(3) }}>
          <Body muted>{t('shift.points', { n: pings.length, out: outsideCount })}</Body>
          {!open && <Body muted>{t('shift.tracking_ended')}</Body>}
        </View>
      </Card>

      <Card style={{ gap: 6 }}>
        <Label>{t('shift.summary')}</Label>
        <Row style={{ justifyContent: 'space-between' }}><Body>{t('shift.in_out')}</Body>
          <Body bold>{formatTime(shift.clock_in_at, lang, tz)} – {shift.clock_out_at ? formatTime(shift.clock_out_at, lang, tz) : t('history.open')}</Body></Row>
        <Row style={{ justifyContent: 'space-between' }}><Body>{t('shift.worked')}</Body><Body bold>{formatMinutes(sum.work)}</Body></Row>
        <Row style={{ justifyContent: 'space-between' }}><Body>{t('shift.breaks')}</Body><Body bold>{formatMinutes(sum.breakPaid)} / {formatMinutes(sum.breakUnpaid)}</Body></Row>
        <Row style={{ justifyContent: 'space-between' }}><Body>{t('history.travel')}</Body><Body bold>{formatMinutes(sum.travel)}</Body></Row>
        <Row style={{ justifyContent: 'space-between' }}><Body bold>{t('shift.paid_total')}</Body><Body bold>{formatMinutes(sum.paid)}</Body></Row>
      </Card>

      {pending.length > 0 && (
        <Card style={{ gap: 8, borderColor: theme.orange }}>
          <Banner tone="warning" text={t('shift.pending_offline', { n: pending.length })} />
          {pending.map((e) => (
            <Row key={e.id} style={{ justifyContent: 'space-between' }}>
              <Body style={{ flex: 1 }}>{t(`event.${e.type}`)} · {formatTime(e.event_time, lang, tz)}</Body>
              <Button title="✓" variant="success" onPress={async () => { await supabase.rpc('validate_event', { p_event_id: e.id, p_valid: true }); reload(); }} />
              <Button title="✕" variant="danger" onPress={async () => {
                if (await confirmAsk({ title: t('shift.reject_title'), message: t('shift.reject_body'), confirmText: t('common.reject'), cancelText: t('common.cancel'), destructive: true })) {
                  await supabase.rpc('validate_event', { p_event_id: e.id, p_valid: false }); reload();
                }
              }} />
            </Row>
          ))}
        </Card>
      )}

      <Card>
        <Label>{t('shift.timeline')}</Label>
        <View style={{ height: 10 }} />
        <EventTimeline events={events} siteName={siteName} tz={tz} />
      </Card>

      {open && <Button title={t('shift.close')} icon="stop-circle-outline" variant="danger" onPress={() => setCloseOpen(true)} />}
      <CloseShift visible={closeOpen} onClose={() => setCloseOpen(false)} shift={shift} onDone={() => { setCloseOpen(false); reload(); }} />
    </Screen>
  );
}

function CloseShift({ visible, onClose, shift, onDone }: { visible: boolean; onClose: () => void; shift: Shift; onDone: () => void }) {
  const { t } = useI18n();
  const [time, setTime] = useState(new Date());
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Sheet visible={visible} onClose={onClose} title={t('shift.close')}>
      <Body muted>{t('shift.close_hint')}</Body>
      <DateTimeField label={t('shift.close_time')} value={time} onChange={setTime} maximumDate={new Date()} />
      <Field label={t('requests.reason')} value={note} onChangeText={setNote} />
      {err ? <Banner tone="danger" text={err} /> : null}
      <Button title={t('common.confirm')} loading={busy} onPress={async () => {
        setBusy(true);
        const { data, error } = await supabase.rpc('admin_close_shift', { p_shift_id: shift.id, p_time: time.toISOString(), p_note: note });
        setBusy(false);
        if (error || !data?.ok) setErr(errorText(t, error?.message ?? data?.error));
        else onDone();
      }} />
    </Sheet>
  );
}
