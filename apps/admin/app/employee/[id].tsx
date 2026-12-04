import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import {
  Avatar, Banner, confirmAsk, Body, Button, Card, Chip, Field, Label, ListItem, Row, Screen, Sheet, Toggle,
  errorText, formatDate, formatTime, newUuid, supabase, uploadImage, useCompanySettings, useI18n, useLoader, useTheme, spacing,
} from '@statewide/shared';
import type { Profile, Shift, Team, WeekSchedule, WorkSite } from '@statewide/shared';

const DOW = ['0', '1', '2', '3', '4', '5', '6'] as const;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

interface Form {
  full_name: string; username: string; password: string; employee_number: string; phone: string; job_title: string;
  team_id: string | null; hourly_rate: string; schedule: WeekSchedule; avatar_path: string | null; site_ids: string[];
}

const empty: Form = {
  full_name: '', username: '', password: '', employee_number: '', phone: '', job_title: '', team_id: null,
  hourly_rate: '', avatar_path: null, site_ids: [],
  schedule: { '1': { start: '07:00', end: '16:00' }, '2': { start: '07:00', end: '16:00' }, '3': { start: '07:00', end: '16:00' }, '4': { start: '07:00', end: '16:00' }, '5': { start: '07:00', end: '16:00' } },
};

export default function EmployeeEdit() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === 'new';
  const { t, lang } = useI18n();
  const { theme } = useTheme();
  const { tz } = useCompanySettings();
  const [form, setForm] = useState<Form>(empty);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const [newTeam, setNewTeam] = useState('');

  const { data, reload } = useLoader(async () => {
    const [teams, sites, prof, assigns, shifts] = await Promise.all([
      supabase.from('teams').select('*').order('name'),
      supabase.from('work_sites').select('*').is('deleted_at', null).order('name'),
      isNew ? Promise.resolve({ data: null }) : supabase.from('profiles').select('*').eq('id', id).single(),
      isNew ? Promise.resolve({ data: [] }) : supabase.from('site_assignments').select('site_id').eq('employee_id', id),
      isNew ? Promise.resolve({ data: [] }) : supabase.from('shifts').select('*').eq('employee_id', id).order('clock_in_at', { ascending: false }).limit(20),
    ]);
    return {
      teams: (teams.data ?? []) as Team[], sites: (sites.data ?? []) as WorkSite[], profile: prof.data as Profile | null,
      assigned: ((assigns.data ?? []) as { site_id: string }[]).map((a) => a.site_id), shifts: (shifts.data ?? []) as Shift[],
    };
  }, [id]);

  useEffect(() => {
    if (!data?.profile) return;
    const p = data.profile;
    setForm({
      full_name: p.full_name, username: p.username, password: '', employee_number: p.employee_number ?? '', phone: p.phone ?? '',
      job_title: p.job_title ?? '', team_id: p.team_id, hourly_rate: String(p.hourly_rate ?? ''), schedule: p.schedule ?? {},
      avatar_path: p.avatar_path, site_ids: data.assigned,
    });
  }, [data?.profile?.id]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const profile = data?.profile;

  const pickPhoto = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.6, allowsEditing: true, aspect: [1, 1] });
    if (r.canceled || !r.assets[0]) return;
    try {
      const path = `${newUuid()}.jpg`;
      await uploadImage('avatars', path, r.assets[0].uri);
      set('avatar_path', path);
    } catch (e: any) { setErr(e.message); }
  };

  const validate = (): string | null => {
    if (form.full_name.trim().length < 2) return t('employees.err_name');
    if (isNew && !/^[a-z0-9._-]{3,40}$/.test(form.username.trim().toLowerCase())) return t('employees.err_username');
    if (isNew && (form.password.length < 8 || !/[A-Za-z]/.test(form.password) || !/\d/.test(form.password))) return t('error.password_too_weak');
    const rate = Number(form.hourly_rate.replace(',', '.'));
    if (!Number.isFinite(rate) || rate < 0) return t('employees.err_rate');
    for (const d of DOW) {
      const s = form.schedule[d];
      if (s && (!TIME_RE.test(s.start) || !TIME_RE.test(s.end))) return t('employees.err_schedule');
    }
    return null;
  };

  const save = async () => {
    setErr(null); setOk(null);
    const v = validate(); if (v) { setErr(v); return; }
    setBusy(true);
    const fields = {
      full_name: form.full_name.trim(), employee_number: form.employee_number.trim() || null, phone: form.phone.trim() || null,
      job_title: form.job_title.trim() || null, team_id: form.team_id, hourly_rate: Number(form.hourly_rate.replace(',', '.')),
      schedule: form.schedule, avatar_path: form.avatar_path,
    };
    try {
      if (isNew) {
        const { data: r, error } = await supabase.functions.invoke('admin-users', {
          body: { action: 'create', username: form.username.trim().toLowerCase(), password: form.password, ...fields, site_ids: form.site_ids },
        });
        if (error || r?.error) throw new Error(r?.error ?? (await (error as any)?.context?.json?.())?.error ?? error?.message);
        router.replace(`/employee/${r.id}`);
        return;
      }
      const { error } = await supabase.from('profiles').update(fields).eq('id', id);
      if (error) throw error;
      const before = new Set(data?.assigned ?? []);
      const after = new Set(form.site_ids);
      const add = [...after].filter((s) => !before.has(s)).map((site_id) => ({ site_id, employee_id: id }));
      const del = [...before].filter((s) => !after.has(s));
      if (add.length) { const { error: e } = await supabase.from('site_assignments').insert(add); if (e) throw e; }
      if (del.length) { const { error: e } = await supabase.from('site_assignments').delete().eq('employee_id', id).in('site_id', del); if (e) throw e; }
      setOk(t('common.saved'));
      reload();
    } catch (e: any) {
      setErr(errorText(t, e.message));
    } finally { setBusy(false); }
  };

  const callAdmin = async (body: Record<string, unknown>, okMsg: string) => {
    setErr(null); setOk(null);
    const { data: r, error } = await supabase.functions.invoke('admin-users', { body: { ...body, user_id: id } });
    if (error || r?.error) setErr(errorText(t, r?.error ?? (await (error as any)?.context?.json?.().catch(() => null))?.error ?? error?.message));
    else { setOk(okMsg); reload(); }
  };

  const addTeam = async () => {
    if (!newTeam.trim()) return;
    const { data: tm, error } = await supabase.from('teams').insert({ name: newTeam.trim() }).select().single();
    if (error) setErr(error.message); else { set('team_id', tm.id); setNewTeam(''); reload(); }
  };

  return (
    <Screen edges={['bottom']}>
      <Stack.Screen options={{ title: isNew ? t('employees.new') : form.full_name || t('employees.title') }} />
      <Card style={{ alignItems: 'center', gap: 8 }}>
        <Pressable onPress={pickPhoto}><Avatar path={form.avatar_path} name={form.full_name || '?'} size={92} /></Pressable>
        <Text style={{ color: theme.primary, fontWeight: '700' }} onPress={pickPhoto}>{t('employees.photo')}</Text>
      </Card>

      <Card style={{ gap: spacing(3) }}>
        <Field label={t('employees.full_name')} value={form.full_name} onChangeText={(v) => set('full_name', v)} />
        <Row gap={2}>
          <Field style={{ flex: 1 }} label={t('employees.number')} value={form.employee_number} onChangeText={(v) => set('employee_number', v)} />
          <Field style={{ flex: 1 }} label={t('employees.rate')} value={form.hourly_rate} onChangeText={(v) => set('hourly_rate', v)} keyboardType="decimal-pad" placeholder="25.00" />
        </Row>
        <Field label={t('employees.phone')} value={form.phone} onChangeText={(v) => set('phone', v)} keyboardType="phone-pad" />
        <Field label={t('employees.job_title')} value={form.job_title} onChangeText={(v) => set('job_title', v)} />
        <Label>{t('employees.team')}</Label>
        <Row gap={2} style={{ flexWrap: 'wrap' }}>
          <Chip label={t('common.none')} selected={!form.team_id} onPress={() => set('team_id', null)} />
          {data?.teams.map((tm) => <Chip key={tm.id} label={tm.name} selected={form.team_id === tm.id} onPress={() => set('team_id', tm.id)} />)}
        </Row>
        <Row gap={2}>
          <Field style={{ flex: 1 }} placeholder={t('employees.new_team')} value={newTeam} onChangeText={setNewTeam} />
          <Button title="+" variant="secondary" onPress={addTeam} />
        </Row>
      </Card>

      <Card style={{ gap: spacing(3) }}>
        <Label>{t('employees.access')}</Label>
        {isNew ? (
          <>
            <Field label={t('auth.username')} value={form.username} onChangeText={(v) => set('username', v.toLowerCase())} autoCapitalize="none" autoCorrect={false} placeholder="john.smith" />
            <Field label={t('employees.initial_password')} value={form.password} onChangeText={(v) => set('password', v)} autoCapitalize="none" />
            <Body muted style={{ fontSize: 12 }}>{t('employees.password_rule')}</Body>
          </>
        ) : (
          <ListItem icon="person-outline" title={t('auth.username')} subtitle={profile?.username} />
        )}
      </Card>

      <Card style={{ gap: spacing(2) }}>
        <Label>{t('employees.schedule')}</Label>
        {DOW.map((d) => {
          const s = form.schedule[d];
          return (
            <Row key={d} gap={2}>
              <View style={{ width: 92 }}>
                <Toggle label={t(`dow.${d}`)} value={!!s} onChange={(on) => set('schedule', { ...form.schedule, [d]: on ? { start: '07:00', end: '16:00' } : null })} />
              </View>
              {s ? (
                <>
                  <Field style={{ flex: 1 }} value={s.start} onChangeText={(v) => set('schedule', { ...form.schedule, [d]: { ...s, start: v } })} placeholder="07:00" maxLength={5} />
                  <Body muted>–</Body>
                  <Field style={{ flex: 1 }} value={s.end} onChangeText={(v) => set('schedule', { ...form.schedule, [d]: { ...s, end: v } })} placeholder="16:00" maxLength={5} />
                </>
              ) : <Body muted style={{ flex: 1 }}>{t('employees.day_off')}</Body>}
            </Row>
          );
        })}
      </Card>

      <Card style={{ gap: spacing(2) }}>
        <Label>{t('employees.sites')}</Label>
        {!data?.sites.length && <Body muted>{t('sites.empty')}</Body>}
        <Row gap={2} style={{ flexWrap: 'wrap' }}>
          {data?.sites.map((s) => {
            const on = form.site_ids.includes(s.id);
            return <Chip key={s.id} label={s.name} selected={on}
              onPress={() => set('site_ids', on ? form.site_ids.filter((x) => x !== s.id) : [...form.site_ids, s.id])} />;
          })}
        </Row>
      </Card>

      {err ? <Banner tone="danger" text={err} /> : null}
      {ok ? <Banner tone="success" text={ok} /> : null}
      <Button title={isNew ? t('employees.create') : t('common.save')} icon="checkmark" big loading={busy} onPress={save} />

      {!isNew && profile && (
        <>
          <Card style={{ gap: spacing(2) }}>
            <Label>{t('employees.account')}</Label>
            <Row gap={2}>
              <Body style={{ flex: 1 }}>{t('employees.status')}</Body>
              <Body bold style={{ color: profile.blocked ? theme.danger : profile.active ? theme.success : theme.neutral }}>
                {profile.blocked ? t('employees.blocked') : profile.active ? t('employees.active_one') : t('employees.inactive_one')}
              </Body>
            </Row>
            <Button title={t('employees.reset_password')} icon="key-outline" variant="secondary" onPress={() => setPwOpen(true)} />
            <Button title={profile.blocked ? t('employees.unblock') : t('employees.block')} icon="lock-closed-outline" variant={profile.blocked ? 'secondary' : 'warning'}
              onPress={async () => {
                if (await confirmAsk({ title: profile.blocked ? t('employees.unblock') : t('employees.block'), message: t('employees.confirm_generic'), confirmText: t('common.confirm'), cancelText: t('common.cancel') }))
                  callAdmin({ action: 'set_blocked', blocked: !profile.blocked }, t('common.saved'));
              }} />
            <Button title={profile.active ? t('employees.deactivate') : t('employees.activate')} icon="power-outline" variant={profile.active ? 'danger' : 'success'}
              onPress={async () => {
                if (await confirmAsk({ title: profile.active ? t('employees.deactivate') : t('employees.activate'), message: t('employees.deactivate_hint'), confirmText: t('common.confirm'), cancelText: t('common.cancel'), destructive: profile.active }))
                  callAdmin({ action: 'set_active', active: !profile.active }, t('common.saved'));
              }} />
          </Card>

          <Card>
            <Label>{t('employees.history')}</Label>
            {!data?.shifts.length && <Body muted>{t('history.empty')}</Body>}
            {data?.shifts.map((s) => (
              <ListItem key={s.id} icon={s.status === 'closed' ? 'checkmark-circle-outline' : 'radio-button-on'}
                title={formatDate(s.clock_in_at, lang, tz, true)}
                subtitle={`${formatTime(s.clock_in_at, lang, tz)} – ${s.clock_out_at ? formatTime(s.clock_out_at, lang, tz) : t('history.open')}${s.has_pending ? ' · ' + t('badge.pending') : ''}`}
                onPress={() => router.push(`/shift/${s.id}`)} />
            ))}
          </Card>
        </>
      )}

      <ResetPassword visible={pwOpen} onClose={() => setPwOpen(false)} onSubmit={async (pw) => {
        setPwOpen(false);
        await callAdmin({ action: 'reset_password', password: pw }, t('employees.password_reset_ok'));
      }} />
    </Screen>
  );
}

function ResetPassword({ visible, onClose, onSubmit }: { visible: boolean; onClose: () => void; onSubmit: (pw: string) => void }) {
  const { t } = useI18n();
  const [pw, setPw] = useState('');
  const suggestion = useMemo(() => 'Sw' + newUuid().replace(/-/g, '').slice(0, 6) + String(parseInt(newUuid().slice(0, 4), 16) % 90 + 10), [visible]);
  const valid = pw.length >= 8 && /[A-Za-z]/.test(pw) && /\d/.test(pw);
  return (
    <Sheet visible={visible} onClose={onClose} title={t('employees.reset_password')}>
      <Body muted>{t('employees.reset_hint')}</Body>
      <Field label={t('auth.new_password')} value={pw} onChangeText={setPw} autoCapitalize="none" />
      <Chip label={t('employees.use_suggestion', { pw: suggestion })} onPress={() => setPw(suggestion)} />
      <Button title={t('common.save')} disabled={!valid} onPress={() => { onSubmit(pw); setPw(''); }} />
    </Sheet>
  );
}
