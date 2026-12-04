import React, { useState } from 'react';
import { router } from 'expo-router';
import {
  Banner, Body, confirmAsk, Button, Card, Empty, Field, Label, Row, Screen, Segmented, StatusPill,
  Title, errorText, formatDate, formatDateTime, formatTime, supabase, useAuth, useCompanySettings, useI18n, useLoader, useRealtime, spacing,
} from '@statewide/shared';
import type { CorrectionRequest, TimeEvent, WorkSite } from '@statewide/shared';

export default function Corrections() {
  const { t, lang } = useI18n();
  const { tz } = useCompanySettings();
  const { companyId } = useAuth();
  const [tab, setTab] = useState<'pending' | 'offline' | 'done'>('pending');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  const { data, loading, reload } = useLoader(async () => {
    const [reqs, evs, profs, sites] = await Promise.all([
      supabase.from('correction_requests').select('*').eq('company_id', companyId!).order('created_at', { ascending: false }).limit(200),
      supabase.from('time_events').select('*').eq('company_id', companyId!).eq('validation_status', 'pending').order('event_time'),
      supabase.from('memberships').select('user_id, profile:profiles!memberships_user_id_fkey(full_name)').eq('company_id', companyId!),
      supabase.from('work_sites').select('id,name').eq('company_id', companyId!),
    ]);
    return {
      reqs: (reqs.data ?? []) as CorrectionRequest[], events: (evs.data ?? []) as TimeEvent[],
      names: new Map(((profs.data ?? []) as any[]).map((p) => [p.user_id as string, (p.profile?.full_name ?? '—') as string])),
      sites: new Map(((sites.data ?? []) as Pick<WorkSite, 'id' | 'name'>[]).map((s) => [s.id, s.name])),
    };
  }, [companyId]);
  useRealtime('corr-' + companyId, [['correction_requests', `company_id=eq.${companyId}`], ['time_events', `company_id=eq.${companyId}`]], reload, !!companyId);

  const review = async (r: CorrectionRequest, approve: boolean) => {
    setMsg(null);
    const { data: res, error } = await supabase.rpc('review_correction', { p_id: r.id, p_approve: approve, p_note: notes[r.id] || null });
    if (error || !res?.ok) setMsg({ tone: 'danger', text: errorText(t, error?.message ?? res?.error) });
    else { setMsg({ tone: 'success', text: approve ? t('corrections.approved') : t('corrections.rejected') }); reload(); }
  };

  const validate = async (e: TimeEvent, valid: boolean) => {
    const { data: res, error } = await supabase.rpc('validate_event', { p_event_id: e.id, p_valid: valid });
    if (error || !res?.ok) setMsg({ tone: 'danger', text: errorText(t, error?.message ?? res?.error) });
    else reload();
  };

  const pending = data?.reqs.filter((r) => r.status === 'pending') ?? [];
  const done = data?.reqs.filter((r) => r.status !== 'pending') ?? [];

  return (
    <Screen refreshing={loading} onRefresh={reload}>
      <Title sub={t('timesheets.subtitle')}>{t('nav.timesheets')}</Title>
      <Segmented value={tab} onChange={setTab} options={[
        { value: 'pending', label: `${t('corrections.pending')} (${pending.length})` },
        { value: 'offline', label: `${t('corrections.offline')} (${data?.events.length ?? 0})` },
        { value: 'done', label: t('corrections.history') },
      ]} />
      {msg && <Banner tone={msg.tone} text={msg.text} />}
      <Body muted style={{ fontSize: 12 }}>{t('corrections.audit_note')}</Body>

      {tab === 'pending' && (pending.length === 0 ? <Empty icon="checkmark-done-outline" text={t('corrections.none')} /> : pending.map((r) => (
        <Card key={r.id} style={{ gap: spacing(2) }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Body bold>{data?.names.get(r.employee_id) ?? '—'}</Body>
            <Body muted>{formatDate(r.work_date, lang, tz, true)}</Body>
          </Row>
          <Body>
            {r.event_type ? `${t(`event.${r.event_type}`)} → ${formatDateTime(r.requested_time, lang, tz)}`
              : `${t('requests.full_shift')}: ${formatDateTime(r.requested_start, lang, tz)} – ${formatTime(r.requested_end, lang, tz)}${r.site_id ? ' · ' + (data?.sites.get(r.site_id) ?? '') : ''}`}
          </Body>
          <Body muted>{t('requests.reason')}: {r.reason}</Body>
          {r.notes ? <Body muted>{t('requests.notes')}: {r.notes}</Body> : null}
          {r.shift_id ? <Body style={{ color: '#3B82F6', fontWeight: '700' }} onPress={() => router.push(`/shift/${r.shift_id}`)}>{t('corrections.open_shift')}</Body> : null}
          <Field placeholder={t('corrections.note_placeholder')} value={notes[r.id] ?? ''} onChangeText={(v) => setNotes((n) => ({ ...n, [r.id]: v }))} />
          <Row gap={2}>
            <Button style={{ flex: 1 }} title={t('common.approve')} icon="checkmark" variant="success" onPress={() => review(r, true)} />
            <Button style={{ flex: 1 }} title={t('common.reject')} icon="close" variant="danger"
              onPress={async () => {
                if (await confirmAsk({ title: t('common.reject'), message: t('corrections.reject_confirm'), confirmText: t('common.reject'), cancelText: t('common.cancel'), destructive: true })) review(r, false);
              }} />
          </Row>
        </Card>
      )))}

      {tab === 'offline' && ((data?.events.length ?? 0) === 0 ? <Empty icon="cloud-done-outline" text={t('corrections.no_offline')} /> : data!.events.map((e) => (
        <Card key={e.id} style={{ gap: 6 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Body bold>{data!.names.get(e.employee_id) ?? '—'}</Body>
            <StatusPill status="break" label={t('badge.pending')} />
          </Row>
          <Body>{t(`event.${e.type}`)} · {formatDateTime(e.event_time, lang, tz)}</Body>
          <Body muted>
            {t('corrections.received')}: {formatDateTime(e.server_received_at, lang, tz)}
            {e.site_id ? ` · ${data!.sites.get(e.site_id) ?? ''}` : ''}
            {e.distance_m != null ? ` · ${Math.round(e.distance_m)} m` : ''}
          </Body>
          <Row gap={2}>
            <Button style={{ flex: 1 }} title={t('corrections.validate')} variant="success" onPress={() => validate(e, true)} />
            <Button style={{ flex: 1 }} title={t('common.reject')} variant="danger" onPress={() => validate(e, false)} />
            <Button title="" icon="open-outline" variant="secondary" onPress={() => router.push(`/shift/${e.shift_id}`)} />
          </Row>
        </Card>
      )))}

      {tab === 'done' && (done.length === 0 ? <Empty text={t('corrections.none')} /> : done.map((r) => (
        <Card key={r.id} style={{ gap: 4 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Body bold>{data?.names.get(r.employee_id) ?? '—'}</Body>
            <StatusPill status={r.status === 'approved' ? 'working' : 'closed'} label={t(`requests.status_${r.status}`)} />
          </Row>
          <Body muted>{formatDate(r.work_date, lang, tz)} · {r.event_type ? t(`event.${r.event_type}`) : t('requests.full_shift')}</Body>
          <Body muted>{r.reason}</Body>
          {r.review_note ? <Body muted>💬 {r.review_note}</Body> : null}
          <Label>{t('corrections.reviewed_at', { d: formatDateTime(r.reviewed_at, lang, tz) })}</Label>
        </Card>
      )))}
    </Screen>
  );
}
