import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import {
  Avatar, Banner, Body, Button, Card, Chip, DateTimeField, Field, Label, ListItem, Row, Screen, Segmented, Toggle,
  ALL_PERMISSIONS, LANGS, confirmAsk, defaultPermissions, errorText, formatDate, formatTime, localDate, newUuid, supabase,
  uploadImage, useAuth, useCompanySettings, useI18n, useLoader, useTheme, spacing,
} from '@statewide/shared';
import type { Lang, Member, MemberRole, Permission, Shift, Team, WeekSchedule, WorkSite } from '@statewide/shared';
import { setAccess } from '../../src/accessStore';

const DOW = ['0', '1', '2', '3', '4', '5', '6'] as const;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const EMPLOYMENT = ['full_time', 'part_time', 'contractor', 'temporary', 'seasonal'] as const;
const ROLES: MemberRole[] = ['employee', 'supervisor', 'manager', 'admin'];

interface Form {
  full_name: string; username: string; password: string; email: string; phone: string; avatar_path: string | null; language: Lang;
  employee_number: string; job_title: string; department: string; specialty: string; hire_date: string | null;
  employment_type: string | null; hourly_rate: string; supervisor_id: string | null; team_id: string | null;
  schedule: WeekSchedule; custom_fields: { key: string; value: string }[]; site_ids: string[];
  role: MemberRole; permissions: Partial<Record<Permission, boolean>>;
}
const blank: Form = {
  full_name: '', username: '', password: '', email: '', phone: '', avatar_path: null, language: 'en',
  employee_number: '', job_title: '', department: '', specialty: '', hire_date: null, employment_type: 'full_time',
  hourly_rate: '', supervisor_id: null, team_id: null, custom_fields: [], site_ids: [], role: 'employee', permissions: {},
  schedule: Object.fromEntries(['1', '2', '3', '4', '5'].map((d) => [d, { start: '07:00', end: '16:00' }])) as WeekSchedule,
};

export default function EmployeeEdit() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === 'new';
  const { t, lang } = useI18n();
  const { theme } = useTheme();
  const { companyId, company, membership: me, can } = useAuth();
  const { tz } = useCompanySettings();
  const [f, setF] = useState<Form>({ ...blank, language: lang });
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [newTeam, setNewTeam] = useState('');
  const [newUsername, setNewUsername] = useState('');
  const canManage = can('employees.manage');
  const canRoles = me?.role === 'owner' || me?.role === 'admin';

  const { data, reload } = useLoader(async () => {
    const [teams, sites, staff, member, assigns, shifts] = await Promise.all([
      supabase.from('teams').select('*').eq('company_id', companyId!).order('name'),
      supabase.from('work_sites').select('*').eq('company_id', companyId!).is('deleted_at', null).order('name'),
      supabase.from('memberships').select('user_id, role, profile:profiles!memberships_user_id_fkey(full_name)')
        .eq('company_id', companyId!).in('role', ['owner', 'admin', 'manager', 'supervisor']),
      isNew ? Promise.resolve({ data: null }) : supabase.from('memberships').select('*, profile:profiles!memberships_user_id_fkey(*)')
        .eq('company_id', companyId!).eq('user_id', id).maybeSingle(),
      isNew ? Promise.resolve({ data: [] }) : supabase.from('site_assignments').select('site_id').eq('company_id', companyId!).eq('employee_id', id),
      isNew ? Promise.resolve({ data: [] }) : supabase.from('shifts').select('*').eq('company_id', companyId!).eq('employee_id', id)
        .order('clock_in_at', { ascending: false }).limit(15),
    ]);
    return {
      teams: (teams.data ?? []) as Team[], sites: (sites.data ?? []) as WorkSite[],
      staff: (staff.data ?? []) as any[], member: member.data as Member | null,
      assigned: ((assigns.data ?? []) as { site_id: string }[]).map((a) => a.site_id), shifts: (shifts.data ?? []) as Shift[],
    };
  }, [id, companyId]);

  useEffect(() => {
    const m = data?.member;
    if (!m) return;
    setF({
      full_name: m.profile.full_name, username: m.username, password: '', email: m.profile.email ?? '', phone: m.profile.phone ?? '',
      avatar_path: m.profile.avatar_path, language: m.profile.language, employee_number: m.employee_number ?? '',
      job_title: m.job_title ?? '', department: m.department ?? '', specialty: m.specialty ?? '', hire_date: m.hire_date,
      employment_type: m.employment_type, hourly_rate: String(m.hourly_rate ?? ''), supervisor_id: m.supervisor_id, team_id: m.team_id,
      schedule: m.schedule ?? {}, custom_fields: Object.entries(m.custom_fields ?? {}).map(([key, value]) => ({ key, value: String(value) })),
      site_ids: data!.assigned, role: m.role, permissions: m.permissions ?? {},
    });
    setNewUsername(m.username);
  }, [data?.member?.id]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  const member = data?.member;
  const effectivePerms = useMemo(() => ({ ...defaultPermissions(f.role), ...f.permissions }), [f.role, f.permissions]);

  const pickPhoto = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.6, allowsEditing: true, aspect: [1, 1] });
    if (r.canceled || !r.assets[0]) return;
    try {
      const path = `${companyId}/${newUuid()}.jpg`;
      await uploadImage('avatars', path, r.assets[0].uri);
      set('avatar_path', path);
    } catch (e: any) { setErr(e.message); }
  };

  const fnError = async (data: any, error: any) => data?.error ?? (error ? (await error?.context?.json?.().catch(() => null))?.error ?? error.message : null);
  const callAdmin = async (body: Record<string, unknown>) => {
    const { data: r, error } = await supabase.functions.invoke('admin-users', { body: { company_id: companyId, user_id: id, ...body } });
    return { r, e: await fnError(r, error) };
  };

  const validate = (): string | null => {
    if (f.full_name.trim().length < 2) return t('employees.err_name');
    if (isNew && f.username.trim() && !/^[a-z0-9._-]{3,40}$/.test(f.username.trim().toLowerCase())) return t('employees.err_username');
    if (isNew && f.password && (f.password.length < 8 || !/[A-Za-z]/.test(f.password) || !/\d/.test(f.password))) return t('error.password_too_weak');
    if (f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email.trim())) return t('error.invalid_email');
    const rate = Number(f.hourly_rate.replace(',', '.') || 0);
    if (!Number.isFinite(rate) || rate < 0) return t('employees.err_rate');
    for (const d of DOW) { const s = f.schedule[d]; if (s && (!TIME_RE.test(s.start) || !TIME_RE.test(s.end))) return t('employees.err_schedule'); }
    return null;
  };

  const memberFields = () => ({
    employee_number: f.employee_number.trim() || null, job_title: f.job_title.trim() || null, department: f.department.trim() || null,
    specialty: f.specialty.trim() || null, hire_date: f.hire_date, employment_type: f.employment_type,
    hourly_rate: Number(f.hourly_rate.replace(',', '.') || 0), supervisor_id: f.supervisor_id, team_id: f.team_id, schedule: f.schedule,
    custom_fields: Object.fromEntries(f.custom_fields.filter((c) => c.key.trim()).map((c) => [c.key.trim(), c.value])),
  });

  const save = async () => {
    setErr(null); setOk(null);
    const v = validate(); if (v) { setErr(v); return; }
    setBusy('save');
    try {
      if (isNew) {
        const { r, e } = await callAdmin({
          action: 'create', username: f.username.trim().toLowerCase() || undefined, password: f.password || undefined, full_name: f.full_name.trim(),
          email: f.email.trim() || undefined, phone: f.phone.trim() || null, avatar_path: f.avatar_path, language: f.language,
          role: canRoles ? f.role : 'employee', permissions: canRoles ? f.permissions : {}, site_ids: f.site_ids, ...memberFields(),
        });
        if (e) throw new Error(e);
        setAccess(r.access);
        if (r.linked_existing_user) setOk(t('employees.linked_existing'));
        router.replace(r.access?.temporary_password ? '/access' : `/employee/${r.user_id}`);
        return;
      }
      const [{ error: pErr }, { error: mErr }] = await Promise.all([
        supabase.from('profiles').update({ full_name: f.full_name.trim(), phone: f.phone.trim() || null, avatar_path: f.avatar_path }).eq('id', id),
        supabase.from('memberships').update(memberFields()).eq('id', member!.id),
      ]);
      if (pErr || mErr) throw pErr ?? mErr;
      if (canRoles && member && member.role !== 'owner' && (f.role !== member.role || JSON.stringify(f.permissions) !== JSON.stringify(member.permissions))) {
        const { data: rr, error } = await supabase.rpc('set_member_role', { p_membership: member.id, p_role: f.role, p_permissions: f.permissions });
        if (error || !rr?.ok) throw new Error(error?.message ?? rr?.error);
      }
      const before = new Set(data?.assigned ?? []), after = new Set(f.site_ids);
      const add = [...after].filter((s) => !before.has(s)).map((site_id) => ({ site_id, employee_id: id, company_id: companyId }));
      const del = [...before].filter((s) => !after.has(s));
      if (add.length) { const { error } = await supabase.from('site_assignments').insert(add); if (error) throw error; }
      if (del.length) { const { error } = await supabase.from('site_assignments').delete().eq('employee_id', id).in('site_id', del); if (error) throw error; }
      setOk(t('common.saved')); reload();
    } catch (e: any) { setErr(errorText(t, e.message)); }
    finally { setBusy(null); }
  };

  const action = async (key: string, body: Record<string, unknown>, success: string, confirm?: { title: string; message: string; destructive?: boolean }) => {
    if (confirm && !(await confirmAsk({ ...confirm, confirmText: t('common.confirm'), cancelText: t('common.cancel') }))) return;
    setErr(null); setOk(null); setBusy(key);
    const { r, e } = await callAdmin(body);
    setBusy(null);
    if (e) { setErr(errorText(t, e)); return; }
    if (r?.access) { setAccess(r.access); router.push('/access'); return; }
    setOk(success); reload();
  };

  const addTeam = async () => {
    if (!newTeam.trim()) return;
    const { data: tm, error } = await supabase.from('teams').insert({ company_id: companyId, name: newTeam.trim() }).select().single();
    if (error) setErr(errorText(t, error.message)); else { set('team_id', tm.id); setNewTeam(''); reload(); }
  };

  const section = (title: string, children: React.ReactNode) => (
    <View style={{ gap: spacing(3), paddingVertical: spacing(4), borderTopWidth: 1, borderColor: theme.border }}>
      <Text style={{ fontSize: 15, fontWeight: '700', color: theme.text }}>{title}</Text>
      {children}
    </View>
  );

  return (
    <Screen edges={['bottom']}>
      <Stack.Screen options={{ title: isNew ? t('employees.new') : f.full_name || t('employees.title') }} />
      <View style={{ maxWidth: 760, width: '100%', alignSelf: 'center' }}>
        <Row gap={4} style={{ paddingVertical: spacing(2) }}>
          <Pressable onPress={canManage ? pickPhoto : undefined}><Avatar path={f.avatar_path} name={f.full_name || '?'} size={72} /></Pressable>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={{ fontSize: 22, fontWeight: '800', color: theme.text }}>{f.full_name || t('employees.new')}</Text>
            {!isNew && member ? <Body muted>{t(`role.${member.role}`)} · {member.username} · {t(`member_status.${member.status}`)}</Body> : null}
            {canManage && <Text style={{ color: theme.primaryText, fontWeight: '700' }} onPress={pickPhoto}>{t('employees.photo')}</Text>}
          </View>
        </Row>

        {section(t('employees.identity'), <>
          <Field label={t('employees.full_name')} value={f.full_name} onChangeText={(v) => set('full_name', v)} editable={canManage} />
          <Row gap={2}>
            <Field style={{ flex: 1 }} label={t('employees.number')} value={f.employee_number} onChangeText={(v) => set('employee_number', v)} editable={canManage} />
            <Field style={{ flex: 1 }} label={t('employees.phone')} value={f.phone} onChangeText={(v) => set('phone', v)} keyboardType="phone-pad" editable={canManage} />
          </Row>
          {isNew && <Field label={t('employees.email_optional')} value={f.email} onChangeText={(v) => set('email', v)} autoCapitalize="none" keyboardType="email-address" />}
          {isNew && <>
            <Label>{t('employees.language')}</Label>
            <Row gap={2}>{LANGS.map((l) => <Chip key={l.code} label={l.label} selected={f.language === l.code} onPress={() => set('language', l.code)} />)}</Row>
          </>}
        </>)}

        {section(t('employees.job'), <>
          <Row gap={2}>
            <Field style={{ flex: 1 }} label={t('employees.job_title')} value={f.job_title} onChangeText={(v) => set('job_title', v)} editable={canManage} />
            <Field style={{ flex: 1 }} label={t('employees.department')} value={f.department} onChangeText={(v) => set('department', v)} editable={canManage} />
          </Row>
          <Row gap={2}>
            <Field style={{ flex: 1 }} label={t('employees.specialty')} value={f.specialty} onChangeText={(v) => set('specialty', v)} editable={canManage} />
            <Field style={{ flex: 1 }} label={t('employees.rate')} value={f.hourly_rate} onChangeText={(v) => set('hourly_rate', v)} keyboardType="decimal-pad" placeholder="25.00" editable={canManage && can('payroll.view')} />
          </Row>
          <Toggle label={t('employees.has_hire_date')} value={!!f.hire_date} onChange={(on) => set('hire_date', on ? localDate(new Date(), tz) : null)} />
          {f.hire_date && <DateTimeField mode="date" label={t('employees.hire_date')} value={new Date(f.hire_date + 'T12:00:00')} onChange={(d) => set('hire_date', localDate(d, tz))} />}
          <Label>{t('employees.employment_type')}</Label>
          <Row gap={2} style={{ flexWrap: 'wrap' }}>
            {EMPLOYMENT.map((e) => <Chip key={e} label={t(`employment.${e}`)} selected={f.employment_type === e} onPress={() => canManage && set('employment_type', e)} />)}
          </Row>
          <Label>{t('employees.team')}</Label>
          <Row gap={2} style={{ flexWrap: 'wrap' }}>
            <Chip label={t('common.none')} selected={!f.team_id} onPress={() => canManage && set('team_id', null)} />
            {data?.teams.map((tm) => <Chip key={tm.id} label={tm.name} selected={f.team_id === tm.id} onPress={() => canManage && set('team_id', tm.id)} />)}
          </Row>
          {canManage && (
            <Row gap={2}>
              <Field style={{ flex: 1 }} placeholder={t('employees.new_team')} value={newTeam} onChangeText={setNewTeam} />
              <Button title="+" variant="secondary" onPress={addTeam} />
            </Row>
          )}
          <Label>{t('employees.supervisor')}</Label>
          <Row gap={2} style={{ flexWrap: 'wrap' }}>
            <Chip label={t('common.none')} selected={!f.supervisor_id} onPress={() => canManage && set('supervisor_id', null)} />
            {data?.staff.filter((s) => s.user_id !== id).map((s) => (
              <Chip key={s.user_id} label={s.profile?.full_name ?? '—'} selected={f.supervisor_id === s.user_id} onPress={() => canManage && set('supervisor_id', s.user_id)} />
            ))}
          </Row>
        </>)}

        {isNew && section(t('employees.access'), <>
          <Banner tone="info" icon="key-outline" text={t('employees.auto_login', { user: autoHandle(f.full_name, company?.code) })} />
          <Field label={t('employees.username_optional')} value={f.username} onChangeText={(v) => set('username', v.toLowerCase())} autoCapitalize="none" autoCorrect={false}
            placeholder={autoHandle(f.full_name, company?.code).toLowerCase()} />
          <Field label={t('employees.initial_password_optional')} value={f.password} onChangeText={(v) => set('password', v)} autoCapitalize="none" />
          <Body muted style={{ fontSize: 12 }}>{t('employees.password_auto')}</Body>
        </>)}

        {section(t('employees.schedule'), <>
          {DOW.map((d) => {
            const s = f.schedule[d];
            return (
              <Row key={d} gap={2}>
                <View style={{ width: 96 }}>
                  <Toggle label={t(`dow.${d}`)} value={!!s} onChange={(on) => canManage && set('schedule', { ...f.schedule, [d]: on ? { start: '07:00', end: '16:00' } : null })} />
                </View>
                {s ? (
                  <>
                    <Field style={{ flex: 1 }} value={s.start} onChangeText={(v) => set('schedule', { ...f.schedule, [d]: { ...s, start: v } })} placeholder="07:00" maxLength={5} editable={canManage} />
                    <Body muted>–</Body>
                    <Field style={{ flex: 1 }} value={s.end} onChangeText={(v) => set('schedule', { ...f.schedule, [d]: { ...s, end: v } })} placeholder="16:00" maxLength={5} editable={canManage} />
                  </>
                ) : <Body muted style={{ flex: 1 }}>{t('employees.day_off')}</Body>}
              </Row>
            );
          })}
        </>)}

        {section(t('employees.sites'), <>
          {!data?.sites.length && <Body muted>{t('sites.empty')}</Body>}
          <Row gap={2} style={{ flexWrap: 'wrap' }}>
            {data?.sites.map((s) => {
              const on = f.site_ids.includes(s.id);
              return <Chip key={s.id} label={s.name} selected={on} onPress={() => canManage && set('site_ids', on ? f.site_ids.filter((x) => x !== s.id) : [...f.site_ids, s.id])} />;
            })}
          </Row>
        </>)}

        {section(t('employees.custom_fields'), <>
          <Body muted style={{ fontSize: 12 }}>{t('employees.custom_fields_hint')}</Body>
          {f.custom_fields.map((c, i) => (
            <Row key={i} gap={2}>
              <Field style={{ flex: 1 }} placeholder={t('employees.field_name')} value={c.key} editable={canManage}
                onChangeText={(v) => set('custom_fields', f.custom_fields.map((x, j) => (j === i ? { ...x, key: v } : x)))} />
              <Field style={{ flex: 1 }} placeholder={t('employees.field_value')} value={c.value} editable={canManage}
                onChangeText={(v) => set('custom_fields', f.custom_fields.map((x, j) => (j === i ? { ...x, value: v } : x)))} />
              {canManage && <Button title="" icon="close" variant="ghost" onPress={() => set('custom_fields', f.custom_fields.filter((_, j) => j !== i))} />}
            </Row>
          ))}
          {canManage && <Button title={t('employees.add_field')} icon="add" variant="secondary" onPress={() => set('custom_fields', [...f.custom_fields, { key: '', value: '' }])} />}
        </>)}

        {canRoles && (!member || member.role !== 'owner') && section(t('employees.role_permissions'), <>
          <Segmented value={f.role} onChange={(r) => set('role', r)} options={ROLES.map((r) => ({ value: r, label: t(`role.${r}`) }))} />
          <Body muted style={{ fontSize: 12 }}>{t(`role_hint.${f.role}`)}</Body>
          {f.role !== 'employee' && ALL_PERMISSIONS.filter((p) => p !== 'billing.manage').map((p) => (
            <Toggle key={p} label={t(`perm.${p}`)} value={!!effectivePerms[p]}
              onChange={(v) => set('permissions', { ...f.permissions, [p]: v })} />
          ))}
        </>)}

        {err ? <Banner tone="danger" text={err} /> : null}
        {ok ? <Banner tone="success" text={ok} /> : null}
        {canManage && <Button title={isNew ? t('employees.create') : t('common.save')} big loading={busy === 'save'} onPress={save} />}

        {!isNew && member && canManage && member.user_id !== me?.user_id && section(t('employees.account'), <>
          <ListItem icon="key-outline" title={t('access.reissue')} subtitle={t('access.reissue_hint')}
            onPress={() => action('reissue', { action: 'reissue_access' }, '', { title: t('access.reissue'), message: t('access.reissue_confirm') })} />
          <ListItem icon="log-out-outline" title={t('employees.revoke_sessions')} subtitle={t('employees.revoke_hint')}
            onPress={() => action('revoke', { action: 'revoke_sessions' }, t('employees.revoked'))} />
          {member.role !== 'owner' && (member.status === 'active' ? <>
            <ListItem icon="pause-circle-outline" title={t('employees.suspend')} subtitle={t('employees.suspend_hint')}
              onPress={() => action('susp', { action: 'set_status', status: 'suspended' }, t('common.saved'), { title: t('employees.suspend'), message: t('employees.suspend_hint') })} />
            <ListItem icon="power-outline" title={t('employees.deactivate')} subtitle={t('employees.deactivate_hint')}
              onPress={() => action('deact', { action: 'set_status', status: 'inactive' }, t('common.saved'), { title: t('employees.deactivate'), message: t('employees.deactivate_hint'), destructive: true })} />
          </> : (
            <ListItem icon="play-circle-outline" title={t('employees.activate')}
              onPress={() => action('act', { action: 'set_status', status: 'active' }, t('common.saved'))} />
          ))}
          <Row gap={2}>
            <Field style={{ flex: 1 }} label={t('auth.username')} value={newUsername} onChangeText={(v) => setNewUsername(v.toLowerCase())} autoCapitalize="none" />
            <Button title={t('employees.change_username')} variant="secondary" style={{ alignSelf: 'flex-end' }} loading={busy === 'user'}
              disabled={newUsername === member.username} onPress={() => action('user', { action: 'change_username', username: newUsername }, t('common.saved'))} />
          </Row>
        </>)}

        {!isNew && section(t('employees.history'), <>
          {!data?.shifts.length && <Body muted>{t('history.empty')}</Body>}
          {data?.shifts.map((s) => (
            <ListItem key={s.id} icon={s.status === 'closed' ? 'checkmark-circle-outline' : 'radio-button-on'}
              title={formatDate(s.clock_in_at, lang, tz, true)}
              subtitle={`${formatTime(s.clock_in_at, lang, tz)} – ${s.clock_out_at ? formatTime(s.clock_out_at, lang, tz) : t('history.open')}${s.has_pending ? ' · ' + t('badge.pending') : ''}`}
              onPress={() => router.push(`/shift/${s.id}`)} />
          ))}
        </>)}
      </View>
    </Screen>
  );
}

/** Preview of the automatic login: first name + company prefix ("Marcelo" + SW-10482 → MarceloSW). */
function autoHandle(fullName: string, code?: string) {
  const first = (fullName.trim().split(/\s+/)[0] ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z]/g, '');
  const name = first ? first.charAt(0).toUpperCase() + first.slice(1).toLowerCase() : 'Nome';
  return name + (code?.split('-')[0] ?? '');
}
