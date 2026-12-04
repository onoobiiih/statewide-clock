import React, { useEffect, useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import {
  Banner, Body, Button, Card, Chip, DateTimeField, Empty, Field, Label, Row, Screen, Sheet, StatusPill, Title,
  errorText, formatDate, formatDateTime, localDate, supabase, useAuth, useCompanySettings, useI18n, useLoader, useRealtime,
} from '@statewide/shared';
import type { CorrectionRequest, EventType, WorkSite } from '@statewide/shared';

type Kind = EventType | 'full_shift';
const KINDS: Kind[] = ['clock_in', 'start_break', 'end_break', 'clock_out', 'full_shift'];

export default function Requests() {
  const { t, lang } = useI18n();
  const { profile, companyId } = useAuth();
  const { tz } = useCompanySettings();
  const params = useLocalSearchParams<{ shift_id?: string; date?: string }>();
  const [open, setOpen] = useState(false);

  const { data, loading, reload } = useLoader(async () => {
    const [r, s] = await Promise.all([
      supabase.from('correction_requests').select('*').eq('employee_id', profile!.id).eq('company_id', companyId!).order('created_at', { ascending: false }).limit(100),
      supabase.from('work_sites').select('*').eq('company_id', companyId!).is('deleted_at', null).order('name'),
    ]);
    return { reqs: (r.data ?? []) as CorrectionRequest[], sites: (s.data ?? []) as WorkSite[] };
  }, [profile?.id, companyId]);

  useRealtime('myreqs', [['correction_requests', `employee_id=eq.${profile?.id}`]], reload, !!profile);
  useEffect(() => { if (params.shift_id || params.date) setOpen(true); }, [params.shift_id, params.date]);

  return (
    <Screen refreshing={loading} onRefresh={reload}>
      <Title sub={t('requests.subtitle')}>{t('tab.requests')}</Title>
      <Button title={t('requests.new')} icon="add" onPress={() => setOpen(true)} />
      {!loading && !data?.reqs.length && <Empty icon="checkmark-done-outline" text={t('requests.empty')} />}
      {data?.reqs.map((r) => (
        <Card key={r.id} style={{ gap: 6 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Body bold>{formatDate(r.work_date, lang, tz, true)}</Body>
            <StatusPill status={r.status === 'approved' ? 'working' : r.status === 'rejected' ? 'closed' : 'break'} label={t(('requests.status_' + r.status) as any)} />
          </Row>
          <Body>
            {r.event_type ? `${t(('event.' + r.event_type) as any)} → ${formatDateTime(r.requested_time, lang, tz)}`
              : `${t('requests.full_shift')}: ${formatDateTime(r.requested_start, lang, tz)} – ${formatDateTime(r.requested_end, lang, tz)}`}
          </Body>
          <Body muted>{r.reason}</Body>
          {r.review_note ? <Body muted>💬 {r.review_note}</Body> : null}
        </Card>
      ))}
      <NewRequest visible={open} onClose={() => setOpen(false)} onSaved={() => { setOpen(false); reload(); }}
        sites={data?.sites ?? []} shiftId={params.shift_id} date={params.date} tz={tz} />
    </Screen>
  );
}

function NewRequest({ visible, onClose, onSaved, sites, shiftId, date, tz }: {
  visible: boolean; onClose: () => void; onSaved: () => void; sites: WorkSite[]; shiftId?: string; date?: string; tz: string;
}) {
  const { t } = useI18n();
  const { profile, companyId } = useAuth();
  const base = date ? new Date(date + 'T12:00:00') : new Date();
  const [kind, setKind] = useState<Kind>('clock_out');
  const [time, setTime] = useState<Date>(base);
  const [start, setStart] = useState<Date>(new Date(base.setHours(7, 0, 0, 0)));
  const [end, setEnd] = useState<Date>(new Date(new Date(base).setHours(16, 0, 0, 0)));
  const [siteId, setSiteId] = useState<string | null>(sites[0]?.id ?? null);
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setErr(null);
    if (reason.trim().length < 3) { setErr(t('requests.reason_required')); return; }
    const now = new Date();
    if ((kind === 'full_shift' ? end : time) > now) { setErr(t('requests.future')); return; }
    if (kind === 'full_shift' && end <= start) { setErr(t('requests.end_after_start')); return; }
    setBusy(true);
    const ref = kind === 'full_shift' ? start : time;
    const { error } = await supabase.from('correction_requests').insert({
      company_id: companyId,
      employee_id: profile!.id,
      shift_id: kind === 'full_shift' ? null : shiftId ?? null,
      work_date: localDate(ref, tz),
      event_type: kind === 'full_shift' ? null : kind,
      requested_time: kind === 'full_shift' ? null : time.toISOString(),
      requested_start: kind === 'full_shift' ? start.toISOString() : null,
      requested_end: kind === 'full_shift' ? end.toISOString() : null,
      site_id: kind === 'full_shift' ? siteId : null,
      reason: reason.trim(), notes: notes.trim() || null,
    });
    setBusy(false);
    if (error) setErr(errorText(t, error.message));
    else { setReason(''); setNotes(''); onSaved(); }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title={t('requests.new')}>
      <Label>{t('requests.what')}</Label>
      <Row gap={2} style={{ flexWrap: 'wrap' }}>
        {KINDS.map((k) => <Chip key={k} label={k === 'full_shift' ? t('requests.full_shift') : t(('event.' + k) as any)} selected={kind === k} onPress={() => setKind(k)} />)}
      </Row>
      {kind === 'full_shift' ? (
        <>
          <DateTimeField label={t('requests.start')} value={start} onChange={setStart} maximumDate={new Date()} />
          <DateTimeField label={t('requests.end')} value={end} onChange={setEnd} maximumDate={new Date()} />
          <Label>{t('home.job_site')}</Label>
          <Row gap={2} style={{ flexWrap: 'wrap' }}>
            {sites.map((s) => <Chip key={s.id} label={s.name} selected={siteId === s.id} onPress={() => setSiteId(s.id)} />)}
          </Row>
        </>
      ) : (
        <DateTimeField label={t('requests.correct_time')} value={time} onChange={setTime} maximumDate={new Date()} />
      )}
      <Field label={t('requests.reason')} value={reason} onChangeText={setReason} maxLength={500} />
      <Field label={t('requests.notes')} value={notes} onChangeText={setNotes} multiline maxLength={1000} />
      {err ? <Banner tone="danger" text={err} /> : null}
      <Button title={t('requests.send')} icon="send" loading={busy} onPress={save} />
    </Sheet>
  );
}
